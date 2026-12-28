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
  couponRedemptions,
  coupons,
  eventCategories,
  events,
  orders,
  organizationMembers,
  organizations,
  ticketHolds,
  users,
  zones,
} from "@/db/schema";
import { listOrganizationCoupons } from "../queries";
import {
  CouponServiceError,
  createCoupon,
  deleteCoupon,
  toggleCouponActive,
  updateCoupon,
} from "../service";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("organizer coupon management integration", () => {
  const db = getTestDb();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdCouponIds: string[] = [];
  const createdHoldIds: string[] = [];
  const createdOrderIds: string[] = [];

  let managerId: string;
  let otherManagerId: string;
  let buyerId: string;
  let orgId: string;
  let otherOrgId: string;
  let pendingOrgId: string;
  let categoryId: string;
  let eventId: string;
  let orderSeq = 0;

  const now = Date.now();
  const hour = 3_600_000;
  const defaultFrom = new Date(now - hour);
  const defaultTo = new Date(now + 48 * hour);

  async function seedOrder(opts: { couponId: string | null }) {
    orderSeq += 1;
    const suffix = uniqueTestSuffix();
    const [hold] = await db
      .insert(ticketHolds)
      .values({
        userId: buyerId,
        eventId,
        status: "CONSUMED",
        createdAt: new Date(now - 2 * hour),
        expiresAt: new Date(now - hour),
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
        couponId: opts.couponId,
        orderCode: `CPNTEST-${suffix}-${orderSeq}`,
        subtotalAmount: 200_000,
        discountAmount: 20_000,
        totalAmount: 180_000,
        status: "PAID",
        paidAt: new Date(now - hour),
      })
      .returning({ id: orders.id });
    if (!order) throw new Error("Failed to seed order");
    createdOrderIds.push(order.id);
    return order.id;
  }

  beforeAll(async () => {
    const suffix = uniqueTestSuffix();

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("cpn-mgr"),
          emailVerified: true,
          name: "Coupon Manager",
          username: makeTestUsername("cpn_mgr"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("cpn-other-mgr"),
          emailVerified: true,
          name: "Other Coupon Manager",
          username: makeTestUsername("cpn_omgr"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("cpn-buyer"),
          emailVerified: true,
          name: "Coupon Buyer",
          username: makeTestUsername("cpn_buyer"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    if (insertedUsers.length !== 3) throw new Error("Failed to seed users");
    managerId = insertedUsers[0]!.id;
    otherManagerId = insertedUsers[1]!.id;
    buyerId = insertedUsers[2]!.id;
    createdUserIds.push(managerId, otherManagerId, buyerId);

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `Coupon Cat ${suffix}`, slug: `coupon-cat-${suffix}` })
      .returning({ id: eventCategories.id });
    if (!cat) throw new Error("Failed to seed category");
    categoryId = cat.id;
    createdCategoryIds.push(categoryId);

    const insertedOrgs = await db
      .insert(organizations)
      .values([
        {
          requesterId: managerId,
          name: `Coupon Org ${suffix}`,
          contactEmail: `cpn-org-${suffix}@test.local`,
          status: "APPROVED",
          decidedAt: new Date(),
        },
        {
          requesterId: otherManagerId,
          name: `Other Coupon Org ${suffix}`,
          contactEmail: `cpn-other-${suffix}@test.local`,
          status: "APPROVED",
          decidedAt: new Date(),
        },
        {
          requesterId: managerId,
          name: `Pending Coupon Org ${suffix}`,
          contactEmail: `cpn-pending-${suffix}@test.local`,
          status: "PENDING_APPROVAL",
        },
      ])
      .returning({ id: organizations.id });

    if (insertedOrgs.length !== 3) throw new Error("Failed to seed organizations");
    orgId = insertedOrgs[0]!.id;
    otherOrgId = insertedOrgs[1]!.id;
    pendingOrgId = insertedOrgs[2]!.id;
    createdOrgIds.push(orgId, otherOrgId, pendingOrgId);

    await db.insert(organizationMembers).values([
      { organizationId: orgId, userId: managerId, role: "MANAGER", active: true },
      { organizationId: otherOrgId, userId: otherManagerId, role: "MANAGER", active: true },
    ]);

    const [ev] = await db
      .insert(events)
      .values({
        organizationId: orgId,
        categoryId,
        title: `Coupon Test Event ${suffix}`,
        description: "Sự kiện kiểm thử quản lý mã khuyến mãi.",
        venueName: "Nhà hát Lớn",
        venueAddress: "01 Tràng Tiền, Hà Nội",
        saleStart: new Date(now - 2 * hour),
        saleEnd: new Date(now + 12 * hour),
        startTime: new Date(now + 24 * hour),
        endTime: new Date(now + 27 * hour),
        status: "DRAFT",
      })
      .returning({ id: events.id });
    if (!ev) throw new Error("Failed to seed event");
    eventId = ev.id;
    createdEventIds.push(eventId);

    // Seed zones BEFORE publishing event (trg_protect_published_zone_layout)
    await db.insert(zones).values({
      eventId,
      name: "GA Standing",
      type: "STANDING",
      price: 200_000,
      capacity: 100,
    });

    await db.update(events).set({ status: "PUBLISHED" }).where(eq(events.id, eventId));
  });

  afterAll(async () => {
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        if (createdOrderIds.length > 0) {
          await tx
            .delete(couponRedemptions)
            .where(inArray(couponRedemptions.orderId, createdOrderIds));
          await tx.delete(orders).where(inArray(orders.id, createdOrderIds));
        }
        if (createdHoldIds.length > 0) {
          await tx.delete(ticketHolds).where(inArray(ticketHolds.id, createdHoldIds));
        }
        if (createdCouponIds.length > 0) {
          await tx.delete(coupons).where(inArray(coupons.id, createdCouponIds));
        }
        if (createdEventIds.length > 0) {
          await tx.delete(zones).where(inArray(zones.eventId, createdEventIds));
          await tx.delete(events).where(inArray(events.id, createdEventIds));
        }
        if (createdUserIds.length > 0) {
          await tx.delete(auditLogs).where(inArray(auditLogs.actorId, createdUserIds));
        }
        if (createdOrgIds.length > 0) {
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
        if (createdUserIds.length > 0) {
          await tx.delete(users).where(inArray(users.id, createdUserIds));
        }
      })
      .catch(async () => {
        if (createdOrderIds.length > 0) {
          await db
            .delete(couponRedemptions)
            .where(inArray(couponRedemptions.orderId, createdOrderIds))
            .catch(() => undefined);
          await db
            .delete(orders)
            .where(inArray(orders.id, createdOrderIds))
            .catch(() => undefined);
        }
        if (createdHoldIds.length > 0) {
          await db
            .delete(ticketHolds)
            .where(inArray(ticketHolds.id, createdHoldIds))
            .catch(() => undefined);
        }
        if (createdCouponIds.length > 0) {
          await db
            .delete(coupons)
            .where(inArray(coupons.id, createdCouponIds))
            .catch(() => undefined);
        }
        if (createdEventIds.length > 0) {
          await db
            .delete(zones)
            .where(inArray(zones.eventId, createdEventIds))
            .catch(() => undefined);
          await db
            .delete(events)
            .where(inArray(events.id, createdEventIds))
            .catch(() => undefined);
        }
        if (createdOrgIds.length > 0) {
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
        if (createdUserIds.length > 0) {
          await db
            .delete(users)
            .where(inArray(users.id, createdUserIds))
            .catch(() => undefined);
        }
      });
  });

  it("creates coupons with normalized code, rejects duplicate code per org, allows same code across orgs, and rejects non-approved org", async () => {
    const suffix = uniqueTestSuffix().toUpperCase();
    const rawCode = `  sale_${suffix.toLowerCase()}  `;
    const normalizedCode = `SALE_${suffix}`;

    const created = await createCoupon(managerId, orgId, {
      code: rawCode,
      discountType: "PERCENTAGE",
      percentageValue: 15.5,
      fixedAmount: null,
      maxDiscountAmount: 100_000,
      maxUses: 50,
      validFrom: defaultFrom,
      validTo: defaultTo,
      active: true,
    });
    createdCouponIds.push(created.id);

    expect(created.code).toBe(normalizedCode);
    expect(created.discountType).toBe("PERCENTAGE");
    expect(created.percentageValue).toBe("15.50");
    expect(created.fixedAmount).toBeNull();
    expect(created.maxDiscountAmount).toBe(100_000);
    expect(created.maxUses).toBe(50);
    expect(created.active).toBe(true);

    const [audit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "COUPON"),
          eq(auditLogs.entityId, created.id),
          eq(auditLogs.action, "COUPON_CREATED"),
        ),
      );
    expect(audit).toBeDefined();

    // Duplicate code in same org (different casing) -> DUPLICATE_CODE
    await expect(
      createCoupon(managerId, orgId, {
        code: normalizedCode.toLowerCase(),
        discountType: "FIXED_AMOUNT",
        percentageValue: null,
        fixedAmount: 20_000,
        maxDiscountAmount: null,
        maxUses: 10,
        validFrom: defaultFrom,
        validTo: defaultTo,
        active: true,
      }),
    ).rejects.toMatchObject({ code: "DUPLICATE_CODE" });

    // Same code in another org is allowed
    const otherCreated = await createCoupon(otherManagerId, otherOrgId, {
      code: normalizedCode,
      discountType: "FIXED_AMOUNT",
      percentageValue: null,
      fixedAmount: 25_000,
      maxDiscountAmount: null,
      maxUses: 10,
      validFrom: defaultFrom,
      validTo: defaultTo,
      active: true,
    });
    createdCouponIds.push(otherCreated.id);
    expect(otherCreated.organizationId).toBe(otherOrgId);

    // Non-approved org rejected
    await expect(
      createCoupon(managerId, pendingOrgId, {
        code: `PEND_${suffix}`,
        discountType: "PERCENTAGE",
        percentageValue: 10,
        fixedAmount: null,
        maxUses: 5,
        validFrom: defaultFrom,
        validTo: defaultTo,
        active: true,
      }),
    ).rejects.toBeInstanceOf(CouponServiceError);

    // Invalid UUID rejected cleanly before DB query
    await expect(
      createCoupon(managerId, "not-a-uuid", {
        code: `BADUUID_${suffix}`,
        discountType: "PERCENTAGE",
        percentageValue: 10,
        fixedAmount: null,
        maxUses: 5,
        validFrom: defaultFrom,
        validTo: defaultTo,
        active: true,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    expect(await listOrganizationCoupons("not-a-uuid")).toEqual([]);
  });

  it("updates coupon, enforces maxUses >= live RESERVED+CONSUMED, and aggregates usage accurately", async () => {
    const suffix = uniqueTestSuffix().toUpperCase();
    const coupon = await createCoupon(managerId, orgId, {
      code: `EDIT_${suffix}`,
      discountType: "PERCENTAGE",
      percentageValue: 20,
      fixedAmount: null,
      maxDiscountAmount: 80_000,
      maxUses: 10,
      validFrom: defaultFrom,
      validTo: defaultTo,
      active: true,
    });
    createdCouponIds.push(coupon.id);

    const consumedOrderId = await seedOrder({ couponId: coupon.id });
    const liveReservedOrderId = await seedOrder({ couponId: coupon.id });
    const expiredReservedOrderId = await seedOrder({ couponId: coupon.id });
    const releasedOrderId = await seedOrder({ couponId: coupon.id });

    await db.insert(couponRedemptions).values([
      {
        couponId: coupon.id,
        orderId: consumedOrderId,
        status: "CONSUMED",
        reservedAt: new Date(now - 2 * hour),
        expiresAt: new Date(now - hour),
        consumedAt: new Date(now - hour),
      },
      {
        couponId: coupon.id,
        orderId: liveReservedOrderId,
        status: "RESERVED",
        reservedAt: new Date(now - 5 * 60_000),
        expiresAt: new Date(now + 10 * 60_000),
      },
      {
        couponId: coupon.id,
        orderId: expiredReservedOrderId,
        status: "RESERVED",
        reservedAt: new Date(now - 2 * hour),
        expiresAt: new Date(now - 60_000),
      },
      {
        couponId: coupon.id,
        orderId: releasedOrderId,
        status: "RELEASED",
        reservedAt: new Date(now - 2 * hour),
        expiresAt: new Date(now - hour),
        releasedAt: new Date(now - hour),
      },
    ]);

    // Check aggregated counts (no Cartesian multiplication across orders & redemptions)
    const listed = await listOrganizationCoupons(orgId);
    const entry = listed.find((c) => c.id === coupon.id);
    expect(entry).toBeDefined();
    expect(entry?.consumedCount).toBe(1);
    expect(entry?.reservedCount).toBe(1);
    expect(entry?.usedCount).toBe(2);
    expect(entry?.totalRedemptions).toBe(4);
    expect(entry?.orderReferenceCount).toBe(4);
    expect(entry?.canDelete).toBe(false);

    // Lowering maxUses below live usedCount (2) must fail
    await expect(
      updateCoupon(managerId, orgId, coupon.id, {
        code: `EDIT_${suffix}`,
        discountType: "PERCENTAGE",
        percentageValue: 20,
        fixedAmount: null,
        maxDiscountAmount: 80_000,
        maxUses: 1,
        validFrom: defaultFrom,
        validTo: defaultTo,
        active: true,
      }),
    ).rejects.toMatchObject({ code: "MAX_USES_BELOW_USED" });

    // Lowering maxUses equal to live usedCount (2) succeeds even though totalRedemptions is 4
    const updated = await updateCoupon(managerId, orgId, coupon.id, {
      code: `EDITED_${suffix}`,
      discountType: "FIXED_AMOUNT",
      percentageValue: null,
      fixedAmount: 30_000,
      maxDiscountAmount: null,
      maxUses: 2,
      validFrom: defaultFrom,
      validTo: defaultTo,
      active: false,
    });
    expect(updated.code).toBe(`EDITED_${suffix}`);
    expect(updated.discountType).toBe("FIXED_AMOUNT");
    expect(updated.percentageValue).toBeNull();
    expect(updated.fixedAmount).toBe(30_000);
    expect(updated.maxUses).toBe(2);
    expect(updated.active).toBe(false);

    const [audit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "COUPON"),
          eq(auditLogs.entityId, coupon.id),
          eq(auditLogs.action, "COUPON_UPDATED"),
        ),
      );
    expect(audit).toBeDefined();

    // Cross-org update rejected
    await expect(
      updateCoupon(otherManagerId, otherOrgId, coupon.id, {
        code: `HACK_${suffix}`,
        discountType: "PERCENTAGE",
        percentageValue: 5,
        fixedAmount: null,
        maxUses: 5,
        validFrom: defaultFrom,
        validTo: defaultTo,
        active: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("toggles active state and enforces delete guard on referenced coupons", async () => {
    const suffix = uniqueTestSuffix().toUpperCase();

    const freeCoupon = await createCoupon(managerId, orgId, {
      code: `DELFREE_${suffix}`,
      discountType: "FIXED_AMOUNT",
      percentageValue: null,
      fixedAmount: 15_000,
      maxDiscountAmount: null,
      maxUses: 5,
      validFrom: defaultFrom,
      validTo: defaultTo,
      active: true,
    });
    createdCouponIds.push(freeCoupon.id);

    const toggledOff = await toggleCouponActive(managerId, orgId, freeCoupon.id, false);
    expect(toggledOff.active).toBe(false);

    const toggledOn = await toggleCouponActive(managerId, orgId, freeCoupon.id, true);
    expect(toggledOn.active).toBe(true);

    const [toggleAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "COUPON"),
          eq(auditLogs.entityId, freeCoupon.id),
          eq(auditLogs.action, "COUPON_TOGGLED"),
        ),
      );
    expect(toggleAudit).toBeDefined();

    // Cross-org toggle rejected
    await expect(
      toggleCouponActive(otherManagerId, otherOrgId, freeCoupon.id, false),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Cross-org delete rejected
    await expect(
      deleteCoupon(otherManagerId, otherOrgId, freeCoupon.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Unreferenced coupon can be deleted
    const deleted = await deleteCoupon(managerId, orgId, freeCoupon.id);
    expect(deleted.id).toBe(freeCoupon.id);

    const [remaining] = await db
      .select({ id: coupons.id })
      .from(coupons)
      .where(eq(coupons.id, freeCoupon.id));
    expect(remaining).toBeUndefined();

    const [delAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "COUPON"),
          eq(auditLogs.entityId, freeCoupon.id),
          eq(auditLogs.action, "COUPON_DELETED"),
        ),
      );
    expect(delAudit).toBeDefined();

    // Coupon referenced only by an order (no redemption row) cannot be deleted
    const orderOnlyCoupon = await createCoupon(managerId, orgId, {
      code: `DELORD_${suffix}`,
      discountType: "FIXED_AMOUNT",
      percentageValue: null,
      fixedAmount: 10_000,
      maxDiscountAmount: null,
      maxUses: 5,
      validFrom: defaultFrom,
      validTo: defaultTo,
      active: true,
    });
    createdCouponIds.push(orderOnlyCoupon.id);
    await seedOrder({ couponId: orderOnlyCoupon.id });

    await expect(deleteCoupon(managerId, orgId, orderOnlyCoupon.id)).rejects.toMatchObject({
      code: "COUPON_IN_USE",
    });

    // Coupon referenced by a RELEASED redemption (even with order.couponId = null) cannot be deleted
    const redemptionOnlyCoupon = await createCoupon(managerId, orgId, {
      code: `DELRED_${suffix}`,
      discountType: "FIXED_AMOUNT",
      percentageValue: null,
      fixedAmount: 10_000,
      maxDiscountAmount: null,
      maxUses: 5,
      validFrom: defaultFrom,
      validTo: defaultTo,
      active: true,
    });
    createdCouponIds.push(redemptionOnlyCoupon.id);
    const detachedOrderId = await seedOrder({ couponId: null });
    await db.insert(couponRedemptions).values({
      couponId: redemptionOnlyCoupon.id,
      orderId: detachedOrderId,
      status: "RELEASED",
      reservedAt: new Date(now - 2 * hour),
      expiresAt: new Date(now - hour),
      releasedAt: new Date(now - hour),
    });

    await expect(deleteCoupon(managerId, orgId, redemptionOnlyCoupon.id)).rejects.toMatchObject({
      code: "COUPON_IN_USE",
    });

    // Verify canDelete === false for both in listOrganizationCoupons
    const listedAfter = await listOrganizationCoupons(orgId);
    expect(listedAfter.find((c) => c.id === orderOnlyCoupon.id)?.canDelete).toBe(false);
    expect(listedAfter.find((c) => c.id === redemptionOnlyCoupon.id)?.canDelete).toBe(false);
  });
});
