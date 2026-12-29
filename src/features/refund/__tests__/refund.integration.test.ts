import { and, asc, eq, inArray, sql } from "drizzle-orm";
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
  orderItems,
  orders,
  organizationMembers,
  organizations,
  payments,
  refunds,
  refundTickets,
  refundTransfers,
  seats,
  ticketHolds,
  tickets,
  users,
  zones,
} from "@/db/schema";
import {
  getAdminRefundDetail,
  listAdminRefunds,
  listBuyerRefunds,
  listRefundEligibleOrdersForBuyer,
} from "../queries";
import {
  approveRefund,
  createCustomerRefundRequest,
  RefundServiceError,
  rejectRefund,
  retryRefundTransfer,
} from "../service";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("refund workflow integration", () => {
  const db = getTestDb();

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdZoneIds: string[] = [];
  const createdSeatIds: string[] = [];
  const createdHoldIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdOrderItemIds: string[] = [];
  const createdPaymentIds: string[] = [];
  const createdTicketIds: string[] = [];
  const createdRefundIds: string[] = [];

  let buyerId: string;
  let otherBuyerId: string;
  let adminId: string;
  let managerId: string;
  let orgId: string;
  let categoryId: string;
  let futureEventId: string;
  let startedEventId: string;
  let cancelTestEventId: string;
  let seatedZoneId: string;
  let standingZoneId: string;
  let cancelSeatedZoneId: string;
  let seq = 0;

  const now = Date.now();
  const hour = 3_600_000;

  async function seedSeat(zoneId: string, rowName: string, seatNumber: number, status: "AVAILABLE" | "SOLD") {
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

  async function seedPaidOrderWithTickets(opts: {
    eventId: string;
    userId?: string;
    isFree?: boolean;
    seatedItems?: Array<{ zoneId: string; seatId: string; unitPrice: number; paidAmount?: number }>;
    standingItem?: { zoneId: string; quantity: number; unitPrice: number; paidAmountPerTicket?: number };
  }) {
    seq += 1;
    const sfx = uniqueTestSuffix();
    const ownerId = opts.userId ?? buyerId;

    const [hold] = await db
      .insert(ticketHolds)
      .values({
        userId: ownerId,
        eventId: opts.eventId,
        status: "CONSUMED",
        createdAt: new Date(now - 2 * hour),
        expiresAt: new Date(now - hour),
      })
      .returning({ id: ticketHolds.id });
    if (!hold) throw new Error("Failed to seed hold");
    createdHoldIds.push(hold.id);

    const seatedTotal = (opts.seatedItems ?? []).reduce((sum, i) => sum + (i.paidAmount ?? i.unitPrice), 0);
    const standingTotal = opts.standingItem
      ? opts.standingItem.quantity * (opts.standingItem.paidAmountPerTicket ?? opts.standingItem.unitPrice)
      : 0;
    const subtotal =
      (opts.seatedItems ?? []).reduce((sum, i) => sum + i.unitPrice, 0) +
      (opts.standingItem ? opts.standingItem.quantity * opts.standingItem.unitPrice : 0);
    const total = opts.isFree ? 0 : seatedTotal + standingTotal;
    const discount = Math.max(0, subtotal - total);

    const [order] = await db
      .insert(orders)
      .values({
        userId: ownerId,
        eventId: opts.eventId,
        holdId: hold.id,
        orderCode: `REFT-${sfx}-${seq}`,
        subtotalAmount: subtotal,
        discountAmount: discount,
        totalAmount: total,
        status: "PAID",
        paidAt: new Date(now - hour),
      })
      .returning({ id: orders.id });
    if (!order) throw new Error("Failed to seed order");
    createdOrderIds.push(order.id);

    let paymentId: string | null = null;
    if (!opts.isFree && total > 0) {
      const [payment] = await db
        .insert(payments)
        .values({
          orderId: order.id,
          txnRef: `PAY-REFT-${sfx}-${seq}`,
          provider: "MOCK",
          amount: total,
          currency: "VND",
          status: "CAPTURED",
          providerReference: `MOCK-REFT-${sfx}-${seq}`,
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

    const seededTicketIds: string[] = [];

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
      if (!oi) throw new Error("Failed to seed seated order item");
      createdOrderItemIds.push(oi.id);

      const [t] = await db
        .insert(tickets)
        .values({
          orderItemId: oi.id,
          seatId: si.seatId,
          ticketCode: `TK-REFT-${sfx}-${seq}-${seededTicketIds.length + 1}`,
          paidAmount: opts.isFree ? 0 : (si.paidAmount ?? si.unitPrice),
          status: "ACTIVE",
        })
        .returning({ id: tickets.id });
      if (!t) throw new Error("Failed to seed ticket");
      createdTicketIds.push(t.id);
      seededTicketIds.push(t.id);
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
      if (!oi) throw new Error("Failed to seed standing order item");
      createdOrderItemIds.push(oi.id);

      for (let i = 0; i < opts.standingItem.quantity; i += 1) {
        const [t] = await db
          .insert(tickets)
          .values({
            orderItemId: oi.id,
            seatId: null,
            ticketCode: `TK-REFS-${sfx}-${seq}-${i + 1}`,
            paidAmount: opts.isFree
              ? 0
              : (opts.standingItem.paidAmountPerTicket ?? opts.standingItem.unitPrice),
            status: "ACTIVE",
          })
          .returning({ id: tickets.id });
        if (!t) throw new Error("Failed to seed standing ticket");
        createdTicketIds.push(t.id);
        seededTicketIds.push(t.id);
      }

      await db
        .update(zones)
        .set({ soldQuantity: sql`${zones.soldQuantity} + ${opts.standingItem.quantity}` })
        .where(eq(zones.id, opts.standingItem.zoneId));
    }

    return { orderId: order.id, paymentId, ticketIds: seededTicketIds };
  }

  beforeAll(async () => {
    const sfx = uniqueTestSuffix();

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("ref-buyer"),
          emailVerified: true,
          name: "Refund Buyer",
          username: makeTestUsername("ref_buyer"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("ref-other"),
          emailVerified: true,
          name: "Other Refund Buyer",
          username: makeTestUsername("ref_other"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("ref-admin"),
          emailVerified: true,
          name: "Refund Admin",
          username: makeTestUsername("ref_admin"),
          platformRole: "ADMIN",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("ref-mgr"),
          emailVerified: true,
          name: "Refund Org Manager",
          username: makeTestUsername("ref_mgr"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    buyerId = insertedUsers[0]!.id;
    otherBuyerId = insertedUsers[1]!.id;
    adminId = insertedUsers[2]!.id;
    managerId = insertedUsers[3]!.id;
    createdUserIds.push(buyerId, otherBuyerId, adminId, managerId);

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `Refund Cat ${sfx}`, slug: `refund-cat-${sfx}` })
      .returning({ id: eventCategories.id });
    categoryId = cat!.id;
    createdCategoryIds.push(categoryId);

    const [org] = await db
      .insert(organizations)
      .values({
        requesterId: managerId,
        name: `Refund Org ${sfx}`,
        contactEmail: `ref-org-${sfx}@test.local`,
        status: "APPROVED",
      })
      .returning({ id: organizations.id });
    orgId = org!.id;
    createdOrgIds.push(orgId);

    await db.insert(organizationMembers).values({
      organizationId: orgId,
      userId: managerId,
      role: "MANAGER",
      active: true,
    });

    const insertedEvents = await db
      .insert(events)
      .values([
        {
          organizationId: orgId,
          categoryId,
          title: `Future Refund Event ${sfx}`,
          description: "Sự kiện tương lai để kiểm thử hoàn tiền.",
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
          title: `Started Refund Event ${sfx}`,
          description: "Sự kiện đã bắt đầu.",
          venueName: "Nhà hát Lớn",
          venueAddress: "01 Tràng Tiền, Hà Nội",
          saleStart: new Date(now - 5 * hour),
          saleEnd: new Date(now - 2 * hour),
          startTime: new Date(now - hour),
          endTime: new Date(now + 2 * hour),
          status: "DRAFT",
        },
        {
          organizationId: orgId,
          categoryId,
          title: `Cancel Refund Event ${sfx}`,
          description: "Sự kiện để kiểm thử từ chối sau khi hủy.",
          venueName: "Cung Văn hóa",
          venueAddress: "91 Trần Hưng Đạo, Hà Nội",
          saleStart: new Date(now - 2 * hour),
          saleEnd: new Date(now + 12 * hour),
          startTime: new Date(now + 24 * hour),
          endTime: new Date(now + 27 * hour),
          status: "DRAFT",
        },
      ])
      .returning({ id: events.id });

    futureEventId = insertedEvents[0]!.id;
    startedEventId = insertedEvents[1]!.id;
    cancelTestEventId = insertedEvents[2]!.id;
    createdEventIds.push(futureEventId, startedEventId, cancelTestEventId);

    // Insert zones BEFORE transitioning events to PUBLISHED (trg_protect_published_zone_layout)
    const insertedZones = await db
      .insert(zones)
      .values([
        { eventId: futureEventId, name: "VIP Seated", type: "SEATED", price: 500_000, capacity: null },
        { eventId: futureEventId, name: "GA Standing", type: "STANDING", price: 200_000, capacity: 50 },
        { eventId: startedEventId, name: "GA Started", type: "STANDING", price: 150_000, capacity: 20 },
        { eventId: cancelTestEventId, name: "VIP Cancel", type: "SEATED", price: 300_000, capacity: null },
      ])
      .returning({ id: zones.id });

    seatedZoneId = insertedZones[0]!.id;
    standingZoneId = insertedZones[1]!.id;
    const startedZoneId = insertedZones[2]!.id;
    cancelSeatedZoneId = insertedZones[3]!.id;
    createdZoneIds.push(seatedZoneId, standingZoneId, startedZoneId, cancelSeatedZoneId);

    await db
      .update(events)
      .set({ status: "PUBLISHED" })
      .where(inArray(events.id, [futureEventId, startedEventId, cancelTestEventId]));
  });

  afterAll(async () => {
    const cleanup = async (txOrDb: typeof db) => {
      if (createdRefundIds.length > 0) {
        await txOrDb.delete(refundTransfers).where(inArray(refundTransfers.refundId, createdRefundIds));
        await txOrDb.delete(refundTickets).where(inArray(refundTickets.refundId, createdRefundIds));
        await txOrDb.delete(refunds).where(inArray(refunds.id, createdRefundIds));
      }
      if (createdOrderIds.length > 0) {
        const orderRefunds = await txOrDb
          .select({ id: refunds.id })
          .from(refunds)
          .where(inArray(refunds.orderId, createdOrderIds));
        const extraRefundIds = orderRefunds.map((r) => r.id);
        if (extraRefundIds.length > 0) {
          await txOrDb.delete(refundTransfers).where(inArray(refundTransfers.refundId, extraRefundIds));
          await txOrDb.delete(refundTickets).where(inArray(refundTickets.refundId, extraRefundIds));
          await txOrDb.delete(refunds).where(inArray(refunds.id, extraRefundIds));
        }
      }
      if (createdTicketIds.length > 0) {
        await txOrDb.delete(tickets).where(inArray(tickets.id, createdTicketIds));
      }
      if (createdOrderItemIds.length > 0) {
        await txOrDb.delete(orderItems).where(inArray(orderItems.id, createdOrderItemIds));
      }
      if (createdOrderIds.length > 0) {
        await txOrDb.update(orders).set({ acceptedPaymentId: null }).where(inArray(orders.id, createdOrderIds));
      }
      if (createdPaymentIds.length > 0) {
        await txOrDb.delete(payments).where(inArray(payments.id, createdPaymentIds));
      }
      if (createdOrderIds.length > 0) {
        await txOrDb.delete(orders).where(inArray(orders.id, createdOrderIds));
      }
      if (createdHoldIds.length > 0) {
        await txOrDb.delete(ticketHolds).where(inArray(ticketHolds.id, createdHoldIds));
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

  it("handles partial seated refund (1 of 2 tickets): REFUND_PENDING -> APPROVED -> COMPLETED and restores only refunded seat", async () => {
    const seat1 = await seedSeat(seatedZoneId, "A", 1, "SOLD");
    const seat2 = await seedSeat(seatedZoneId, "A", 2, "SOLD");

    const seeded = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [
        { zoneId: seatedZoneId, seatId: seat1, unitPrice: 500_000, paidAmount: 450_000 },
        { zoneId: seatedZoneId, seatId: seat2, unitPrice: 500_000, paidAmount: 450_000 },
      ],
    });

    const created = await createCustomerRefundRequest(buyerId, {
      orderId: seeded.orderId,
      ticketIds: [seeded.ticketIds[0]!],
      reason: "Tôi có lịch công tác đột xuất không thể tham dự",
    });
    createdRefundIds.push(created.id);
    expect(created.status).toBe("REQUESTED");
    expect(created.amount).toBe(450_000);

    const [t1Pending] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded.ticketIds[0]!));
    const [t2Active] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded.ticketIds[1]!));
    expect(t1Pending?.status).toBe("REFUND_PENDING");
    expect(t2Active?.status).toBe("ACTIVE");

    const approved = await approveRefund(adminId, created.id, { adminNote: "Hồ sơ hợp lệ" });
    expect(approved.status).toBe("COMPLETED");
    expect(approved.attemptNo).toBe(1);
    expect(approved.providerReference).toMatch(/^SIM-REF-[0-9A-F]{8}-A1$/);

    const [t1Done] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded.ticketIds[0]!));
    const [t2Still] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded.ticketIds[1]!));
    expect(t1Done?.status).toBe("REFUNDED");
    expect(t2Still?.status).toBe("ACTIVE");

    const [rt] = await db.select({ isOpen: refundTickets.isOpen }).from(refundTickets).where(eq(refundTickets.refundId, created.id));
    expect(rt?.isOpen).toBe(false);

    const [s1] = await db.select({ status: seats.status }).from(seats).where(eq(seats.id, seat1));
    const [s2] = await db.select({ status: seats.status }).from(seats).where(eq(seats.id, seat2));
    expect(s1?.status).toBe("AVAILABLE");
    expect(s2?.status).toBe("SOLD");

    const logs = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "REFUND"), eq(auditLogs.entityId, created.id)));
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(["REFUND_REQUESTED", "REFUND_APPROVED", "REFUND_COMPLETED"]),
    );
  });

  it("decrements standing zone sold_quantity when standing ticket refund completes", async () => {
    const [zoneBefore] = await db.select({ soldQuantity: zones.soldQuantity }).from(zones).where(eq(zones.id, standingZoneId));
    const seeded = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      standingItem: { zoneId: standingZoneId, quantity: 2, unitPrice: 200_000 },
    });

    const [zoneAfterSale] = await db.select({ soldQuantity: zones.soldQuantity }).from(zones).where(eq(zones.id, standingZoneId));
    expect(zoneAfterSale!.soldQuantity).toBe(zoneBefore!.soldQuantity + 2);

    const created = await createCustomerRefundRequest(buyerId, {
      orderId: seeded.orderId,
      ticketIds: [seeded.ticketIds[0]!],
      reason: "Hoàn lại 1 vé đứng vì thay đổi kế hoạch cá nhân",
    });
    createdRefundIds.push(created.id);

    const approved = await approveRefund(adminId, created.id);
    expect(approved.status).toBe("COMPLETED");

    const [zoneAfterRefund] = await db.select({ soldQuantity: zones.soldQuantity }).from(zones).where(eq(zones.id, standingZoneId));
    expect(zoneAfterRefund!.soldQuantity).toBe(zoneBefore!.soldQuantity + 1);
  });

  it("completes 0 VND free ticket refund immediately without creating a transfer row", async () => {
    const seat = await seedSeat(seatedZoneId, "B", 1, "SOLD");
    const seeded = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      isFree: true,
      seatedItems: [{ zoneId: seatedZoneId, seatId: seat, unitPrice: 0, paidAmount: 0 }],
    });

    const created = await createCustomerRefundRequest(buyerId, {
      orderId: seeded.orderId,
      ticketIds: [seeded.ticketIds[0]!],
      reason: "Nhường lại ghế miễn phí cho khán giả khác tham dự",
    });
    createdRefundIds.push(created.id);
    expect(created.amount).toBe(0);

    const approved = await approveRefund(adminId, created.id);
    expect(approved.status).toBe("COMPLETED");

    const transfers = await db.select({ id: refundTransfers.id }).from(refundTransfers).where(eq(refundTransfers.refundId, created.id));
    expect(transfers).toHaveLength(0);

    const [t] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded.ticketIds[0]!));
    const [s] = await db.select({ status: seats.status }).from(seats).where(eq(seats.id, seat));
    const [rt] = await db.select({ isOpen: refundTickets.isOpen }).from(refundTickets).where(eq(refundTickets.refundId, created.id));
    expect(t?.status).toBe("REFUNDED");
    expect(s?.status).toBe("AVAILABLE");
    expect(rt?.isOpen).toBe(false);
  });

  it("transitions to RETRYABLE on simulated failure and completes on retry attempt 2", async () => {
    const seat = await seedSeat(seatedZoneId, "C", 1, "SOLD");
    const seeded = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [{ zoneId: seatedZoneId, seatId: seat, unitPrice: 500_000 }],
    });

    const created = await createCustomerRefundRequest(buyerId, {
      orderId: seeded.orderId,
      ticketIds: [seeded.ticketIds[0]!],
      reason: "Kiểm thử tình huống cổng hoàn tiền từ chối lần đầu",
    });
    createdRefundIds.push(created.id);

    const first = await approveRefund(adminId, created.id, { simulateFailure: true });
    expect(first.status).toBe("RETRYABLE");
    expect(first.attemptNo).toBe(1);

    const [tMid] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded.ticketIds[0]!));
    const [sMid] = await db.select({ status: seats.status }).from(seats).where(eq(seats.id, seat));
    const [rtMid] = await db.select({ isOpen: refundTickets.isOpen }).from(refundTickets).where(eq(refundTickets.refundId, created.id));
    expect(tMid?.status).toBe("REFUND_PENDING");
    expect(sMid?.status).toBe("SOLD");
    expect(rtMid?.isOpen).toBe(true);

    const retried = await retryRefundTransfer(adminId, created.id, {
      adminNote: "Thử lại sau khi cổng ổn định",
      simulateFailure: false,
    });
    expect(retried.status).toBe("COMPLETED");
    expect(retried.attemptNo).toBe(2);
    expect(retried.providerReference).toMatch(/^SIM-REF-[0-9A-F]{8}-A2$/);

    const transfers = await db
      .select({ attemptNo: refundTransfers.attemptNo, status: refundTransfers.status })
      .from(refundTransfers)
      .where(eq(refundTransfers.refundId, created.id))
      .orderBy(asc(refundTransfers.attemptNo));
    expect(transfers).toEqual([
      { attemptNo: 1, status: "FAILED" },
      { attemptNo: 2, status: "SUCCEEDED" },
    ]);

    const [tDone] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded.ticketIds[0]!));
    const [sDone] = await db.select({ status: seats.status }).from(seats).where(eq(seats.id, seat));
    expect(tDone?.status).toBe("REFUNDED");
    expect(sDone?.status).toBe("AVAILABLE");
  });

  it("rejects refund: restores ticket to ACTIVE on PUBLISHED event, or INVALIDATED on CANCELLED event", async () => {
    const seat1 = await seedSeat(seatedZoneId, "D", 1, "SOLD");
    const seeded1 = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [{ zoneId: seatedZoneId, seatId: seat1, unitPrice: 500_000 }],
    });
    const req1 = await createCustomerRefundRequest(buyerId, {
      orderId: seeded1.orderId,
      ticketIds: [seeded1.ticketIds[0]!],
      reason: "Yêu cầu hoàn vé sẽ bị từ chối khi sự kiện vẫn mở",
    });
    createdRefundIds.push(req1.id);

    await rejectRefund(adminId, req1.id, { rejectionReason: "Không đủ điều kiện hoàn vé theo chính sách" });

    const [r1] = await db.select({ status: refunds.status, rejectionReason: refunds.rejectionReason }).from(refunds).where(eq(refunds.id, req1.id));
    const [t1] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded1.ticketIds[0]!));
    const [s1] = await db.select({ status: seats.status }).from(seats).where(eq(seats.id, seat1));
    const [rt1] = await db.select({ isOpen: refundTickets.isOpen }).from(refundTickets).where(eq(refundTickets.refundId, req1.id));
    expect(r1?.status).toBe("REJECTED");
    expect(r1?.rejectionReason).toBe("Không đủ điều kiện hoàn vé theo chính sách");
    expect(t1?.status).toBe("ACTIVE");
    expect(s1?.status).toBe("SOLD");
    expect(rt1?.isOpen).toBe(false);

    // Event transitions to CANCELLED before rejection
    const seat2 = await seedSeat(cancelSeatedZoneId, "A", 1, "SOLD");
    const seeded2 = await seedPaidOrderWithTickets({
      eventId: cancelTestEventId,
      seatedItems: [{ zoneId: cancelSeatedZoneId, seatId: seat2, unitPrice: 300_000 }],
    });
    const req2 = await createCustomerRefundRequest(buyerId, {
      orderId: seeded2.orderId,
      ticketIds: [seeded2.ticketIds[0]!],
      reason: "Yêu cầu hoàn vé trước khi sự kiện bị hủy bỏ",
    });
    createdRefundIds.push(req2.id);

    await db.update(events).set({ status: "CANCELLED" }).where(eq(events.id, cancelTestEventId));

    await rejectRefund(adminId, req2.id, { rejectionReason: "Chuyển sang quy trình hoàn tiền do hủy sự kiện" });

    const [t2] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded2.ticketIds[0]!));
    expect(t2?.status).toBe("INVALIDATED");
  });

  it("blocks duplicate open refund on the same ticket (both service check and ux_refund_tickets_one_open)", async () => {
    const seat1 = await seedSeat(seatedZoneId, "E", 1, "SOLD");
    const seeded1 = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [{ zoneId: seatedZoneId, seatId: seat1, unitPrice: 500_000 }],
    });

    const req1 = await createCustomerRefundRequest(buyerId, {
      orderId: seeded1.orderId,
      ticketIds: [seeded1.ticketIds[0]!],
      reason: "Lần gửi yêu cầu hoàn vé đầu tiên cho ghế E1",
    });
    createdRefundIds.push(req1.id);

    await expect(
      createCustomerRefundRequest(buyerId, {
        orderId: seeded1.orderId,
        ticketIds: [seeded1.ticketIds[0]!],
        reason: "Lần gửi yêu cầu hoàn vé thứ hai trùng lặp",
      }),
    ).rejects.toMatchObject({
      name: "RefundServiceError",
      code: "TICKET_NOT_ELIGIBLE",
    });

    // Directly simulate stale ACTIVE ticket with an already-open refund_tickets row -> hits PG 23505
    const seat2 = await seedSeat(seatedZoneId, "E", 2, "SOLD");
    const seeded2 = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [{ zoneId: seatedZoneId, seatId: seat2, unitPrice: 500_000 }],
    });
    const [existingRefund] = await db
      .insert(refunds)
      .values({
        orderId: seeded2.orderId,
        paymentId: seeded2.paymentId,
        requesterId: buyerId,
        purpose: "CUSTOMER_REFUND",
        reasonType: "CUSTOMER_REQUEST",
        reason: "Fixture open refund",
        amount: 500_000,
        status: "REQUESTED",
      })
      .returning({ id: refunds.id });
    createdRefundIds.push(existingRefund!.id);

    await db.insert(refundTickets).values({
      refundId: existingRefund!.id,
      ticketId: seeded2.ticketIds[0]!,
      isOpen: true,
    });

    await expect(
      createCustomerRefundRequest(buyerId, {
        orderId: seeded2.orderId,
        ticketIds: [seeded2.ticketIds[0]!],
        reason: "Thử tạo hoàn vé trùng khóa duy nhất",
      }),
    ).rejects.toMatchObject({
      name: "RefundServiceError",
      code: "TICKET_ALREADY_REFUNDING",
    });
  });

  it("retries PAYMENT_COMPENSATION with pre-existing PENDING attempt 1 without colliding with ux_refund_transfers_one_active", async () => {
    const seat1 = await seedSeat(seatedZoneId, "F", 1, "SOLD");
    const seeded1 = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [{ zoneId: seatedZoneId, seatId: seat1, unitPrice: 500_000 }],
    });

    const [latePayment1] = await db
      .insert(payments)
      .values({
        orderId: seeded1.orderId,
        txnRef: `PAY-LATE1-${uniqueTestSuffix()}`,
        provider: "MOCK",
        amount: 500_000,
        currency: "VND",
        status: "CAPTURED",
        providerReference: `MOCK-LATE1-${uniqueTestSuffix()}`,
        capturedAt: new Date(now - 1800_000),
      })
      .returning({ id: payments.id });
    createdPaymentIds.push(latePayment1!.id);

    const [comp1] = await db
      .insert(refunds)
      .values({
        orderId: seeded1.orderId,
        paymentId: latePayment1!.id,
        purpose: "PAYMENT_COMPENSATION",
        reason: "Thanh toán đến sau khi hết hạn giữ chỗ.",
        amount: 500_000,
        status: "PROCESSING",
      })
      .returning({ id: refunds.id });
    createdRefundIds.push(comp1!.id);

    await db.insert(refundTransfers).values({
      refundId: comp1!.id,
      attemptNo: 1,
      status: "PENDING",
    });

    const res1 = await retryRefundTransfer(adminId, comp1!.id, {
      adminNote: "Bồi hoàn tự động lần 1",
    });
    expect(res1.status).toBe("COMPLETED");
    expect(res1.attemptNo).toBe(1);

    const transfers1 = await db
      .select({ attemptNo: refundTransfers.attemptNo, status: refundTransfers.status })
      .from(refundTransfers)
      .where(eq(refundTransfers.refundId, comp1!.id));
    expect(transfers1).toEqual([{ attemptNo: 1, status: "SUCCEEDED" }]);

    // Seat and ticket MUST stay untouched for PAYMENT_COMPENSATION
    const [s1] = await db.select({ status: seats.status }).from(seats).where(eq(seats.id, seat1));
    const [t1] = await db.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, seeded1.ticketIds[0]!));
    expect(s1?.status).toBe("SOLD");
    expect(t1?.status).toBe("ACTIVE");

    // Second compensation: fail attempt 1 (PENDING -> FAILED), then retry inserts attempt 2 (SUCCEEDED)
    const [latePayment2] = await db
      .insert(payments)
      .values({
        orderId: seeded1.orderId,
        txnRef: `PAY-LATE2-${uniqueTestSuffix()}`,
        provider: "MOCK",
        amount: 500_000,
        currency: "VND",
        status: "CAPTURED",
        providerReference: `MOCK-LATE2-${uniqueTestSuffix()}`,
        capturedAt: new Date(now - 1800_000),
      })
      .returning({ id: payments.id });
    createdPaymentIds.push(latePayment2!.id);

    const [comp2] = await db
      .insert(refunds)
      .values({
        orderId: seeded1.orderId,
        paymentId: latePayment2!.id,
        purpose: "PAYMENT_COMPENSATION",
        reason: "Thanh toán trùng lặp cần bồi hoàn.",
        amount: 500_000,
        status: "PROCESSING",
      })
      .returning({ id: refunds.id });
    createdRefundIds.push(comp2!.id);

    await db.insert(refundTransfers).values({
      refundId: comp2!.id,
      attemptNo: 1,
      status: "PENDING",
    });

    const failRes = await retryRefundTransfer(adminId, comp2!.id, { simulateFailure: true });
    expect(failRes.status).toBe("RETRYABLE");
    expect(failRes.attemptNo).toBe(1);

    const okRes = await retryRefundTransfer(adminId, comp2!.id, { simulateFailure: false });
    expect(okRes.status).toBe("COMPLETED");
    expect(okRes.attemptNo).toBe(2);

    const transfers2 = await db
      .select({ attemptNo: refundTransfers.attemptNo, status: refundTransfers.status })
      .from(refundTransfers)
      .where(eq(refundTransfers.refundId, comp2!.id))
      .orderBy(asc(refundTransfers.attemptNo));
    expect(transfers2).toEqual([
      { attemptNo: 1, status: "FAILED" },
      { attemptNo: 2, status: "SUCCEEDED" },
    ]);
  });

  it("enforces ownership, event start time, and query helpers/pagination", async () => {
    const startedSeat = await db
      .select({ id: zones.id })
      .from(zones)
      .where(eq(zones.eventId, startedEventId))
      .limit(1);
    const startedOrder = await seedPaidOrderWithTickets({
      eventId: startedEventId,
      standingItem: { zoneId: startedSeat[0]!.id, quantity: 1, unitPrice: 150_000 },
    });

    await expect(
      createCustomerRefundRequest(otherBuyerId, {
        orderId: startedOrder.orderId,
        ticketIds: [startedOrder.ticketIds[0]!],
        reason: "Thử gửi hoàn vé của người dùng khác",
      }),
    ).rejects.toThrow(RefundServiceError);

    await expect(
      createCustomerRefundRequest(buyerId, {
        orderId: startedOrder.orderId,
        ticketIds: [startedOrder.ticketIds[0]!],
        reason: "Thử gửi hoàn vé cho sự kiện đã bắt đầu",
      }),
    ).rejects.toMatchObject({ code: "EVENT_STARTED" });

    const eligible = await listRefundEligibleOrdersForBuyer(buyerId);
    expect(eligible.orders.some((o) => o.orderId === startedOrder.orderId)).toBe(false);

    const buyerPage = await listBuyerRefunds(buyerId, { page: 1, pageSize: 10 });
    expect(buyerPage.total).toBeGreaterThanOrEqual(1);

    const adminPage = await listAdminRefunds({ pageSize: 6 }); // invalid legacy size normalizes to 20
    expect(adminPage.pageSize).toBe(20);
    expect(adminPage.total).toBeGreaterThanOrEqual(1);

    const outOfRange = await listAdminRefunds({ page: 999, pageSize: 20 });
    expect(outOfRange.items).toHaveLength(0);

    expect(await getAdminRefundDetail("not-a-uuid")).toBeNull();
  });

  it("rejects approval exceeding payment amount with OVER_REFUND_CAP and leaves DB statuses unchanged", async () => {
    const seat1 = await seedSeat(seatedZoneId, "G", 1, "SOLD");
    const seat2 = await seedSeat(seatedZoneId, "G", 2, "SOLD");
    const seeded = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [
        { zoneId: seatedZoneId, seatId: seat1, unitPrice: 250_000 },
        { zoneId: seatedZoneId, seatId: seat2, unitPrice: 250_000 },
      ],
    });

    // Refund 1 fails transfer -> stays RETRYABLE (still reserves 250_000 against the 500_000 payment)
    const req1 = await createCustomerRefundRequest(buyerId, {
      orderId: seeded.orderId,
      ticketIds: [seeded.ticketIds[0]!],
      reason: "Hoàn vé G1 mô phỏng thất bại để kiểm tra trần hoàn tiền",
    });
    createdRefundIds.push(req1.id);
    const failedFirst = await approveRefund(adminId, req1.id, { simulateFailure: true });
    expect(failedFirst.status).toBe("RETRYABLE");

    // Corrupt/over-sized REQUESTED refund 2 on the same CAPTURED payment: 250_000 + 300_000 > 500_000
    const [overRefund] = await db
      .insert(refunds)
      .values({
        orderId: seeded.orderId,
        paymentId: seeded.paymentId,
        requesterId: buyerId,
        purpose: "CUSTOMER_REFUND",
        reasonType: "CUSTOMER_REQUEST",
        reason: "Yêu cầu vượt quá hạn mức thanh toán gốc",
        amount: 300_000,
        status: "REQUESTED",
      })
      .returning({ id: refunds.id });
    createdRefundIds.push(overRefund!.id);

    await db.insert(refundTickets).values({
      refundId: overRefund!.id,
      ticketId: seeded.ticketIds[1]!,
      isOpen: true,
    });
    await db
      .update(tickets)
      .set({ status: "REFUND_PENDING" })
      .where(eq(tickets.id, seeded.ticketIds[1]!));

    await expect(approveRefund(adminId, overRefund!.id)).rejects.toMatchObject({
      name: "RefundServiceError",
      code: "OVER_REFUND_CAP",
    });

    const [r1After] = await db
      .select({ status: refunds.status })
      .from(refunds)
      .where(eq(refunds.id, req1.id));
    const [r2After] = await db
      .select({ status: refunds.status })
      .from(refunds)
      .where(eq(refunds.id, overRefund!.id));
    const [t2After] = await db
      .select({ status: tickets.status })
      .from(tickets)
      .where(eq(tickets.id, seeded.ticketIds[1]!));
    const [rt2After] = await db
      .select({ isOpen: refundTickets.isOpen })
      .from(refundTickets)
      .where(eq(refundTickets.refundId, overRefund!.id));
    const r2Transfers = await db
      .select({ id: refundTransfers.id })
      .from(refundTransfers)
      .where(eq(refundTransfers.refundId, overRefund!.id));

    expect(r1After?.status).toBe("RETRYABLE");
    expect(r2After?.status).toBe("REQUESTED");
    expect(t2After?.status).toBe("REFUND_PENDING");
    expect(rt2After?.isOpen).toBe(true);
    expect(r2Transfers).toHaveLength(0);
  });

  it("blocks paid refund on non-CAPTURED payment and blocks drifted non-REFUND_PENDING ticket state", async () => {
    const seat1 = await seedSeat(seatedZoneId, "H", 1, "SOLD");
    const seeded1 = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [{ zoneId: seatedZoneId, seatId: seat1, unitPrice: 300_000 }],
    });
    const req1 = await createCustomerRefundRequest(buyerId, {
      orderId: seeded1.orderId,
      ticketIds: [seeded1.ticketIds[0]!],
      reason: "Kiểm thử chặn hoàn tiền khi thanh toán chưa CAPTURED",
    });
    createdRefundIds.push(req1.id);

    await db
      .update(payments)
      .set({ status: "PENDING" })
      .where(eq(payments.id, seeded1.paymentId!));

    await expect(approveRefund(adminId, req1.id)).rejects.toMatchObject({
      name: "RefundServiceError",
      code: "INVALID_STATE",
    });

    const [r1After] = await db
      .select({ status: refunds.status })
      .from(refunds)
      .where(eq(refunds.id, req1.id));
    expect(r1After?.status).toBe("REQUESTED");

    // Drifted ticket state: ticket reverted to ACTIVE while refund_tickets remains open
    const seat2 = await seedSeat(seatedZoneId, "H", 2, "SOLD");
    const seeded2 = await seedPaidOrderWithTickets({
      eventId: futureEventId,
      seatedItems: [{ zoneId: seatedZoneId, seatId: seat2, unitPrice: 300_000 }],
    });
    const req2 = await createCustomerRefundRequest(buyerId, {
      orderId: seeded2.orderId,
      ticketIds: [seeded2.ticketIds[0]!],
      reason: "Kiểm thử chặn hoàn tất khi trạng thái vé bị lệch",
    });
    createdRefundIds.push(req2.id);

    await db
      .update(tickets)
      .set({ status: "ACTIVE" })
      .where(eq(tickets.id, seeded2.ticketIds[0]!));

    await expect(approveRefund(adminId, req2.id)).rejects.toMatchObject({
      name: "RefundServiceError",
      code: "INVALID_STATE",
    });

    const [r2After] = await db
      .select({ status: refunds.status })
      .from(refunds)
      .where(eq(refunds.id, req2.id));
    const [rt2After] = await db
      .select({ isOpen: refundTickets.isOpen })
      .from(refundTickets)
      .where(eq(refundTickets.refundId, req2.id));
    expect(r2After?.status).toBe("REQUESTED");
    expect(rt2After?.isOpen).toBe(true);
  });
});
