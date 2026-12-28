import { eq, inArray, or, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getTestDb,
  isTestDbReady,
  makeTestEmail,
  makeTestUsername,
  uniqueTestSuffix,
} from "@/db/__tests__/test-db";
import {
  auditLogs,
  eventCategories,
  events,
  organizationMembers,
  organizations,
  seats,
  ticketHolds,
  users,
  zones,
} from "@/db/schema";
import {
  cancelActiveHold,
  createTicketHold,
  HoldServiceError,
  releaseExpiredHoldsBatch,
} from "../hold-service";
import { getEventDetailWithInventory } from "../queries";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("ticket hold concurrency & invariants integration", () => {
  const db = getTestDb();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdCategoryIds: string[] = [];

  let buyer1Id: string;
  let buyer2Id: string;
  let buyer3Id: string;
  let unverifiedUserId: string;
  let orgId: string;
  let categoryId: string;

  let liveEventId: string;
  let seatedZoneId: string;
  let standingZoneId: string;
  let raceSeatId: string;
  let expirySeat1Id: string;
  let expirySeat2Id: string;

  let archivedEventId: string;
  let archivedStandingZoneId: string;

  let upcomingEventId: string;
  let upcomingStandingZoneId: string;

  beforeAll(async () => {
    const suffix = uniqueTestSuffix();

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("hold-b1"),
          emailVerified: true,
          name: "Hold Buyer 1",
          username: makeTestUsername("hold_b1"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("hold-b2"),
          emailVerified: true,
          name: "Hold Buyer 2",
          username: makeTestUsername("hold_b2"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("hold-b3"),
          emailVerified: true,
          name: "Hold Buyer 3",
          username: makeTestUsername("hold_b3"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("hold-unv"),
          emailVerified: false,
          name: "Unverified Buyer",
          username: makeTestUsername("hold_unv"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    if (insertedUsers.length !== 4) throw new Error("Failed to seed test users");
    buyer1Id = insertedUsers[0]!.id;
    buyer2Id = insertedUsers[1]!.id;
    buyer3Id = insertedUsers[2]!.id;
    unverifiedUserId = insertedUsers[3]!.id;
    createdUserIds.push(buyer1Id, buyer2Id, buyer3Id, unverifiedUserId);

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `Hold Cat ${suffix}`, slug: `hold-cat-${suffix}` })
      .returning({ id: eventCategories.id });
    if (!cat) throw new Error("Failed to seed category");
    categoryId = cat.id;
    createdCategoryIds.push(categoryId);

    const [org] = await db
      .insert(organizations)
      .values({
        requesterId: buyer1Id,
        name: `Hold Test Org ${suffix}`,
        contactEmail: `hold-org-${suffix}@test.local`,
        status: "APPROVED",
        decidedAt: new Date(),
      })
      .returning({ id: organizations.id });
    if (!org) throw new Error("Failed to seed organization");
    orgId = org.id;
    createdOrgIds.push(orgId);

    await db.insert(organizationMembers).values({
      organizationId: orgId,
      userId: buyer1Id,
      role: "MANAGER",
      active: true,
    });

    const now = Date.now();
    const hour = 3_600_000;

    // 1. Live PUBLISHED event inside sale window
    const [liveEvent] = await db
      .insert(events)
      .values({
        organizationId: orgId,
        categoryId,
        title: `Live Hold Event ${suffix}`,
        description: "Sự kiện mở bán kiểm thử giữ chỗ.",
        venueName: "Nhà hát Thành phố",
        venueAddress: "07 Công trường Lam Sơn, TP.HCM",
        saleStart: new Date(now - hour),
        saleEnd: new Date(now + 12 * hour),
        startTime: new Date(now + 24 * hour),
        endTime: new Date(now + 27 * hour),
        status: "DRAFT",
      })
      .returning({ id: events.id });

    // 2. Archived PUBLISHED event inside sale window
    const [archivedEvent] = await db
      .insert(events)
      .values({
        organizationId: orgId,
        categoryId,
        title: `Archived Hold Event ${suffix}`,
        description: "Sự kiện đã lưu trữ.",
        venueName: "Sân vận động",
        venueAddress: "Hà Nội",
        saleStart: new Date(now - hour),
        saleEnd: new Date(now + 12 * hour),
        startTime: new Date(now + 24 * hour),
        endTime: new Date(now + 27 * hour),
        status: "DRAFT",
      })
      .returning({ id: events.id });

    // 3. Upcoming PUBLISHED event (outside sale window: saleStart in future)
    const [upcomingEvent] = await db
      .insert(events)
      .values({
        organizationId: orgId,
        categoryId,
        title: `Upcoming Hold Event ${suffix}`,
        description: "Sự kiện chưa mở bán.",
        venueName: "Nhà thi đấu",
        venueAddress: "Đà Nẵng",
        saleStart: new Date(now + 4 * hour),
        saleEnd: new Date(now + 12 * hour),
        startTime: new Date(now + 24 * hour),
        endTime: new Date(now + 27 * hour),
        status: "DRAFT",
      })
      .returning({ id: events.id });

    if (!liveEvent || !archivedEvent || !upcomingEvent) {
      throw new Error("Failed to seed test events");
    }
    liveEventId = liveEvent.id;
    archivedEventId = archivedEvent.id;
    upcomingEventId = upcomingEvent.id;
    createdEventIds.push(liveEventId, archivedEventId, upcomingEventId);

    // Create zones while events are still DRAFT (respects trg_protect_published_zone_layout)
    const [sZone] = await db
      .insert(zones)
      .values({
        eventId: liveEventId,
        name: "VIP Seated",
        type: "SEATED",
        price: 500_000,
      })
      .returning({ id: zones.id });

    const [stZone] = await db
      .insert(zones)
      .values({
        eventId: liveEventId,
        name: "Fanzone Standing",
        type: "STANDING",
        price: 200_000,
        capacity: 10,
      })
      .returning({ id: zones.id });

    const [archZone] = await db
      .insert(zones)
      .values({
        eventId: archivedEventId,
        name: "GA",
        type: "STANDING",
        price: 150_000,
        capacity: 50,
      })
      .returning({ id: zones.id });

    const [upZone] = await db
      .insert(zones)
      .values({
        eventId: upcomingEventId,
        name: "GA",
        type: "STANDING",
        price: 150_000,
        capacity: 50,
      })
      .returning({ id: zones.id });

    if (!sZone || !stZone || !archZone || !upZone) {
      throw new Error("Failed to seed test zones");
    }
    seatedZoneId = sZone.id;
    standingZoneId = stZone.id;
    archivedStandingZoneId = archZone.id;
    upcomingStandingZoneId = upZone.id;

    const insertedSeats = await db
      .insert(seats)
      .values([
        { zoneId: seatedZoneId, rowName: "A", seatNumber: 1, label: "A1", status: "AVAILABLE" },
        { zoneId: seatedZoneId, rowName: "A", seatNumber: 2, label: "A2", status: "AVAILABLE" },
        { zoneId: seatedZoneId, rowName: "A", seatNumber: 3, label: "A3", status: "AVAILABLE" },
      ])
      .returning({ id: seats.id, label: seats.label });

    raceSeatId = insertedSeats.find((s) => s.label === "A1")!.id;
    expirySeat1Id = insertedSeats.find((s) => s.label === "A2")!.id;
    expirySeat2Id = insertedSeats.find((s) => s.label === "A3")!.id;

    // Publish all 3 events (and archive the 2nd)
    await db
      .update(events)
      .set({ status: "PUBLISHED" })
      .where(inArray(events.id, [liveEventId, upcomingEventId]));

    await db
      .update(events)
      .set({
        status: "PUBLISHED",
        archivedAt: new Date(),
        archivedBy: buyer1Id,
        archiveReason: "Test archive",
      })
      .where(eq(events.id, archivedEventId));
  });

  afterAll(async () => {
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        if (createdEventIds.length > 0) {
          const holdsToDelete = await tx
            .select({ id: ticketHolds.id })
            .from(ticketHolds)
            .where(inArray(ticketHolds.eventId, createdEventIds));
          const holdIds = holdsToDelete.map((h) => h.id);

          if (holdIds.length > 0) {
            await tx.delete(ticketHolds).where(inArray(ticketHolds.id, holdIds));
          }
          if (createdUserIds.length > 0 || holdIds.length > 0) {
            const conditions = [];
            if (createdUserIds.length > 0) {
              conditions.push(inArray(auditLogs.actorId, createdUserIds));
            }
            if (holdIds.length > 0) {
              conditions.push(inArray(auditLogs.entityId, holdIds));
            }
            if (conditions.length > 0) {
              await tx.delete(auditLogs).where(or(...conditions));
            }
          }
          await tx.delete(events).where(inArray(events.id, createdEventIds));
        }
        if (createdOrgIds.length > 0) {
          await tx
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds));
          await tx.delete(organizations).where(inArray(organizations.id, createdOrgIds));
        }
        if (createdCategoryIds.length > 0) {
          await tx.delete(eventCategories).where(inArray(eventCategories.id, createdCategoryIds));
        }
        if (createdUserIds.length > 0) {
          await tx.delete(users).where(inArray(users.id, createdUserIds));
        }
      })
      .catch(() => undefined);
  });

  it("prevents double-holding the same seat under concurrent Promise.all race", async () => {
    const results = await Promise.allSettled([
      createTicketHold(buyer1Id, { eventId: liveEventId, seatIds: [raceSeatId] }),
      createTicketHold(buyer2Id, { eventId: liveEventId, seatIds: [raceSeatId] }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const err = (rejected[0] as PromiseRejectedResult).reason;
    expect(err).toBeInstanceOf(HoldServiceError);
    expect((err as HoldServiceError).code).toBe("SEAT_UNAVAILABLE");

    const [seatRow] = await db
      .select({ status: seats.status })
      .from(seats)
      .where(eq(seats.id, raceSeatId));
    expect(seatRow?.status).toBe("HELD");

    // Clean up the winning hold so buyers can be reused in next tests
    const winnerHold = (fulfilled[0] as PromiseFulfilledResult<{ holdId: string }>).value;
    const winnerUserId = results[0].status === "fulfilled" ? buyer1Id : buyer2Id;
    await cancelActiveHold(winnerUserId, winnerHold.holdId);

    const [restoredSeat] = await db
      .select({ status: seats.status })
      .from(seats)
      .where(eq(seats.id, raceSeatId));
    expect(restoredSeat?.status).toBe("AVAILABLE");
  });

  it("prevents overselling standing zone quota under concurrent Promise.all race", async () => {
    // capacity = 10, two users request 6 each simultaneously -> exactly 1 succeeds, 1 fails INSUFFICIENT_CAPACITY
    const results = await Promise.allSettled([
      createTicketHold(buyer1Id, {
        eventId: liveEventId,
        standingItems: [{ zoneId: standingZoneId, quantity: 6 }],
      }),
      createTicketHold(buyer2Id, {
        eventId: liveEventId,
        standingItems: [{ zoneId: standingZoneId, quantity: 6 }],
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const err = (rejected[0] as PromiseRejectedResult).reason;
    expect(err).toBeInstanceOf(HoldServiceError);
    expect((err as HoldServiceError).code).toBe("INSUFFICIENT_CAPACITY");

    const [zoneRow] = await db
      .select({ heldQuantity: zones.heldQuantity })
      .from(zones)
      .where(eq(zones.id, standingZoneId));
    expect(zoneRow?.heldQuantity).toBe(6);

    // Clean up winning hold and verify heldQuantity returns to 0
    const winnerHold = (fulfilled[0] as PromiseFulfilledResult<{ holdId: string }>).value;
    const winnerUserId = results[0].status === "fulfilled" ? buyer1Id : buyer2Id;
    await cancelActiveHold(winnerUserId, winnerHold.holdId);

    const [zoneAfter] = await db
      .select({ heldQuantity: zones.heldQuantity })
      .from(zones)
      .where(eq(zones.id, standingZoneId));
    expect(zoneAfter?.heldQuantity).toBe(0);
  });

  it("enforces 1 active hold/user and releases expired holds inline on new hold creation", async () => {
    const firstHold = await createTicketHold(buyer3Id, {
      eventId: liveEventId,
      seatIds: [expirySeat1Id],
    });
    expect(firstHold.totalQuantity).toBe(1);
    expect(firstHold.subtotalAmount).toBe(500_000);

    // Unexpired hold blocks a second hold for the same user
    await expect(
      createTicketHold(buyer3Id, {
        eventId: liveEventId,
        seatIds: [expirySeat2Id],
      }),
    ).rejects.toMatchObject({ code: "ACTIVE_HOLD_EXISTS" });

    // Backdate createdAt & expiresAt into the past (respecting ck_holds_expiry: expires_at > created_at)
    const pastCreated = new Date(Date.now() - 20 * 60_000);
    const pastExpires = new Date(Date.now() - 5 * 60_000);
    await db
      .update(ticketHolds)
      .set({ createdAt: pastCreated, expiresAt: pastExpires })
      .where(eq(ticketHolds.id, firstHold.holdId));

    // Creating a new hold releases the expired hold inline (restoring expirySeat1Id to AVAILABLE)
    const secondHold = await createTicketHold(buyer3Id, {
      eventId: liveEventId,
      seatIds: [expirySeat2Id],
    });
    expect(secondHold.holdId).not.toBe(firstHold.holdId);

    const [oldHoldRow] = await db
      .select({ status: ticketHolds.status })
      .from(ticketHolds)
      .where(eq(ticketHolds.id, firstHold.holdId));
    expect(oldHoldRow?.status).toBe("RELEASED");

    const [seat1Row] = await db
      .select({ status: seats.status })
      .from(seats)
      .where(eq(seats.id, expirySeat1Id));
    expect(seat1Row?.status).toBe("AVAILABLE");

    const [seat2Row] = await db
      .select({ status: seats.status })
      .from(seats)
      .where(eq(seats.id, expirySeat2Id));
    expect(seat2Row?.status).toBe("HELD");

    // Backdate secondHold too and verify releaseExpiredHoldsBatch releases it globally
    await db
      .update(ticketHolds)
      .set({ createdAt: pastCreated, expiresAt: pastExpires })
      .where(eq(ticketHolds.id, secondHold.holdId));

    const releasedCount = await releaseExpiredHoldsBatch(50);
    expect(releasedCount).toBeGreaterThanOrEqual(1);

    const [seat2AfterBatch] = await db
      .select({ status: seats.status })
      .from(seats)
      .where(eq(seats.id, expirySeat2Id));
    expect(seat2AfterBatch?.status).toBe("AVAILABLE");
  });

  it("enforces email verification, archived event, and sale window guards", async () => {
    // Unverified user fails EMAIL_NOT_VERIFIED
    await expect(
      createTicketHold(unverifiedUserId, {
        eventId: liveEventId,
        standingItems: [{ zoneId: standingZoneId, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });

    // Archived event fails EVENT_NOT_AVAILABLE and is hidden from public detail query
    await expect(
      createTicketHold(buyer1Id, {
        eventId: archivedEventId,
        standingItems: [{ zoneId: archivedStandingZoneId, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_AVAILABLE" });

    expect(await getEventDetailWithInventory(archivedEventId, buyer1Id)).toBeNull();
    expect(await getEventDetailWithInventory("not-a-uuid", buyer1Id)).toBeNull();

    // Outside sale window fails OUTSIDE_SALE_WINDOW
    await expect(
      createTicketHold(buyer1Id, {
        eventId: upcomingEventId,
        standingItems: [{ zoneId: upcomingStandingZoneId, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: "OUTSIDE_SALE_WINDOW" });
  });
});
