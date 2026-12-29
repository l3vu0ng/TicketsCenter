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
  eventCancellationRequests,
  eventCategories,
  events,
  orderItems,
  orders,
  organizationMembers,
  organizations,
  payments,
  refunds,
  refundTickets,
  refundTransfers,
  seats,
  ticketHoldItems,
  ticketHolds,
  tickets,
  users,
  zones,
} from "@/db/schema";
import { getAdminCancellationData, getOrganizerCancellationData } from "../queries";
import {
  CancellationServiceError,
  executeEventCancellation,
  rejectCancellationRequest,
  submitCancellationRequest,
} from "../service";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("event cancellation & cascade refund integration", () => {
  const db = getTestDb();

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdZoneIds: string[] = [];
  const createdSeatIds: string[] = [];
  const createdCouponIds: string[] = [];
  const createdHoldIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdOrderItemIds: string[] = [];
  const createdPaymentIds: string[] = [];
  const createdTicketIds: string[] = [];
  const createdRefundIds: string[] = [];

  let managerId: string;
  let otherManagerId: string;
  let adminId: string;
  let buyerAId: string;
  let buyerBId: string;
  let buyerCId: string;
  let buyerFreeId: string;
  let orgId: string;
  let otherOrgId: string;
  let categoryId: string;

  let workflowEventId: string;
  let cascadeEventId: string;
  let directCancelEventId: string;
  let startedEventId: string;

  let cascadeSeatedZoneId: string;
  let cascadeStandingZoneId: string;
  let directStandingZoneId: string;
  let couponId: string;

  let seq = 0;
  const now = Date.now();
  const hour = 3_600_000;

  async function seedSeat(
    zoneId: string,
    rowName: string,
    seatNumber: number,
    status: "AVAILABLE" | "HELD" | "SOLD",
  ) {
    const [seat] = await db
      .insert(seats)
      .values({
        zoneId,
        rowName,
        seatNumber,
        label: `${rowName}${seatNumber}`,
        status,
      })
      .returning({ id: seats.id });
    if (!seat) throw new Error("Failed to seed seat");
    createdSeatIds.push(seat.id);
    return seat.id;
  }

  async function seedHoldWithPendingOrderAndCoupon(opts: {
    eventId: string;
    userId: string;
    zoneId: string;
    seatId: string;
    unitPrice: number;
    couponId: string;
  }) {
    seq += 1;
    const sfx = uniqueTestSuffix();

    const [hold] = await db
      .insert(ticketHolds)
      .values({
        userId: opts.userId,
        eventId: opts.eventId,
        status: "ACTIVE",
        createdAt: new Date(now - 2 * 60_000),
        expiresAt: new Date(now + 10 * 60_000),
      })
      .returning({ id: ticketHolds.id });
    if (!hold) throw new Error("Failed to seed active hold");
    createdHoldIds.push(hold.id);

    await db.insert(ticketHoldItems).values({
      holdId: hold.id,
      zoneId: opts.zoneId,
      seatId: opts.seatId,
      quantity: 1,
      unitPrice: opts.unitPrice,
    });

    const discount = Math.floor((opts.unitPrice * 10) / 100);
    const [order] = await db
      .insert(orders)
      .values({
        userId: opts.userId,
        eventId: opts.eventId,
        holdId: hold.id,
        couponId: opts.couponId,
        orderCode: `CANC-P-${sfx}-${seq}`,
        subtotalAmount: opts.unitPrice,
        discountAmount: discount,
        totalAmount: opts.unitPrice - discount,
        status: "PENDING_PAYMENT",
      })
      .returning({ id: orders.id });
    if (!order) throw new Error("Failed to seed pending order");
    createdOrderIds.push(order.id);

    await db.insert(couponRedemptions).values({
      couponId: opts.couponId,
      orderId: order.id,
      status: "RESERVED",
      reservedAt: new Date(now - 60_000),
      expiresAt: new Date(now + 10 * 60_000),
    });

    return { holdId: hold.id, orderId: order.id };
  }

  async function seedPaidOrder(opts: {
    eventId: string;
    userId: string;
    isFree?: boolean;
    seatedItems?: Array<{
      zoneId: string;
      seatId: string;
      unitPrice: number;
      paidAmount: number;
      status: "ACTIVE" | "USED" | "REFUND_PENDING";
    }>;
    standingItem?: {
      zoneId: string;
      quantity: number;
      unitPrice: number;
      paidAmountPerTicket: number;
      status: "ACTIVE" | "USED" | "REFUND_PENDING";
    };
  }) {
    seq += 1;
    const sfx = uniqueTestSuffix();

    const [hold] = await db
      .insert(ticketHolds)
      .values({
        userId: opts.userId,
        eventId: opts.eventId,
        status: "CONSUMED",
        createdAt: new Date(now - 2 * hour),
        expiresAt: new Date(now - hour),
      })
      .returning({ id: ticketHolds.id });
    if (!hold) throw new Error("Failed to seed consumed hold");
    createdHoldIds.push(hold.id);

    const seatedSub = (opts.seatedItems ?? []).reduce((s, i) => s + i.unitPrice, 0);
    const standingSub = opts.standingItem
      ? opts.standingItem.unitPrice * opts.standingItem.quantity
      : 0;
    const subtotal = seatedSub + standingSub;

    const seatedPaid = (opts.seatedItems ?? []).reduce((s, i) => s + i.paidAmount, 0);
    const standingPaid = opts.standingItem
      ? opts.standingItem.paidAmountPerTicket * opts.standingItem.quantity
      : 0;
    const total = opts.isFree ? 0 : seatedPaid + standingPaid;

    const [order] = await db
      .insert(orders)
      .values({
        userId: opts.userId,
        eventId: opts.eventId,
        holdId: hold.id,
        orderCode: `CANC-O-${sfx}-${seq}`,
        subtotalAmount: subtotal,
        discountAmount: subtotal - total,
        totalAmount: total,
        status: "PAID",
        paidAt: new Date(now - hour),
      })
      .returning({ id: orders.id });
    if (!order) throw new Error("Failed to seed paid order");
    createdOrderIds.push(order.id);

    let paymentId: string | null = null;
    if (!opts.isFree && total > 0) {
      const [payment] = await db
        .insert(payments)
        .values({
          orderId: order.id,
          txnRef: `PAY-CANC-${sfx}-${seq}`,
          provider: "MOCK",
          amount: total,
          currency: "VND",
          status: "CAPTURED",
          providerReference: `MOCK-CANC-${sfx}-${seq}`,
          capturedAt: new Date(now - hour),
        })
        .returning({ id: payments.id });
      if (!payment) throw new Error("Failed to seed payment");
      paymentId = payment.id;
      createdPaymentIds.push(payment.id);

      await db
        .update(orders)
        .set({ acceptedPaymentId: payment.id })
        .where(eq(orders.id, order.id));
    }

    const ticketIds: string[] = [];

    for (const si of opts.seatedItems ?? []) {
      const [oi] = await db
        .insert(orderItems)
        .values({
          orderId: order.id,
          zoneId: si.zoneId,
          seatId: si.seatId,
          quantity: 1,
          unitPrice: si.unitPrice,
          zoneNameSnapshot: "VIP Seated",
          seatLabelSnapshot: `S-${seq}`,
        })
        .returning({ id: orderItems.id });
      if (!oi) throw new Error("Failed to seed seated orderItem");
      createdOrderItemIds.push(oi.id);

      const [tk] = await db
        .insert(tickets)
        .values({
          orderItemId: oi.id,
          seatId: si.seatId,
          ticketCode: `TK-CANC-${sfx}-${seq}-${ticketIds.length + 1}`,
          paidAmount: opts.isFree ? 0 : si.paidAmount,
          status: si.status,
          usedAt: si.status === "USED" ? new Date(now - 30 * 60_000) : null,
        })
        .returning({ id: tickets.id });
      if (!tk) throw new Error("Failed to seed seated ticket");
      createdTicketIds.push(tk.id);
      ticketIds.push(tk.id);
    }

    if (opts.standingItem) {
      const [oi] = await db
        .insert(orderItems)
        .values({
          orderId: order.id,
          zoneId: opts.standingItem.zoneId,
          seatId: null,
          quantity: opts.standingItem.quantity,
          unitPrice: opts.standingItem.unitPrice,
          zoneNameSnapshot: "GA Standing",
          seatLabelSnapshot: null,
        })
        .returning({ id: orderItems.id });
      if (!oi) throw new Error("Failed to seed standing orderItem");
      createdOrderItemIds.push(oi.id);

      for (let i = 0; i < opts.standingItem.quantity; i += 1) {
        const [tk] = await db
          .insert(tickets)
          .values({
            orderItemId: oi.id,
            seatId: null,
            ticketCode: `TK-CANS-${sfx}-${seq}-${i + 1}`,
            paidAmount: opts.isFree ? 0 : opts.standingItem.paidAmountPerTicket,
            status: opts.standingItem.status,
          })
          .returning({ id: tickets.id });
        if (!tk) throw new Error("Failed to seed standing ticket");
        createdTicketIds.push(tk.id);
        ticketIds.push(tk.id);
      }

      await db
        .update(zones)
        .set({ soldQuantity: sql`${zones.soldQuantity} + ${opts.standingItem.quantity}` })
        .where(eq(zones.id, opts.standingItem.zoneId));
    }

    return { orderId: order.id, paymentId, ticketIds };
  }

  beforeAll(async () => {
    const sfx = uniqueTestSuffix();

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("canc-mgr"),
          emailVerified: true,
          name: "Cancel Manager",
          username: makeTestUsername("canc_mgr"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("canc-other-mgr"),
          emailVerified: true,
          name: "Other Cancel Manager",
          username: makeTestUsername("canc_omgr"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("canc-admin"),
          emailVerified: true,
          name: "Cancel Admin",
          username: makeTestUsername("canc_adm"),
          platformRole: "ADMIN",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("canc-buyer-a"),
          emailVerified: true,
          name: "Buyer A",
          username: makeTestUsername("canc_ba"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("canc-buyer-b"),
          emailVerified: true,
          name: "Buyer B",
          username: makeTestUsername("canc_bb"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("canc-buyer-c"),
          emailVerified: true,
          name: "Buyer C",
          username: makeTestUsername("canc_bc"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("canc-buyer-free"),
          emailVerified: true,
          name: "Buyer Free",
          username: makeTestUsername("canc_bf"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    managerId = insertedUsers[0]!.id;
    otherManagerId = insertedUsers[1]!.id;
    adminId = insertedUsers[2]!.id;
    buyerAId = insertedUsers[3]!.id;
    buyerBId = insertedUsers[4]!.id;
    buyerCId = insertedUsers[5]!.id;
    buyerFreeId = insertedUsers[6]!.id;
    createdUserIds.push(...insertedUsers.map((u) => u.id));

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `Cancel Cat ${sfx}`, slug: `cancel-cat-${sfx}` })
      .returning({ id: eventCategories.id });
    categoryId = cat!.id;
    createdCategoryIds.push(categoryId);

    const insertedOrgs = await db
      .insert(organizations)
      .values([
        {
          requesterId: managerId,
          name: `Cancel Org ${sfx}`,
          contactEmail: `canc-org-${sfx}@test.local`,
          status: "APPROVED",
        },
        {
          requesterId: otherManagerId,
          name: `Other Cancel Org ${sfx}`,
          contactEmail: `canc-org2-${sfx}@test.local`,
          status: "APPROVED",
        },
      ])
      .returning({ id: organizations.id });

    orgId = insertedOrgs[0]!.id;
    otherOrgId = insertedOrgs[1]!.id;
    createdOrgIds.push(orgId, otherOrgId);

    await db.insert(organizationMembers).values([
      { organizationId: orgId, userId: managerId, role: "MANAGER", active: true },
      { organizationId: otherOrgId, userId: otherManagerId, role: "MANAGER", active: true },
    ]);

    const [cp] = await db
      .insert(coupons)
      .values({
        organizationId: orgId,
        code: `CAN10-${sfx.toUpperCase()}`,
        discountType: "PERCENTAGE",
        percentageValue: "10.00",
        fixedAmount: null,
        maxUses: 10,
        validFrom: new Date(now - hour),
        validTo: new Date(now + 24 * hour),
        active: true,
      })
      .returning({ id: coupons.id });
    couponId = cp!.id;
    createdCouponIds.push(couponId);

    // Seed events in DRAFT first, add zones BEFORE publishing (trg_protect_published_zone_layout)
    const insertedEvents = await db
      .insert(events)
      .values([
        {
          organizationId: orgId,
          categoryId,
          title: `Workflow Cancel Event ${sfx}`,
          description: "Sự kiện kiểm thử gửi/từ chối/gửi lại yêu cầu hủy.",
          venueName: "Nhà hát Thành phố",
          venueAddress: "07 Công trường Lam Sơn, TP.HCM",
          saleStart: new Date(now - 2 * hour),
          saleEnd: new Date(now + 12 * hour),
          startTime: new Date(now + 24 * hour),
          endTime: new Date(now + 27 * hour),
          status: "DRAFT",
        },
        {
          organizationId: orgId,
          categoryId,
          title: `Cascade Cancel Event ${sfx}`,
          description: "Sự kiện kiểm thử hủy tự động hoàn vé hàng loạt.",
          venueName: "Nhà thi đấu Phú Thọ",
          venueAddress: "01 Lữ Gia, TP.HCM",
          saleStart: new Date(now - 2 * hour),
          saleEnd: new Date(now + 12 * hour),
          startTime: new Date(now + 24 * hour),
          endTime: new Date(now + 27 * hour),
          status: "DRAFT",
        },
        {
          organizationId: orgId,
          categoryId,
          title: `Direct Cancel Event ${sfx}`,
          description: "Sự kiện kiểm thử quản trị viên hủy trực tiếp.",
          venueName: "Cung Văn hóa",
          venueAddress: "91 Trần Hưng Đạo, Hà Nội",
          saleStart: new Date(now - 2 * hour),
          saleEnd: new Date(now + 12 * hour),
          startTime: new Date(now + 24 * hour),
          endTime: new Date(now + 27 * hour),
          status: "DRAFT",
        },
        {
          organizationId: orgId,
          categoryId,
          title: `Started Event ${sfx}`,
          description: "Sự kiện đã bắt đầu không được phép hủy.",
          venueName: "Sân khấu Lan Anh",
          venueAddress: "291 Cách Mạng Tháng 8, TP.HCM",
          saleStart: new Date(now - 5 * hour),
          saleEnd: new Date(now - 2 * hour),
          startTime: new Date(now - hour),
          endTime: new Date(now + 2 * hour),
          status: "DRAFT",
        },
      ])
      .returning({ id: events.id });

    workflowEventId = insertedEvents[0]!.id;
    cascadeEventId = insertedEvents[1]!.id;
    directCancelEventId = insertedEvents[2]!.id;
    startedEventId = insertedEvents[3]!.id;
    createdEventIds.push(...insertedEvents.map((e) => e.id));

    const insertedZones = await db
      .insert(zones)
      .values([
        { eventId: workflowEventId, name: "GA Workflow", type: "STANDING", price: 150_000, capacity: 50 },
        { eventId: cascadeEventId, name: "VIP Seated", type: "SEATED", price: 500_000, capacity: null },
        { eventId: cascadeEventId, name: "GA Free", type: "STANDING", price: 0, capacity: 30 },
        { eventId: directCancelEventId, name: "GA Direct", type: "STANDING", price: 250_000, capacity: 30 },
        { eventId: startedEventId, name: "GA Started", type: "STANDING", price: 100_000, capacity: 20 },
      ])
      .returning({ id: zones.id });

    cascadeSeatedZoneId = insertedZones[1]!.id;
    cascadeStandingZoneId = insertedZones[2]!.id;
    directStandingZoneId = insertedZones[3]!.id;
    createdZoneIds.push(...insertedZones.map((z) => z.id));

    await db
      .update(events)
      .set({ status: "PUBLISHED" })
      .where(inArray(events.id, createdEventIds));
  });

  afterAll(async () => {
    const cleanup = async (txOrDb: typeof db) => {
      if (createdOrderIds.length > 0) {
        const orderRefunds = await txOrDb
          .select({ id: refunds.id })
          .from(refunds)
          .where(inArray(refunds.orderId, createdOrderIds));
        const allRefundIds = [...new Set([...createdRefundIds, ...orderRefunds.map((r) => r.id)])];
        if (allRefundIds.length > 0) {
          await txOrDb.delete(refundTransfers).where(inArray(refundTransfers.refundId, allRefundIds));
          await txOrDb.delete(refundTickets).where(inArray(refundTickets.refundId, allRefundIds));
          await txOrDb.delete(refunds).where(inArray(refunds.id, allRefundIds));
        }
        await txOrDb.delete(couponRedemptions).where(inArray(couponRedemptions.orderId, createdOrderIds));
      }
      if (createdTicketIds.length > 0) {
        await txOrDb.delete(tickets).where(inArray(tickets.id, createdTicketIds));
      }
      if (createdOrderItemIds.length > 0) {
        await txOrDb.delete(orderItems).where(inArray(orderItems.id, createdOrderItemIds));
      }
      if (createdOrderIds.length > 0) {
        await txOrDb
          .update(orders)
          .set({ acceptedPaymentId: null })
          .where(inArray(orders.id, createdOrderIds));
      }
      if (createdPaymentIds.length > 0) {
        await txOrDb.delete(payments).where(inArray(payments.id, createdPaymentIds));
      }
      if (createdOrderIds.length > 0) {
        await txOrDb.delete(orders).where(inArray(orders.id, createdOrderIds));
      }
      if (createdHoldIds.length > 0) {
        await txOrDb.delete(ticketHoldItems).where(inArray(ticketHoldItems.holdId, createdHoldIds));
        await txOrDb.delete(ticketHolds).where(inArray(ticketHolds.id, createdHoldIds));
      }
      if (createdCouponIds.length > 0) {
        await txOrDb.delete(coupons).where(inArray(coupons.id, createdCouponIds));
      }
      if (createdEventIds.length > 0) {
        await txOrDb
          .delete(eventCancellationRequests)
          .where(inArray(eventCancellationRequests.eventId, createdEventIds));
      }
      if (createdSeatIds.length > 0) {
        await txOrDb.delete(seats).where(inArray(seats.id, createdSeatIds));
      }
      if (createdZoneIds.length > 0) {
        await txOrDb.delete(zones).where(inArray(zones.id, createdZoneIds));
      }
      if (createdEventIds.length > 0) {
        await txOrDb.delete(events).where(inArray(events.id, createdEventIds));
      }
      if (createdUserIds.length > 0) {
        await txOrDb.delete(auditLogs).where(inArray(auditLogs.actorId, createdUserIds));
      }
      if (createdOrgIds.length > 0) {
        await txOrDb
          .delete(organizationMembers)
          .where(inArray(organizationMembers.organizationId, createdOrgIds));
        await txOrDb.delete(organizations).where(inArray(organizations.id, createdOrgIds));
      }
      if (createdCategoryIds.length > 0) {
        await txOrDb.delete(eventCategories).where(inArray(eventCategories.id, createdCategoryIds));
      }
      if (createdUserIds.length > 0) {
        await txOrDb.delete(users).where(inArray(users.id, createdUserIds));
      }
    };

    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        await cleanup(tx as unknown as typeof db);
      })
      .catch(async () => {
        await cleanup(db).catch(() => undefined);
      });
  });

  it("handles submit -> duplicate PENDING rejected -> admin reject -> organizer resubmit", async () => {
    // Rejects wrong org
    await expect(
      submitCancellationRequest(otherManagerId, otherOrgId, {
        eventId: workflowEventId,
        reason: "Yêu cầu từ tổ chức không sở hữu sự kiện này",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // First submission succeeds
    const first = await submitCancellationRequest(managerId, orgId, {
      eventId: workflowEventId,
      reason: "Nghệ sĩ chính gặp vấn đề sức khỏe cần hoãn chương trình",
    });
    expect(first.status).toBe("PENDING");
    expect(first.resubmitted).toBe(false);

    // Duplicate PENDING submission rejected
    await expect(
      submitCancellationRequest(managerId, orgId, {
        eventId: workflowEventId,
        reason: "Gửi trùng yêu cầu hủy đang chờ quản trị viên duyệt",
      }),
    ).rejects.toMatchObject({ code: "REQUEST_ALREADY_PENDING" });

    // Admin rejects
    const rejected = await rejectCancellationRequest(
      adminId,
      workflowEventId,
      "Cần bổ sung xác nhận từ đơn vị cho thuê địa điểm trước khi hủy",
    );
    expect(rejected.status).toBe("REJECTED");

    const [afterReject] = await db
      .select()
      .from(eventCancellationRequests)
      .where(eq(eventCancellationRequests.eventId, workflowEventId));
    expect(afterReject?.status).toBe("REJECTED");
    expect(afterReject?.reviewerId).toBe(adminId);
    expect(afterReject?.rejectionReason).toContain("địa điểm");
    expect(afterReject?.decidedAt).not.toBeNull();

    // Organizer re-submits after rejection
    const resubmitted = await submitCancellationRequest(managerId, orgId, {
      eventId: workflowEventId,
      reason: "Đã bổ sung công văn xác nhận từ ban quản lý địa điểm tổ chức",
    });
    expect(resubmitted.status).toBe("PENDING");
    expect(resubmitted.resubmitted).toBe(true);

    const [afterResubmit] = await db
      .select()
      .from(eventCancellationRequests)
      .where(eq(eventCancellationRequests.eventId, workflowEventId));
    expect(afterResubmit?.status).toBe("PENDING");
    expect(afterResubmit?.reviewerId).toBeNull();
    expect(afterResubmit?.rejectionReason).toBeNull();
    expect(afterResubmit?.decidedAt).toBeNull();
    expect(afterResubmit?.reason).toContain("công văn");

    // Organizer & Admin queries reflect the pending request
    const orgData = await getOrganizerCancellationData(orgId);
    expect(orgData.eligibleEvents.some((e) => e.id === workflowEventId)).toBe(true);
    expect(orgData.requests.some((r) => r.eventId === workflowEventId && r.status === "PENDING")).toBe(
      true,
    );

    const adminData = await getAdminCancellationData("PENDING");
    expect(adminData.requests.some((r) => r.eventId === workflowEventId)).toBe(true);
  });

  it("cascades holds, pending orders, coupons, pre-existing REQUESTED refunds, remaining ACTIVE tickets, free 0 VND orders, and flags USED tickets", async () => {
    // Organizer submits cancellation request for cascadeEventId
    await submitCancellationRequest(managerId, orgId, {
      eventId: cascadeEventId,
      reason: "Bão lớn tại khu vực tổ chức buộc phải hủy toàn bộ đêm diễn",
    });

    // (a) Active hold with PENDING_PAYMENT order + reserved coupon
    const heldSeatId = await seedSeat(cascadeSeatedZoneId, "A", 1, "HELD");
    const pendingCtx = await seedHoldWithPendingOrderAndCoupon({
      eventId: cascadeEventId,
      userId: buyerAId,
      zoneId: cascadeSeatedZoneId,
      seatId: heldSeatId,
      unitPrice: 500_000,
      couponId,
    });

    // (b) PAID order with 1 pre-existing REQUESTED refund + 1 remaining ACTIVE ticket
    const seatB1 = await seedSeat(cascadeSeatedZoneId, "B", 1, "SOLD");
    const seatB2 = await seedSeat(cascadeSeatedZoneId, "B", 2, "SOLD");
    const orderB = await seedPaidOrder({
      eventId: cascadeEventId,
      userId: buyerBId,
      seatedItems: [
        {
          zoneId: cascadeSeatedZoneId,
          seatId: seatB1,
          unitPrice: 500_000,
          paidAmount: 450_000,
          status: "REFUND_PENDING",
        },
        {
          zoneId: cascadeSeatedZoneId,
          seatId: seatB2,
          unitPrice: 500_000,
          paidAmount: 450_000,
          status: "ACTIVE",
        },
      ],
    });
    const ticketB1Id = orderB.ticketIds[0]!;
    const ticketB2Id = orderB.ticketIds[1]!;

    const [preExistingRefund] = await db
      .insert(refunds)
      .values({
        orderId: orderB.orderId,
        paymentId: orderB.paymentId,
        requesterId: buyerBId,
        purpose: "CUSTOMER_REFUND",
        reasonType: "CUSTOMER_REQUEST",
        reason: "Khách xin hoàn vé sớm trước khi sự kiện hủy",
        adminNote: "Ghi chú ban đầu cần giữ lại",
        amount: 450_000,
        status: "REQUESTED",
      })
      .returning({ id: refunds.id });
    if (!preExistingRefund) throw new Error("Failed to seed pre-existing refund");
    createdRefundIds.push(preExistingRefund.id);

    await db.insert(refundTickets).values({
      refundId: preExistingRefund.id,
      ticketId: ticketB1Id,
      isOpen: true,
    });

    // (c) PAID order with 1 USED ticket (should NOT be auto-refunded)
    const seatC1 = await seedSeat(cascadeSeatedZoneId, "C", 1, "SOLD");
    const orderC = await seedPaidOrder({
      eventId: cascadeEventId,
      userId: buyerCId,
      seatedItems: [
        {
          zoneId: cascadeSeatedZoneId,
          seatId: seatC1,
          unitPrice: 500_000,
          paidAmount: 500_000,
          status: "USED",
        },
      ],
    });
    const usedTicketId = orderC.ticketIds[0]!;

    // (d) PAID 0 VND free order (acceptedPaymentId === null)
    const freeOrder = await seedPaidOrder({
      eventId: cascadeEventId,
      userId: buyerFreeId,
      isFree: true,
      standingItem: {
        zoneId: cascadeStandingZoneId,
        quantity: 2,
        unitPrice: 0,
        paidAmountPerTicket: 0,
        status: "ACTIVE",
      },
    });

    // Approve cancellation request atomically
    const summary = await executeEventCancellation(adminId, cascadeEventId, {
      fromPendingRequest: true,
    });

    expect(summary).toEqual({
      eventId: cascadeEventId,
      releasedHolds: 1,
      cancelledPendingOrders: 1,
      autoApprovedRefunds: 1,
      createdCancellationRefunds: 2,
      retryableRefunds: 0,
      usedTicketExceptions: 1,
    });

    // Event is CANCELLED and request is APPROVED
    const [evAfter] = await db.select().from(events).where(eq(events.id, cascadeEventId));
    expect(evAfter?.status).toBe("CANCELLED");
    expect(evAfter?.version).toBe(2);

    const [reqAfter] = await db
      .select()
      .from(eventCancellationRequests)
      .where(eq(eventCancellationRequests.eventId, cascadeEventId));
    expect(reqAfter?.status).toBe("APPROVED");
    expect(reqAfter?.reviewerId).toBe(adminId);
    expect(reqAfter?.decidedAt).not.toBeNull();

    // (a) Hold RELEASED, held seat AVAILABLE, pending order CANCELLED, coupon RELEASED
    const [holdAfter] = await db
      .select()
      .from(ticketHolds)
      .where(eq(ticketHolds.id, pendingCtx.holdId));
    expect(holdAfter?.status).toBe("RELEASED");

    const [heldSeatAfter] = await db.select().from(seats).where(eq(seats.id, heldSeatId));
    expect(heldSeatAfter?.status).toBe("AVAILABLE");

    const [pendingOrderAfter] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, pendingCtx.orderId));
    expect(pendingOrderAfter?.status).toBe("CANCELLED");

    const [redemptionAfter] = await db
      .select()
      .from(couponRedemptions)
      .where(eq(couponRedemptions.orderId, pendingCtx.orderId));
    expect(redemptionAfter?.status).toBe("RELEASED");
    expect(redemptionAfter?.releasedAt).not.toBeNull();

    // (b) Pre-existing refund COMPLETED (preserving adminNote) + remaining ACTIVE ticket auto-refunded
    const [preRefundAfter] = await db
      .select()
      .from(refunds)
      .where(eq(refunds.id, preExistingRefund.id));
    expect(preRefundAfter?.status).toBe("COMPLETED");
    expect(preRefundAfter?.adminNote).toBe("Ghi chú ban đầu cần giữ lại");

    const orderBRefunds = await db
      .select()
      .from(refunds)
      .where(eq(refunds.orderId, orderB.orderId));
    expect(orderBRefunds).toHaveLength(2);
    const createdBRefund = orderBRefunds.find((r) => r.id !== preExistingRefund.id);
    expect(createdBRefund?.reasonType).toBe("EVENT_CANCELLATION");
    expect(createdBRefund?.status).toBe("COMPLETED");
    expect(Number(createdBRefund?.amount)).toBe(450_000);

    const [tkB1After] = await db.select().from(tickets).where(eq(tickets.id, ticketB1Id));
    const [tkB2After] = await db.select().from(tickets).where(eq(tickets.id, ticketB2Id));
    expect(tkB1After?.status).toBe("REFUNDED");
    expect(tkB2After?.status).toBe("REFUNDED");

    const openRtForOrderB = await db
      .select()
      .from(refundTickets)
      .where(and(inArray(refundTickets.ticketId, [ticketB1Id, ticketB2Id]), eq(refundTickets.isOpen, true)));
    expect(openRtForOrderB).toHaveLength(0);

    const [seatB1After] = await db.select().from(seats).where(eq(seats.id, seatB1));
    const [seatB2After] = await db.select().from(seats).where(eq(seats.id, seatB2));
    expect(seatB1After?.status).toBe("AVAILABLE");
    expect(seatB2After?.status).toBe("AVAILABLE");

    // (d) Free 0 VND order refund COMPLETED with paymentId = null and standing soldQuantity decremented to 0
    const [freeRefund] = await db
      .select()
      .from(refunds)
      .where(eq(refunds.orderId, freeOrder.orderId));
    expect(freeRefund?.reasonType).toBe("EVENT_CANCELLATION");
    expect(freeRefund?.status).toBe("COMPLETED");
    expect(freeRefund?.paymentId).toBeNull();
    expect(Number(freeRefund?.amount)).toBe(0);

    const [standingZoneAfter] = await db
      .select()
      .from(zones)
      .where(eq(zones.id, cascadeStandingZoneId));
    expect(standingZoneAfter?.soldQuantity).toBe(0);

    // (c) USED ticket stays USED and gets EVENT_CANCELLATION_USED_TICKET_EXCEPTION audit log
    const [usedTicketAfter] = await db.select().from(tickets).where(eq(tickets.id, usedTicketId));
    expect(usedTicketAfter?.status).toBe("USED");

    const [seatC1After] = await db.select().from(seats).where(eq(seats.id, seatC1));
    expect(seatC1After?.status).toBe("SOLD");

    const [exceptionAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "EVENT_CANCELLATION_USED_TICKET_EXCEPTION"),
          eq(auditLogs.entityId, usedTicketId),
        ),
      );
    expect(exceptionAudit).toBeDefined();

    const [cancelAudit] = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, "EVENT_CANCELLED"), eq(auditLogs.entityId, cascadeEventId)));
    expect(cancelAudit).toBeDefined();
  });

  it("allows direct admin cancellation without a prior request and rejects started/already-cancelled events", async () => {
    // Rejects started event
    await expect(
      executeEventCancellation(adminId, startedEventId, {
        reason: "Cố gắng hủy sự kiện đã bắt đầu diễn ra",
      }),
    ).rejects.toThrow(CancellationServiceError);

    await expect(
      executeEventCancellation(adminId, startedEventId, {
        reason: "Cố gắng hủy sự kiện đã bắt đầu diễn ra",
      }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_CANCELLABLE" });

    // Rejects fromPendingRequest when no request exists
    await expect(
      executeEventCancellation(adminId, directCancelEventId, {
        fromPendingRequest: true,
      }),
    ).rejects.toMatchObject({ code: "REQUEST_NOT_PENDING" });

    // Direct cancel with a standing PAID order works without a prior request
    const paidDirect = await seedPaidOrder({
      eventId: directCancelEventId,
      userId: buyerAId,
      standingItem: {
        zoneId: directStandingZoneId,
        quantity: 1,
        unitPrice: 250_000,
        paidAmountPerTicket: 250_000,
        status: "ACTIVE",
      },
    });

    const summary = await executeEventCancellation(adminId, directCancelEventId, {
      reason: "Quản trị viên hủy trực tiếp do vi phạm điều khoản địa điểm",
      adminNote: "Đã thông báo ban tổ chức qua email",
    });

    expect(summary.createdCancellationRefunds).toBe(1);
    expect(summary.releasedHolds).toBe(0);
    expect(summary.usedTicketExceptions).toBe(0);

    const [evAfter] = await db.select().from(events).where(eq(events.id, directCancelEventId));
    expect(evAfter?.status).toBe("CANCELLED");

    const [directTkAfter] = await db
      .select()
      .from(tickets)
      .where(eq(tickets.id, paidDirect.ticketIds[0]!));
    expect(directTkAfter?.status).toBe("REFUNDED");

    const [directZoneAfter] = await db
      .select()
      .from(zones)
      .where(eq(zones.id, directStandingZoneId));
    expect(directZoneAfter?.soldQuantity).toBe(0);

    // Second cancel attempt rejected
    await expect(
      executeEventCancellation(adminId, directCancelEventId, {
        reason: "Cố gắng hủy lại sự kiện đã bị hủy rồi",
      }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_CANCELLABLE" });
  });
});
