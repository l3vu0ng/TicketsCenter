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
  couponRedemptions,
  coupons,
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
import {
  cancelActiveHold,
  createTicketHold,
  releaseExpiredHoldsForScopeStandalone,
} from "@/features/purchase/hold-service";
import {
  applyOrRemoveCoupon,
  ensureOrderForActiveHold,
  OrderServiceError,
} from "@/features/purchase/order-service";
import { applyCapturedPayment, initiatePayment } from "../service";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("checkout, coupon & payment lifecycle integration", () => {
  const db = getTestDb();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdCouponIds: string[] = [];

  let buyer1Id: string;
  let buyer2Id: string;
  let buyer3Id: string;
  let orgId: string;
  let categoryId: string;

  let paidEventId: string;
  let seatedZoneId: string;
  let standingZoneId: string;
  let freeZoneId: string;
  let seatA1Id: string;
  let seatA2Id: string;
  let seatA3Id: string;

  let pct20CouponCode: string;
  let fixedBigCouponCode: string;

  beforeAll(async () => {
    const suffix = uniqueTestSuffix();

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("pay-b1"),
          emailVerified: true,
          name: "Payment Buyer 1",
          username: makeTestUsername("pay_b1"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("pay-b2"),
          emailVerified: true,
          name: "Payment Buyer 2",
          username: makeTestUsername("pay_b2"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("pay-b3"),
          emailVerified: true,
          name: "Payment Buyer 3",
          username: makeTestUsername("pay_b3"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    if (insertedUsers.length !== 3) throw new Error("Failed to seed test users");
    buyer1Id = insertedUsers[0]!.id;
    buyer2Id = insertedUsers[1]!.id;
    buyer3Id = insertedUsers[2]!.id;
    createdUserIds.push(buyer1Id, buyer2Id, buyer3Id);

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `Pay Cat ${suffix}`, slug: `pay-cat-${suffix}` })
      .returning({ id: eventCategories.id });
    if (!cat) throw new Error("Failed to seed category");
    categoryId = cat.id;
    createdCategoryIds.push(categoryId);

    const [org] = await db
      .insert(organizations)
      .values({
        requesterId: buyer1Id,
        name: `Pay Test Org ${suffix}`,
        contactEmail: `pay-org-${suffix}@test.local`,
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

    const [ev] = await db
      .insert(events)
      .values({
        organizationId: orgId,
        categoryId,
        title: `Live Payment Event ${suffix}`,
        description: "Sự kiện kiểm thử thanh toán và mã giảm giá.",
        venueName: "Nhà thi đấu Phú Thọ",
        venueAddress: "01 Lữ Gia, TP.HCM",
        saleStart: new Date(now - hour),
        saleEnd: new Date(now + 12 * hour),
        startTime: new Date(now + 24 * hour),
        endTime: new Date(now + 27 * hour),
        status: "DRAFT",
      })
      .returning({ id: events.id });
    if (!ev) throw new Error("Failed to seed event");
    paidEventId = ev.id;
    createdEventIds.push(paidEventId);

    const insertedZones = await db
      .insert(zones)
      .values([
        {
          eventId: paidEventId,
          name: "VIP Seated",
          type: "SEATED",
          price: 333_333,
          capacity: null,
        },
        {
          eventId: paidEventId,
          name: "GA Standing",
          type: "STANDING",
          price: 200_000,
          capacity: 20,
        },
        {
          eventId: paidEventId,
          name: "Community Free",
          type: "STANDING",
          price: 0,
          capacity: 50,
        },
      ])
      .returning({ id: zones.id, name: zones.name });

    seatedZoneId = insertedZones.find((z) => z.name === "VIP Seated")!.id;
    standingZoneId = insertedZones.find((z) => z.name === "GA Standing")!.id;
    freeZoneId = insertedZones.find((z) => z.name === "Community Free")!.id;

    const insertedSeats = await db
      .insert(seats)
      .values([
        { zoneId: seatedZoneId, rowName: "A", seatNumber: 1, label: "A1", status: "AVAILABLE" },
        { zoneId: seatedZoneId, rowName: "A", seatNumber: 2, label: "A2", status: "AVAILABLE" },
        { zoneId: seatedZoneId, rowName: "A", seatNumber: 3, label: "A3", status: "AVAILABLE" },
      ])
      .returning({ id: seats.id, label: seats.label });

    seatA1Id = insertedSeats.find((s) => s.label === "A1")!.id;
    seatA2Id = insertedSeats.find((s) => s.label === "A2")!.id;
    seatA3Id = insertedSeats.find((s) => s.label === "A3")!.id;

    await db.update(events).set({ status: "PUBLISHED" }).where(eq(events.id, paidEventId));

    pct20CouponCode = `SAVE20_${suffix.toUpperCase()}`;
    fixedBigCouponCode = `BIGFIXED_${suffix.toUpperCase()}`;

    const insertedCoupons = await db
      .insert(coupons)
      .values([
        {
          organizationId: orgId,
          code: pct20CouponCode,
          discountType: "PERCENTAGE",
          percentageValue: "20.00",
          fixedAmount: null,
          maxDiscountAmount: null,
          maxUses: 5,
          validFrom: new Date(now - hour),
          validTo: new Date(now + 24 * hour),
          active: true,
        },
        {
          organizationId: orgId,
          code: fixedBigCouponCode,
          discountType: "FIXED_AMOUNT",
          percentageValue: null,
          fixedAmount: 500_000, // Exceeds 30% of 1_000_000 -> capped at 30%
          maxDiscountAmount: null,
          maxUses: 5,
          validFrom: new Date(now - hour),
          validTo: new Date(now + 24 * hour),
          active: true,
        },
      ])
      .returning({ id: coupons.id });

    createdCouponIds.push(...insertedCoupons.map((c) => c.id));
  });

  afterAll(async () => {
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);

        if (createdEventIds.length > 0) {
          const eventOrders = await tx
            .select({ id: orders.id })
            .from(orders)
            .where(inArray(orders.eventId, createdEventIds));
          const orderIds = eventOrders.map((o) => o.id);

          const eventHolds = await tx
            .select({ id: ticketHolds.id })
            .from(ticketHolds)
            .where(inArray(ticketHolds.eventId, createdEventIds));
          const holdIds = eventHolds.map((h) => h.id);

          const orderRefunds =
            orderIds.length > 0
              ? await tx
                  .select({ id: refunds.id })
                  .from(refunds)
                  .where(inArray(refunds.orderId, orderIds))
              : [];
          const refundIds = orderRefunds.map((r) => r.id);

          const orderPayments =
            orderIds.length > 0
              ? await tx
                  .select({ id: payments.id })
                  .from(payments)
                  .where(inArray(payments.orderId, orderIds))
              : [];
          const paymentIds = orderPayments.map((p) => p.id);

          if (refundIds.length > 0) {
            await tx.delete(refundTransfers).where(inArray(refundTransfers.refundId, refundIds));
            await tx.delete(refundTickets).where(inArray(refundTickets.refundId, refundIds));
            await tx.delete(refunds).where(inArray(refunds.id, refundIds));
          }

          if (orderIds.length > 0) {
            const items = await tx
              .select({ id: orderItems.id })
              .from(orderItems)
              .where(inArray(orderItems.orderId, orderIds));
            const itemIds = items.map((i) => i.id);
            if (itemIds.length > 0) {
              await tx.delete(tickets).where(inArray(tickets.orderItemId, itemIds));
            }
            await tx.delete(orderItems).where(inArray(orderItems.orderId, orderIds));
            await tx.delete(couponRedemptions).where(inArray(couponRedemptions.orderId, orderIds));
            await tx.delete(payments).where(inArray(payments.orderId, orderIds));
            await tx.delete(orders).where(inArray(orders.id, orderIds));
          }

          if (holdIds.length > 0) {
            await tx.delete(ticketHoldItems).where(inArray(ticketHoldItems.holdId, holdIds));
            await tx.delete(ticketHolds).where(inArray(ticketHolds.id, holdIds));
          }

          const entityIds = [...orderIds, ...holdIds, ...refundIds, ...paymentIds];
          const auditConds = [];
          if (createdUserIds.length > 0) {
            auditConds.push(inArray(auditLogs.actorId, createdUserIds));
          }
          if (entityIds.length > 0) {
            auditConds.push(inArray(auditLogs.entityId, entityIds));
          }
          if (auditConds.length > 0) {
            await tx.delete(auditLogs).where(or(...auditConds));
          }

          const eventZones = await tx
            .select({ id: zones.id })
            .from(zones)
            .where(inArray(zones.eventId, createdEventIds));
          const zoneIds = eventZones.map((z) => z.id);
          if (zoneIds.length > 0) {
            await tx.delete(seats).where(inArray(seats.zoneId, zoneIds));
            await tx.delete(zones).where(inArray(zones.id, zoneIds));
          }

          await tx.delete(events).where(inArray(events.id, createdEventIds));
        }

        if (createdCouponIds.length > 0) {
          await tx.delete(coupons).where(inArray(coupons.id, createdCouponIds));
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

  it("ensures idempotent 1-to-1 order creation, coupon 30% cap, apply/remove, and payment lock", async () => {
    const hold = await createTicketHold(buyer1Id, {
      eventId: paidEventId,
      seatIds: [seatA1Id, seatA2Id],
      standingItems: [{ zoneId: standingZoneId, quantity: 1 }],
    });
    // subtotal = 333_333 * 2 + 200_000 = 866_666
    expect(hold.subtotalAmount).toBe(866_666);

    const firstOrder = await ensureOrderForActiveHold(buyer1Id);
    const secondOrder = await ensureOrderForActiveHold(buyer1Id);

    expect(firstOrder).not.toBeNull();
    expect(secondOrder).not.toBeNull();
    expect(firstOrder!.orderId).toBe(secondOrder!.orderId);
    expect(firstOrder!.orderCode).toMatch(/^ORD-[0-9A-F]{12}$/);
    expect(firstOrder!.subtotalAmount).toBe(866_666);
    expect(firstOrder!.suggestedCoupons.length).toBeGreaterThanOrEqual(2);
    // Highest savings first: BIGFIXED capped at 30% (259_999) > SAVE20 (173_333)
    expect(firstOrder!.suggestedCoupons[0]!.code).toBe(fixedBigCouponCode);
    expect(firstOrder!.suggestedCoupons[0]!.discountAmount).toBe(
      Math.floor((866_666 * 30) / 100),
    );

    // Apply fixed coupon exceeding 30% -> strictly capped at floor(subtotal * 0.3)
    const afterBigCoupon = await applyOrRemoveCoupon(
      buyer1Id,
      firstOrder!.orderId,
      fixedBigCouponCode.toLowerCase(),
    );
    const expectedCap30 = Math.floor((866_666 * 30) / 100);
    expect(afterBigCoupon.discountAmount).toBe(expectedCap30);
    expect(afterBigCoupon.totalAmount).toBe(866_666 - expectedCap30);
    expect(afterBigCoupon.appliedCoupon?.code).toBe(fixedBigCouponCode);

    // Switch to 20% coupon
    const afterPct20 = await applyOrRemoveCoupon(
      buyer1Id,
      firstOrder!.orderId,
      pct20CouponCode,
    );
    const expected20 = Math.floor((866_666 * 20) / 100);
    expect(afterPct20.discountAmount).toBe(expected20);
    expect(afterPct20.totalAmount).toBe(866_666 - expected20);

    // Remove coupon
    const afterRemove = await applyOrRemoveCoupon(buyer1Id, firstOrder!.orderId, null);
    expect(afterRemove.discountAmount).toBe(0);
    expect(afterRemove.totalAmount).toBe(866_666);
    expect(afterRemove.appliedCoupon).toBeNull();

    // Re-apply 20% coupon before initiating payment
    await applyOrRemoveCoupon(buyer1Id, firstOrder!.orderId, pct20CouponCode);

    const payInit = await initiatePayment(buyer1Id, firstOrder!.orderId);
    expect(payInit.mode).toBe("REDIRECT");
    if (payInit.mode !== "REDIRECT") throw new Error("Expected REDIRECT");

    // Re-initiating payment reuses the same pending payment link (idempotent)
    const payInitAgain = await initiatePayment(buyer1Id, firstOrder!.orderId);
    expect(payInitAgain.mode).toBe("REDIRECT");
    if (payInitAgain.mode === "REDIRECT") {
      expect(payInitAgain.txnRef).toBe(payInit.txnRef);
      expect(payInitAgain.checkoutUrl).toBe(payInit.checkoutUrl);
    }

    // Coupon modification is locked while a PENDING payment exists
    await expect(
      applyOrRemoveCoupon(buyer1Id, firstOrder!.orderId, null),
    ).rejects.toMatchObject({ code: "ORDER_LOCKED_BY_PAYMENT" });

    // Capture payment
    const captureResult = await applyCapturedPayment({
      txnRef: payInit.txnRef,
      amount: 866_666 - expected20,
      providerReference: `REF-${payInit.txnRef}`,
    });
    expect(captureResult.outcome).toBe("PAID");
    expect(captureResult.orderId).toBe(firstOrder!.orderId);

    // Replay capture -> idempotent ALREADY_PAID
    const replayResult = await applyCapturedPayment({
      txnRef: payInit.txnRef,
      amount: 866_666 - expected20,
      providerReference: `REF-${payInit.txnRef}`,
    });
    expect(replayResult.outcome).toBe("ALREADY_PAID");

    // Verify SUM(tickets.paidAmount) === order.totalAmount
    const items = await db
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(eq(orderItems.orderId, firstOrder!.orderId));
    const issuedTickets = await db
      .select({
        id: tickets.id,
        ticketCode: tickets.ticketCode,
        paidAmount: tickets.paidAmount,
        status: tickets.status,
      })
      .from(tickets)
      .where(
        inArray(
          tickets.orderItemId,
          items.map((i) => i.id),
        ),
      );
    expect(issuedTickets).toHaveLength(3);
    const totalTicketPaid = issuedTickets.reduce((sum, t) => sum + t.paidAmount, 0);
    expect(totalTicketPaid).toBe(866_666 - expected20);
    for (const t of issuedTickets) {
      expect(t.ticketCode).toMatch(/^TC-[0-9A-F]{12}$/);
      expect(t.status).toBe("ACTIVE");
    }

    // Verify inventory HELD -> SOLD and coupon CONSUMED
    const soldSeats = await db
      .select({ status: seats.status })
      .from(seats)
      .where(inArray(seats.id, [seatA1Id, seatA2Id]));
    expect(soldSeats.every((s) => s.status === "SOLD")).toBe(true);

    const [zoneAfter] = await db
      .select({ heldQuantity: zones.heldQuantity, soldQuantity: zones.soldQuantity })
      .from(zones)
      .where(eq(zones.id, standingZoneId));
    expect(zoneAfter?.heldQuantity).toBe(0);
    expect(zoneAfter?.soldQuantity).toBe(1);

    const [redemptionAfter] = await db
      .select({ status: couponRedemptions.status })
      .from(couponRedemptions)
      .where(eq(couponRedemptions.orderId, firstOrder!.orderId));
    expect(redemptionAfter?.status).toBe("CONSUMED");
  });

  it("completes a free order (totalAmount === 0) instantly and issues 0-VND tickets", async () => {
    const hold = await createTicketHold(buyer2Id, {
      eventId: paidEventId,
      standingItems: [{ zoneId: freeZoneId, quantity: 2 }],
    });
    expect(hold.subtotalAmount).toBe(0);

    const orderView = await ensureOrderForActiveHold(buyer2Id);
    expect(orderView).not.toBeNull();
    expect(orderView!.totalAmount).toBe(0);

    // Coupons cannot be applied to a 0 VND order
    await expect(
      applyOrRemoveCoupon(buyer2Id, orderView!.orderId, pct20CouponCode),
    ).rejects.toBeInstanceOf(OrderServiceError);

    const result = await initiatePayment(buyer2Id, orderView!.orderId);
    expect(result).toEqual({ mode: "FREE_COMPLETED", orderId: orderView!.orderId });

    const [orderRow] = await db
      .select({ status: orders.status, acceptedPaymentId: orders.acceptedPaymentId })
      .from(orders)
      .where(eq(orders.id, orderView!.orderId));
    expect(orderRow?.status).toBe("PAID");
    expect(orderRow?.acceptedPaymentId).toBeNull();

    const items = await db
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderView!.orderId));
    const issued = await db
      .select({ paidAmount: tickets.paidAmount, status: tickets.status })
      .from(tickets)
      .where(
        inArray(
          tickets.orderItemId,
          items.map((i) => i.id),
        ),
      );
    expect(issued).toHaveLength(2);
    expect(issued.every((t) => t.paidAmount === 0 && t.status === "ACTIVE")).toBe(true);

    const [freeZone] = await db
      .select({ heldQuantity: zones.heldQuantity, soldQuantity: zones.soldQuantity })
      .from(zones)
      .where(eq(zones.id, freeZoneId));
    expect(freeZone?.heldQuantity).toBe(0);
    expect(freeZone?.soldQuantity).toBe(2);
  });

  it("creates idempotent PAYMENT_COMPENSATION without touching inventory on late capture after hold expiry", async () => {
    const hold = await createTicketHold(buyer3Id, {
      eventId: paidEventId,
      seatIds: [seatA3Id],
    });
    const orderView = await ensureOrderForActiveHold(buyer3Id);
    expect(orderView).not.toBeNull();

    const payInit = await initiatePayment(buyer3Id, orderView!.orderId);
    expect(payInit.mode).toBe("REDIRECT");
    if (payInit.mode !== "REDIRECT") throw new Error("Expected REDIRECT");

    // Backdate hold to simulate expiry before payment webhook arrives
    const pastCreated = new Date(Date.now() - 20 * 60_000);
    const pastExpires = new Date(Date.now() - 5 * 60_000);
    await db
      .update(ticketHolds)
      .set({ createdAt: pastCreated, expiresAt: pastExpires })
      .where(eq(ticketHolds.id, hold.holdId));

    const released = await releaseExpiredHoldsForScopeStandalone({ userId: buyer3Id });
    expect(released).toBe(1);

    // Seat A3 is back to AVAILABLE and order is EXPIRED
    const [seatBeforeCapture] = await db
      .select({ status: seats.status })
      .from(seats)
      .where(eq(seats.id, seatA3Id));
    expect(seatBeforeCapture?.status).toBe("AVAILABLE");

    // Late webhook arrives after expiry
    const lateCapture = await applyCapturedPayment({
      txnRef: payInit.txnRef,
      amount: 333_333,
      providerReference: `LATE-${payInit.txnRef}`,
    });
    expect(lateCapture.outcome).toBe("COMPENSATION_CREATED");
    expect(lateCapture.orderId).toBe(orderView!.orderId);

    // Replay late capture -> idempotent, still exactly 1 compensation refund & 1 transfer attempt
    const lateReplay = await applyCapturedPayment({
      txnRef: payInit.txnRef,
      amount: 333_333,
      providerReference: `LATE-${payInit.txnRef}`,
    });
    expect(lateReplay.outcome).toBe("COMPENSATION_CREATED");

    // Inventory untouched (seat A3 remains AVAILABLE) and 0 tickets issued
    const [seatAfterCapture] = await db
      .select({ status: seats.status })
      .from(seats)
      .where(eq(seats.id, seatA3Id));
    expect(seatAfterCapture?.status).toBe("AVAILABLE");

    const items = await db
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderView!.orderId));
    const issued = await db
      .select({ id: tickets.id })
      .from(tickets)
      .where(
        inArray(
          tickets.orderItemId,
          items.map((i) => i.id),
        ),
      );
    expect(issued).toHaveLength(0);

    // Exactly 1 PAYMENT_COMPENSATION refund + 1 PENDING transfer attempt
    const compRefunds = await db
      .select({ id: refunds.id, purpose: refunds.purpose, status: refunds.status, amount: refunds.amount })
      .from(refunds)
      .where(eq(refunds.orderId, orderView!.orderId));
    expect(compRefunds).toHaveLength(1);
    expect(compRefunds[0]!.purpose).toBe("PAYMENT_COMPENSATION");
    expect(compRefunds[0]!.status).toBe("PROCESSING");
    expect(compRefunds[0]!.amount).toBe(333_333);

    const transfers = await db
      .select({ attemptNo: refundTransfers.attemptNo, status: refundTransfers.status })
      .from(refundTransfers)
      .where(eq(refundTransfers.refundId, compRefunds[0]!.id));
    expect(transfers).toHaveLength(1);
    expect(transfers[0]!.attemptNo).toBe(1);
    expect(transfers[0]!.status).toBe("PENDING");

    // Suppress unused import lint warning if needed (cancelActiveHold sanity)
    expect(typeof cancelActiveHold).toBe("function");
  });
});
