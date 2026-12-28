import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getTestDb,
  isTestDbReady,
  makeTestEmail,
  makeTestUsername,
  uniqueTestSuffix,
} from "@/db/__tests__/test-db";
import {
  checkInLogs,
  commissionRules,
  eventCategories,
  events,
  orderItems,
  orders,
  organizationMembers,
  organizations,
  seats,
  ticketHoldItems,
  ticketHolds,
  tickets,
  users,
  zones,
} from "@/db/schema";
import { getEnv } from "@/lib/env";
import { signTicketQr } from "@/lib/qr";
import { getScannerEventContext, listCheckInEligibleEvents, listRecentCheckInLogs } from "../queries";
import { CheckInServiceError, scanTicketForEvent } from "../service";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("check-in service & queries integration", () => {
  const db = getTestDb();
  const suffix = uniqueTestSuffix();

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdHoldIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdOrderItemIds: string[] = [];
  const createdTicketIds: string[] = [];

  let managerId: string;
  let staffId: string;
  let adminNonMemberId: string;
  let buyerId: string;
  let orgId: string;
  let categoryId: string;

  let openEventId: string;
  let archivedOpenEventId: string;
  let otherOpenEventId: string;
  let futureEventId: string;
  let cancelledEventId: string;

  let raceTicketId: string;
  let raceTicketCode: string;
  let archivedTicketId: string;
  let archivedTicketQr: string;
  let otherEventTicketId: string;
  let otherEventTicketQr: string;
  let refundPendingCode: string;
  let refundedCode: string;
  let invalidatedCode: string;

  beforeAll(async () => {
    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("ci-mgr"),
          emailVerified: true,
          name: "Check-in Manager",
          username: makeTestUsername("ci_mgr"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("ci-staff"),
          emailVerified: true,
          name: "Check-in Staff",
          username: makeTestUsername("ci_staff"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("ci-admin"),
          emailVerified: true,
          name: "Admin Non Member",
          username: makeTestUsername("ci_admin"),
          platformRole: "ADMIN",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("ci-buyer"),
          emailVerified: true,
          name: "Secret Buyer Name",
          username: makeTestUsername("ci_buyer"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    if (insertedUsers.length !== 4) throw new Error("Failed to seed test users");
    managerId = insertedUsers[0]!.id;
    staffId = insertedUsers[1]!.id;
    adminNonMemberId = insertedUsers[2]!.id;
    buyerId = insertedUsers[3]!.id;
    createdUserIds.push(managerId, staffId, adminNonMemberId, buyerId);

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `CI Cat ${suffix}`, slug: `ci-cat-${suffix}` })
      .returning({ id: eventCategories.id });
    if (!cat) throw new Error("Failed to seed category");
    categoryId = cat.id;
    createdCategoryIds.push(categoryId);

    const [org] = await db
      .insert(organizations)
      .values({
        requesterId: managerId,
        name: `CI Org ${suffix}`,
        contactEmail: makeTestEmail("ci-org"),
        status: "APPROVED",
      })
      .returning({ id: organizations.id });
    if (!org) throw new Error("Failed to seed organization");
    orgId = org.id;
    createdOrgIds.push(orgId);

    await db.insert(organizationMembers).values([
      { organizationId: orgId, userId: managerId, role: "MANAGER", active: true },
      { organizationId: orgId, userId: staffId, role: "CHECK_IN_STAFF", active: true },
    ]);

    const now = Date.now();
    const saleStart = new Date(now - 24 * 60 * 60 * 1000);
    const saleEnd = new Date(now - 2 * 60 * 60 * 1000);
    const openStart = new Date(now + 20 * 60 * 1000); // window already open (start - 60m)
    const openEnd = new Date(now + 3 * 60 * 60 * 1000);

    const futureSaleEnd = new Date(now + 5 * 60 * 60 * 1000);
    const futureStart = new Date(now + 6 * 60 * 60 * 1000);
    const futureEnd = new Date(now + 9 * 60 * 60 * 1000);

    const insertedEvents = await db
      .insert(events)
      .values([
        {
          organizationId: orgId,
          categoryId,
          title: `CI Open Event ${suffix}`,
          description: "Open event for check-in tests",
          venueName: "Nhà hát Hòa Bình",
          venueAddress: "TP.HCM",
          saleStart,
          saleEnd,
          startTime: openStart,
          endTime: openEnd,
          status: "DRAFT",
        },
        {
          organizationId: orgId,
          categoryId,
          title: `CI Archived Event ${suffix}`,
          description: "Archived published event",
          venueName: "Sân vận động",
          venueAddress: "TP.HCM",
          saleStart,
          saleEnd,
          startTime: openStart,
          endTime: openEnd,
          status: "DRAFT",
          archivedAt: new Date(now - 30 * 60 * 1000),
          archivedBy: managerId,
          archiveReason: "Hết vé",
        },
        {
          organizationId: orgId,
          categoryId,
          title: `CI Other Event ${suffix}`,
          description: "Second event for WRONG_EVENT test",
          venueName: "Nhà thi đấu",
          venueAddress: "TP.HCM",
          saleStart,
          saleEnd,
          startTime: openStart,
          endTime: openEnd,
          status: "DRAFT",
        },
        {
          organizationId: orgId,
          categoryId,
          title: `CI Future Event ${suffix}`,
          description: "Outside check-in window",
          venueName: "Cung văn hóa",
          venueAddress: "Hà Nội",
          saleStart,
          saleEnd: futureSaleEnd,
          startTime: futureStart,
          endTime: futureEnd,
          status: "PUBLISHED",
        },
        {
          organizationId: orgId,
          categoryId,
          title: `CI Cancelled Event ${suffix}`,
          description: "Cancelled event",
          venueName: "Nhà hát Lớn",
          venueAddress: "Hà Nội",
          saleStart,
          saleEnd,
          startTime: openStart,
          endTime: openEnd,
          status: "CANCELLED",
        },
      ])
      .returning({ id: events.id });

    if (insertedEvents.length !== 5) throw new Error("Failed to seed events");
    openEventId = insertedEvents[0]!.id;
    archivedOpenEventId = insertedEvents[1]!.id;
    otherOpenEventId = insertedEvents[2]!.id;
    futureEventId = insertedEvents[3]!.id;
    cancelledEventId = insertedEvents[4]!.id;
    createdEventIds.push(
      openEventId,
      archivedOpenEventId,
      otherOpenEventId,
      futureEventId,
      cancelledEventId,
    );

    const [openZone, archivedZone, otherZone] = await db
      .insert(zones)
      .values([
        { eventId: openEventId, name: "VIP", type: "STANDING", price: 500000, capacity: 20, soldQuantity: 4 },
        { eventId: archivedOpenEventId, name: "GA", type: "STANDING", price: 200000, capacity: 10, soldQuantity: 1 },
        { eventId: otherOpenEventId, name: "STD", type: "STANDING", price: 300000, capacity: 10, soldQuantity: 1 },
      ])
      .returning({ id: zones.id });

    // Publish after zones exist to satisfy trg_protect_published_zone_layout
    await db
      .update(events)
      .set({ status: "PUBLISHED" })
      .where(inArray(events.id, [openEventId, archivedOpenEventId, otherOpenEventId]));

    async function seedTicket(
      eventId: string,
      zoneId: string,
      zoneName: string,
      status: "ACTIVE" | "REFUND_PENDING" | "REFUNDED" | "INVALIDATED",
      label: string,
    ): Promise<{ id: string; code: string }> {
      const holdCreated = new Date(now - 2 * 60 * 60 * 1000);
      const holdExpiry = new Date(now - 60 * 60 * 1000);
      const [hold] = await db
        .insert(ticketHolds)
        .values({
          userId: buyerId,
          eventId,
          status: "CONSUMED",
          createdAt: holdCreated,
          expiresAt: holdExpiry,
        })
        .returning({ id: ticketHolds.id });
      if (!hold) throw new Error("Failed to seed hold");
      createdHoldIds.push(hold.id);

      const [order] = await db
        .insert(orders)
        .values({
          userId: buyerId,
          eventId,
          holdId: hold.id,
          orderCode: `ORD-CI-${randomUUID().slice(0, 8).toUpperCase()}`,
          subtotalAmount: 200000,
          discountAmount: 0,
          totalAmount: 200000,
          status: "PAID",
          paidAt: new Date(now - 90 * 60 * 1000),
        })
        .returning({ id: orders.id });
      if (!order) throw new Error("Failed to seed order");
      createdOrderIds.push(order.id);

      const [item] = await db
        .insert(orderItems)
        .values({
          orderId: order.id,
          zoneId,
          quantity: 1,
          unitPrice: 200000,
          zoneNameSnapshot: zoneName,
          seatLabelSnapshot: null,
        })
        .returning({ id: orderItems.id });
      if (!item) throw new Error("Failed to seed order item");
      createdOrderItemIds.push(item.id);

      const code = `TC-${label}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const [ticket] = await db
        .insert(tickets)
        .values({
          orderItemId: item.id,
          ticketCode: code,
          paidAmount: 200000,
          status,
        })
        .returning({ id: tickets.id, code: tickets.ticketCode });
      if (!ticket) throw new Error("Failed to seed ticket");
      createdTicketIds.push(ticket.id);
      return ticket;
    }

    const raceT = await seedTicket(openEventId, openZone!.id, "VIP", "ACTIVE", "RACE");
    raceTicketId = raceT.id;
    raceTicketCode = raceT.code;

    const rpT = await seedTicket(openEventId, openZone!.id, "VIP", "REFUND_PENDING", "RP");
    refundPendingCode = rpT.code;

    const rfT = await seedTicket(openEventId, openZone!.id, "VIP", "REFUNDED", "RF");
    refundedCode = rfT.code;

    const invT = await seedTicket(openEventId, openZone!.id, "VIP", "INVALIDATED", "INV");
    invalidatedCode = invT.code;

    const archT = await seedTicket(archivedOpenEventId, archivedZone!.id, "GA", "ACTIVE", "ARCH");
    archivedTicketId = archT.id;
    archivedTicketQr = signTicketQr(
      { id: archT.id, name: "Archived Event Ticket" },
      getEnv().TICKET_QR_SECRET,
    );

    const otherT = await seedTicket(otherOpenEventId, otherZone!.id, "STD", "ACTIVE", "OTHER");
    otherEventTicketId = otherT.id;
    otherEventTicketQr = signTicketQr(
      { id: otherT.id, name: "Other Event Ticket" },
      getEnv().TICKET_QR_SECRET,
    );
  });

  afterAll(async () => {
    const deleteAllFixtures = async (
      executor: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
      ignoreErrors: boolean,
    ) => {
      const run = async (fn: () => Promise<unknown>) => {
        if (ignoreErrors) {
          await fn().catch(() => undefined);
        } else {
          await fn();
        }
      };

      if (createdEventIds.length > 0) {
        await run(() =>
          executor.delete(checkInLogs).where(inArray(checkInLogs.eventId, createdEventIds)),
        );
      }
      if (createdTicketIds.length > 0) {
        await run(() => executor.delete(tickets).where(inArray(tickets.id, createdTicketIds)));
      }
      if (createdOrderItemIds.length > 0) {
        await run(() =>
          executor.delete(orderItems).where(inArray(orderItems.id, createdOrderItemIds)),
        );
      }
      if (createdOrderIds.length > 0) {
        await run(() => executor.delete(orders).where(inArray(orders.id, createdOrderIds)));
      }
      if (createdHoldIds.length > 0) {
        await run(() =>
          executor.delete(ticketHoldItems).where(inArray(ticketHoldItems.holdId, createdHoldIds)),
        );
        await run(() =>
          executor.delete(ticketHolds).where(inArray(ticketHolds.id, createdHoldIds)),
        );
      }
      if (createdEventIds.length > 0) {
        // Revert status to DRAFT before deleting zones/events when triggers are active
        await run(() =>
          executor
            .update(events)
            .set({ status: "DRAFT" })
            .where(inArray(events.id, createdEventIds)),
        );
        const zoneRows = await executor
          .select({ id: zones.id })
          .from(zones)
          .where(inArray(zones.eventId, createdEventIds))
          .catch(() => [] as Array<{ id: string }>);
        const zoneIds = zoneRows.map((z) => z.id);
        if (zoneIds.length > 0) {
          await run(() => executor.delete(seats).where(inArray(seats.zoneId, zoneIds)));
          await run(() => executor.delete(zones).where(inArray(zones.id, zoneIds)));
        }
        await run(() => executor.delete(events).where(inArray(events.id, createdEventIds)));
      }
      if (createdOrgIds.length > 0) {
        await run(() =>
          executor
            .delete(commissionRules)
            .where(inArray(commissionRules.organizationId, createdOrgIds)),
        );
        await run(() =>
          executor
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds)),
        );
        await run(() =>
          executor.delete(organizations).where(inArray(organizations.id, createdOrgIds)),
        );
      }
      if (createdCategoryIds.length > 0) {
        await run(() =>
          executor.delete(eventCategories).where(inArray(eventCategories.id, createdCategoryIds)),
        );
      }
      if (createdUserIds.length > 0) {
        await run(() => executor.delete(users).where(inArray(users.id, createdUserIds)));
      }
    };

    await db
      .transaction(async (tx) => {
        // Bypass trg_protect_last_manager during test fixture teardown when running as superuser (e.g., CI Postgres)
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        await deleteAllFixtures(tx, false);
      })
      .catch(async () => {
        // Fallback for non-superuser DB roles: best-effort explicit child-before-parent cleanup
        await deleteAllFixtures(db, true);
      });
  });

  it("handles concurrent scans on the same ACTIVE ticket: 1 success, 1 already checked in", async () => {
    const [r1, r2] = await Promise.all([
      scanTicketForEvent(staffId, openEventId, raceTicketCode),
      scanTicketForEvent(staffId, openEventId, raceTicketCode),
    ]);

    const codes = [r1.detailCode, r2.detailCode].sort();
    expect(codes).toEqual(["ALREADY_CHECKED_IN", "CHECKED_IN_SUCCESS"]);
    const successCount = [r1, r2].filter((r) => r.ok).length;
    expect(successCount).toBe(1);

    const [ticketRow] = await db
      .select({ status: tickets.status, usedAt: tickets.usedAt })
      .from(tickets)
      .where(eq(tickets.id, raceTicketId));
    expect(ticketRow?.status).toBe("USED");
    expect(ticketRow?.usedAt).not.toBeNull();
  });

  it("includes archived PUBLISHED events in selector and allows valid check-in", async () => {
    const eligible = await listCheckInEligibleEvents(staffId);
    const archivedItem = eligible.find((e) => e.id === archivedOpenEventId);
    expect(archivedItem).toBeDefined();
    expect(archivedItem?.archivedAt).not.toBeNull();
    expect(archivedItem?.windowOpen).toBe(true);

    const outcome = await scanTicketForEvent(staffId, archivedOpenEventId, archivedTicketQr);
    expect(outcome.ok).toBe(true);
    expect(outcome.detailCode).toBe("CHECKED_IN_SUCCESS");
    expect(outcome.ticketId).toBe(archivedTicketId);
  });

  it("redacts buyerName and ticketId on WRONG_EVENT and never leaks ticketId/ticketCode in logs", async () => {
    const outcome = await scanTicketForEvent(staffId, openEventId, otherEventTicketQr);
    expect(outcome.ok).toBe(false);
    expect(outcome.detailCode).toBe("WRONG_EVENT");
    expect(outcome.ticketId).toBeNull();
    expect(outcome.buyerName).toBeNull();
    expect(outcome.zoneName).toBeNull();
    expect(outcome.seatLabel).toBeNull();
    expect(outcome.usedAt).toBeNull();

    // Verify DB log itself has ticket_id = NULL for WRONG_EVENT
    const [wrongLog] = await db
      .select({ ticketId: checkInLogs.ticketId, result: checkInLogs.result })
      .from(checkInLogs)
      .where(
        and(eq(checkInLogs.eventId, openEventId), eq(checkInLogs.detailCode, "WRONG_EVENT")),
      )
      .limit(1);
    expect(wrongLog?.result).toBe("WRONG_EVENT");
    expect(wrongLog?.ticketId).toBeNull();

    // Verify recent logs omit ticketCode and raw QR
    const logs = await listRecentCheckInLogs(openEventId, 25);
    expect(logs.length).toBeGreaterThan(0);
    for (const log of logs) {
      expect("ticketCode" in log).toBe(false);
      expect("qrContent" in log).toBe(false);
      expect("buyerName" in log).toBe(false);
      expect("ticketId" in log).toBe(false);
    }

    // Confirm other event ticket is still ACTIVE
    const [otherRow] = await db
      .select({ status: tickets.status })
      .from(tickets)
      .where(eq(tickets.id, otherEventTicketId));
    expect(otherRow?.status).toBe("ACTIVE");
  });

  it("blocks ADMIN who is not an active member of the event org without logging", async () => {
    await expect(
      scanTicketForEvent(adminNonMemberId, openEventId, raceTicketCode),
    ).rejects.toThrowError(CheckInServiceError);

    await expect(
      scanTicketForEvent(adminNonMemberId, openEventId, raceTicketCode),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(getScannerEventContext(adminNonMemberId, openEventId)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const unauthorizedLogs = await db
      .select({ id: checkInLogs.id })
      .from(checkInLogs)
      .where(
        and(eq(checkInLogs.eventId, openEventId), eq(checkInLogs.actorId, adminNonMemberId)),
      );
    expect(unauthorizedLogs).toHaveLength(0);
  });

  it("returns exact detail codes for outside window, cancelled, invalid QR, and inactive ticket statuses", async () => {
    const outWindow = await scanTicketForEvent(staffId, futureEventId, raceTicketCode);
    expect(outWindow.detailCode).toBe("OUTSIDE_WINDOW");
    expect(outWindow.result).toBe("OUTSIDE_WINDOW");

    const cancelled = await scanTicketForEvent(staffId, cancelledEventId, raceTicketCode);
    expect(cancelled.detailCode).toBe("EVENT_CANCELLED");
    expect(cancelled.result).toBe("INACTIVE_TICKET");

    const badQr = await scanTicketForEvent(staffId, openEventId, "eyJpZCI6IjEifQ.badSigHere");
    expect(badQr.detailCode).toBe("INVALID_SIGNATURE");
    expect(badQr.result).toBe("INVALID_CODE");

    const notFound = await scanTicketForEvent(staffId, openEventId, "TC-DOES-NOT-EXIST");
    expect(notFound.detailCode).toBe("TICKET_NOT_FOUND");
    expect(notFound.result).toBe("INVALID_CODE");

    const rp = await scanTicketForEvent(staffId, openEventId, refundPendingCode);
    expect(rp.detailCode).toBe("TICKET_REFUND_PENDING");
    expect(rp.result).toBe("INACTIVE_TICKET");

    const rf = await scanTicketForEvent(staffId, openEventId, refundedCode);
    expect(rf.detailCode).toBe("TICKET_REFUNDED");
    expect(rf.result).toBe("INACTIVE_TICKET");

    const inv = await scanTicketForEvent(staffId, openEventId, invalidatedCode);
    expect(inv.detailCode).toBe("TICKET_INVALID_STATUS");
    expect(inv.result).toBe("INACTIVE_TICKET");
  });
});
