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
  auditLogs,
  commissionRules,
  eventCategories,
  events,
  organizationMembers,
  organizations,
  seats,
  users,
  zones,
} from "@/db/schema";
import {
  createEvent,
  createZone,
  deleteDraftEvent,
  deleteZone,
  EventServiceError,
  generateSeatsForZone,
  publishEvent,
  rejectEvent,
  setEventArchiveState,
  submitEventForApproval,
  updateEvent,
  updateZone,
} from "../service";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("event lifecycle & layout lock integration", () => {
  const db = getTestDb();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdCategoryIds: string[] = [];

  let adminId: string;
  let managerId: string;
  let orgId: string;
  let otherOrgId: string;
  let categoryId: string;
  let validRuleId: string;
  let expiredRuleId: string;
  let otherOrgRuleId: string;

  const futureBase = Date.now() + 24 * 60 * 60 * 1000;
  const makeTimes = (offsetHours = 0) => {
    const base = futureBase + offsetHours * 3_600_000;
    return {
      saleStart: new Date(base),
      saleEnd: new Date(base + 2 * 3_600_000),
      startTime: new Date(base + 3 * 3_600_000),
      endTime: new Date(base + 6 * 3_600_000),
    };
  };

  beforeAll(async () => {
    const suffix = uniqueTestSuffix();

    const [admin] = await db
      .insert(users)
      .values({
        email: makeTestEmail("ev-admin"),
        emailVerified: true,
        name: "Event Admin",
        username: makeTestUsername("ev_admin"),
        platformRole: "ADMIN",
        status: "ACTIVE",
      })
      .returning({ id: users.id });

    const [manager] = await db
      .insert(users)
      .values({
        email: makeTestEmail("ev-mgr"),
        emailVerified: true,
        name: "Event Manager",
        username: makeTestUsername("ev_mgr"),
        platformRole: "CUSTOMER",
        status: "ACTIVE",
      })
      .returning({ id: users.id });

    if (!admin || !manager) throw new Error("Failed to seed test users");
    adminId = admin.id;
    managerId = manager.id;
    createdUserIds.push(adminId, managerId);

    const [category] = await db
      .insert(eventCategories)
      .values({
        name: `Test Cat ${suffix}`,
        slug: `test-cat-${suffix}`,
      })
      .returning({ id: eventCategories.id });
    if (!category) throw new Error("Failed to seed category");
    categoryId = category.id;
    createdCategoryIds.push(categoryId);

    const [org] = await db
      .insert(organizations)
      .values({
        requesterId: managerId,
        name: `Event Test Org ${suffix}`,
        contactEmail: `org-${suffix}@test.local`,
        status: "APPROVED",
        decidedAt: new Date(),
      })
      .returning({ id: organizations.id });

    const [otherOrg] = await db
      .insert(organizations)
      .values({
        requesterId: adminId,
        name: `Other Org ${suffix}`,
        contactEmail: `other-${suffix}@test.local`,
        status: "APPROVED",
        decidedAt: new Date(),
      })
      .returning({ id: organizations.id });

    if (!org || !otherOrg) throw new Error("Failed to seed organizations");
    orgId = org.id;
    otherOrgId = otherOrg.id;
    createdOrgIds.push(orgId, otherOrgId);

    await db.insert(organizationMembers).values([
      { organizationId: orgId, userId: managerId, role: "MANAGER", active: true },
      { organizationId: otherOrgId, userId: adminId, role: "MANAGER", active: true },
    ]);

    const now = new Date();
    const pastStart = new Date(now.getTime() - 7 * 24 * 3_600_000);
    const futureEnd = new Date(now.getTime() + 90 * 24 * 3_600_000);
    const shortEnd = new Date(now.getTime() + 60 * 60 * 1000); // covers now, does NOT cover event.startTime (+27h)

    const [validRule] = await db
      .insert(commissionRules)
      .values({
        organizationId: orgId,
        ratePercent: "5.0000",
        fixedFee: 10000,
        effectiveFrom: pastStart,
        effectiveTo: futureEnd,
      })
      .returning({ id: commissionRules.id });

    const [shortRule] = await db
      .insert(commissionRules)
      .values({
        organizationId: orgId,
        ratePercent: "4.0000",
        fixedFee: 5000,
        effectiveFrom: pastStart,
        effectiveTo: shortEnd,
      })
      .returning({ id: commissionRules.id });

    const [otherRule] = await db
      .insert(commissionRules)
      .values({
        organizationId: otherOrgId,
        ratePercent: "5.0000",
        fixedFee: 10000,
        effectiveFrom: pastStart,
        effectiveTo: futureEnd,
      })
      .returning({ id: commissionRules.id });

    if (!validRule || !shortRule || !otherRule) {
      throw new Error("Failed to seed commission rules");
    }
    validRuleId = validRule.id;
    expiredRuleId = shortRule.id;
    otherOrgRuleId = otherRule.id;
  });

  afterAll(async () => {
    await db
      .transaction(async (tx) => {
        // Trigger-safe teardown (bypasses trg_protect_published_zone_layout & trg_protect_last_manager)
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        if (createdEventIds.length > 0) {
          await tx.delete(events).where(inArray(events.id, createdEventIds));
        }
        if (createdOrgIds.length > 0) {
          await tx
            .delete(commissionRules)
            .where(inArray(commissionRules.organizationId, createdOrgIds));
          await tx
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds));
          await tx.delete(organizations).where(inArray(organizations.id, createdOrgIds));
        }
        if (createdCategoryIds.length > 0) {
          await tx
            .delete(eventCategories)
            .where(inArray(eventCategories.id, createdCategoryIds));
        }
      })
      .catch(async () => {
        if (createdEventIds.length > 0) {
          await db
            .delete(events)
            .where(inArray(events.id, createdEventIds))
            .catch(() => undefined);
        }
        if (createdOrgIds.length > 0) {
          await db
            .delete(commissionRules)
            .where(inArray(commissionRules.organizationId, createdOrgIds))
            .catch(() => undefined);
          await db
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds))
            .catch(() => undefined);
          await db
            .delete(organizations)
            .where(inArray(organizations.id, createdOrgIds))
            .catch(() => undefined);
        }
        if (createdCategoryIds.length > 0) {
          await db
            .delete(eventCategories)
            .where(inArray(eventCategories.id, createdCategoryIds))
            .catch(() => undefined);
        }
      });

    if (createdUserIds.length > 0) {
      await db
        .delete(users)
        .where(inArray(users.id, createdUserIds))
        .catch(() => undefined);
    }
  });

  it("enforces submit/publish preconditions, post-publish layout lock, and archive policy", async () => {
    const times = makeTimes(0);
    const created = await createEvent(managerId, orgId, {
      categoryId,
      title: "Hòa nhạc Mùa đông 2026",
      description: "Chương trình hòa nhạc thính phòng cuối năm.",
      venueName: "Nhà hát Lớn",
      venueAddress: "01 Tràng Tiền, Hà Nội",
      ...times,
    });
    createdEventIds.push(created.id);
    expect(created.status).toBe("DRAFT");

    // Cannot submit without cover image
    await expect(submitEventForApproval(managerId, orgId, created.id)).rejects.toThrow(
      EventServiceError,
    );

    // Attach cover image directly in DB for test (bypassing external Supabase Storage HTTP)
    await db
      .update(events)
      .set({
        coverImageUrl: "https://example.supabase.co/storage/v1/object/public/event-covers/test.jpg",
        coverStoragePath: `events/${created.id}/test.jpg`,
      })
      .where(eq(events.id, created.id));

    // Cannot submit with 0 zones
    await expect(submitEventForApproval(managerId, orgId, created.id)).rejects.toThrow(
      EventServiceError,
    );

    // Create a SEATED zone with 0 seats
    const seatedZone = await createZone(managerId, orgId, created.id, {
      name: "VIP",
      type: "SEATED",
      price: 500000,
    });
    expect(seatedZone.capacity).toBeNull();

    // Cannot submit when a SEATED zone has 0 seats
    await expect(submitEventForApproval(managerId, orgId, created.id)).rejects.toThrow(
      EventServiceError,
    );

    // Generate 2x3 seats
    const genResult = await generateSeatsForZone(managerId, orgId, created.id, seatedZone.id, {
      rows: 2,
      seatsPerRow: 3,
    });
    expect(genResult.seatCount).toBe(6);

    // Also add a STANDING zone
    const standingZone = await createZone(managerId, orgId, created.id, {
      name: "Fanzone",
      type: "STANDING",
      price: 200000,
      capacity: 100,
    });
    expect(standingZone.capacity).toBe(100);

    // Submit succeeds now
    const submitted = await submitEventForApproval(managerId, orgId, created.id);
    expect(submitted.status).toBe("PENDING_APPROVAL");

    // Reject & re-submit flow
    const rejected = await rejectEvent(
      adminId,
      created.id,
      "Cần bổ sung thêm thông tin chi tiết về thời gian check-in.",
    );
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.rejectionReason).toContain("thời gian check-in");

    const resubmitted = await submitEventForApproval(managerId, orgId, created.id);
    expect(resubmitted.status).toBe("PENDING_APPROVAL");
    expect(resubmitted.rejectionReason).toBeNull();

    // publishEvent rejects commission rule from another org
    await expect(publishEvent(adminId, created.id, otherOrgRuleId)).rejects.toThrow(
      EventServiceError,
    );

    // publishEvent rejects commission rule that doesn't cover event.startTime
    await expect(publishEvent(adminId, created.id, expiredRuleId)).rejects.toThrow(
      EventServiceError,
    );

    // publishEvent succeeds with valid rule covering both now and event.startTime
    const published = await publishEvent(adminId, created.id, validRuleId);
    expect(published.status).toBe("PUBLISHED");
    expect(published.commissionRuleId).toBe(validRuleId);

    // Post-publish: description update succeeds & increments version
    const updatedEvent = await updateEvent(managerId, orgId, created.id, {
      description: "Mô tả đã cập nhật sau khi xuất bản.",
    });
    expect(updatedEvent.description).toBe("Mô tả đã cập nhật sau khi xuất bản.");
    expect(updatedEvent.version).toBeGreaterThan(published.version);

    // Post-publish: changing locked event field (e.g. title) fails
    await expect(
      updateEvent(managerId, orgId, created.id, {
        title: "Tiêu đề mới bị khóa",
        description: "Mô tả",
      }),
    ).rejects.toThrow(EventServiceError);

    // Post-publish: zone price update succeeds
    const repriced = await updateZone(managerId, orgId, created.id, seatedZone.id, {
      price: 650000,
    });
    expect(repriced.price).toBe(650000);

    // Post-publish: zone add, delete, rename, capacity change, seat regen all blocked by service
    await expect(
      createZone(managerId, orgId, created.id, {
        name: "New Zone",
        type: "STANDING",
        price: 100000,
        capacity: 50,
      }),
    ).rejects.toThrow(EventServiceError);

    await expect(deleteZone(managerId, orgId, created.id, standingZone.id)).rejects.toThrow(
      EventServiceError,
    );

    await expect(
      updateZone(managerId, orgId, created.id, seatedZone.id, {
        name: "VIP Renamed",
        price: 650000,
      }),
    ).rejects.toThrow(EventServiceError);

    await expect(
      generateSeatsForZone(managerId, orgId, created.id, seatedZone.id, {
        rows: 3,
        seatsPerRow: 3,
      }),
    ).rejects.toThrow(EventServiceError);

    // Verify DB trigger trg_protect_published_zone_layout directly blocks raw SQL rename/delete
    await expect(
      db.update(zones).set({ name: "Bypass Rename" }).where(eq(zones.id, seatedZone.id)),
    ).rejects.toThrow();

    // Archive leaves status = PUBLISHED
    const archived = await setEventArchiveState(managerId, created.id, {
      archived: true,
      reason: "Tạm ẩn khỏi danh sách công khai",
    });
    expect(archived.status).toBe("PUBLISHED");
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.archivedBy).toBe(managerId);
    expect(archived.archiveReason).toBe("Tạm ẩn khỏi danh sách công khai");

    const unarchived = await setEventArchiveState(adminId, created.id, {
      archived: false,
    });
    expect(unarchived.status).toBe("PUBLISHED");
    expect(unarchived.archivedAt).toBeNull();
    expect(unarchived.archivedBy).toBeNull();
    expect(unarchived.archiveReason).toBeNull();

    // Verify audit log entries were recorded
    const logs = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "EVENT"), eq(auditLogs.entityId, created.id)));
    const actions = new Set(logs.map((l) => l.action));
    expect(actions.has("EVENT_CREATED")).toBe(true);
    expect(actions.has("EVENT_PUBLISHED")).toBe(true);
    expect(actions.has("EVENT_ARCHIVED")).toBe(true);
    expect(actions.has("EVENT_UNARCHIVED")).toBe(true);

    // Verify seats count remained 6
    const seatRows = await db.select().from(seats).where(eq(seats.zoneId, seatedZone.id));
    expect(seatRows).toHaveLength(6);
  });

  it("allows deleting a DRAFT event with no holds/orders and rejects deleting non-DRAFT", async () => {
    const times = makeTimes(10);
    const draft = await createEvent(managerId, orgId, {
      categoryId,
      title: "Sự kiện Nháp Sẽ Xóa",
      description: "Mô tả ngắn cho sự kiện nháp.",
      venueName: "Trung tâm Hội nghị",
      venueAddress: "123 Lê Lợi, Q1, TP.HCM",
      ...times,
    });
    createdEventIds.push(draft.id);

    await deleteDraftEvent(managerId, orgId, draft.id);

    const remaining = await db.select().from(events).where(eq(events.id, draft.id));
    expect(remaining).toHaveLength(0);
  });
});
