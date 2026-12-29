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
  orders,
  payments,
  refunds,
  settlementOrderSnapshots,
  settlementPayouts,
  settlements,
  ticketHolds,
  users,
  zones,
} from "@/db/schema";
import { getSettlementWorkbenchData } from "../settlement-queries";
import {
  confirmSettlement,
  executeSettlementPayout,
  recalculateSettlementForEvent,
} from "../settlement-service";
import { FinanceServiceError } from "../validators";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("admin simplified settlements & simulated payout integration", () => {
  const db = getTestDb();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdRuleIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdZoneIds: string[] = [];
  const createdHoldIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdPaymentIds: string[] = [];
  const createdRefundIds: string[] = [];
  const createdSettlementIds: string[] = [];

  let adminId: string;
  let managerId: string;
  let buyerId: string;
  let orgId: string;
  let categoryId: string;
  let ruleId: string;

  const baseNow = new Date();
  const hour = 3_600_000;
  const day = 86_400_000;

  async function seedEvent(options: { label: string; ended: boolean }): Promise<string> {
    const suffix = uniqueTestSuffix();
    const saleStart = new Date(baseNow.getTime() - 10 * day);
    const saleEnd = new Date(baseNow.getTime() - 5 * day);
    const startTime = options.ended
      ? new Date(baseNow.getTime() - 4 * day)
      : new Date(baseNow.getTime() - 2 * hour);
    const endTime = options.ended
      ? new Date(baseNow.getTime() - 2 * day)
      : new Date(baseNow.getTime() + 6 * hour);

    const [ev] = await db
      .insert(events)
      .values({
        organizationId: orgId,
        categoryId,
        commissionRuleId: ruleId,
        title: `Settlement ${options.label} ${suffix}`,
        description: "Sự kiện kiểm thử quyết toán và chi trả.",
        venueName: "Nhà hát Hòa Bình",
        venueAddress: "240 Đường 3/2, TP.HCM",
        saleStart,
        saleEnd,
        startTime,
        endTime,
        status: "DRAFT",
      })
      .returning({ id: events.id });
    if (!ev) throw new Error("Failed to seed event");
    createdEventIds.push(ev.id);

    // Seed zone while event is DRAFT (respects trg_protect_published_zone_layout)
    const [zone] = await db
      .insert(zones)
      .values({
        eventId: ev.id,
        name: "Standing GA",
        type: "STANDING",
        price: 100_000,
        capacity: 100,
        heldQuantity: 0,
        soldQuantity: 0,
      })
      .returning({ id: zones.id });
    if (!zone) throw new Error("Failed to seed zone");
    createdZoneIds.push(zone.id);

    await db.update(events).set({ status: "PUBLISHED" }).where(eq(events.id, ev.id));
    return ev.id;
  }

  async function seedOrder(options: {
    eventId: string;
    totalAmount: number;
    status: "PAID" | "PENDING_PAYMENT" | "CANCELLED";
    paidAt?: Date | null;
    paymentStatus?: "CAPTURED" | "PENDING" | "UNKNOWN" | "FAILED";
  }): Promise<{ orderId: string; paymentId: string | null }> {
    const suffix = uniqueTestSuffix();
    const holdCreated = new Date(baseNow.getTime() - 6 * day);
    const holdExpires = new Date(holdCreated.getTime() + 10 * 60_000);

    const [hold] = await db
      .insert(ticketHolds)
      .values({
        userId: buyerId,
        eventId: options.eventId,
        status: "CONSUMED",
        createdAt: holdCreated,
        expiresAt: holdExpires,
      })
      .returning({ id: ticketHolds.id });
    if (!hold) throw new Error("Failed to seed hold");
    createdHoldIds.push(hold.id);

    const [order] = await db
      .insert(orders)
      .values({
        userId: buyerId,
        eventId: options.eventId,
        holdId: hold.id,
        orderCode: `ST-${suffix.toUpperCase()}`,
        subtotalAmount: options.totalAmount,
        discountAmount: 0,
        totalAmount: options.totalAmount,
        status: options.status,
        paidAt: options.status === "PAID" ? (options.paidAt ?? new Date(baseNow.getTime() - 6 * day)) : null,
      })
      .returning({ id: orders.id });
    if (!order) throw new Error("Failed to seed order");
    createdOrderIds.push(order.id);

    let paymentId: string | null = null;
    if (options.paymentStatus) {
      const [pay] = await db
        .insert(payments)
        .values({
          orderId: order.id,
          txnRef: `TXN-${suffix.toUpperCase()}`,
          provider: "MOCK",
          amount: Math.max(1, options.totalAmount),
          currency: "VND",
          status: options.paymentStatus,
          capturedAt: options.paymentStatus === "CAPTURED" ? new Date(baseNow.getTime() - 6 * day) : null,
        })
        .returning({ id: payments.id });
      if (!pay) throw new Error("Failed to seed payment");
      paymentId = pay.id;
      createdPaymentIds.push(pay.id);
    }

    return { orderId: order.id, paymentId };
  }

  async function seedRefund(options: {
    orderId: string;
    paymentId: string | null;
    amount: number;
    status: "REQUESTED" | "PROCESSING" | "RETRYABLE" | "COMPLETED" | "REJECTED";
    purpose?: "CUSTOMER_REFUND" | "PAYMENT_COMPENSATION";
  }): Promise<string> {
    const [ref] = await db
      .insert(refunds)
      .values({
        orderId: options.orderId,
        paymentId: options.paymentId,
        requesterId: buyerId,
        purpose: options.purpose ?? "CUSTOMER_REFUND",
        reasonType: (options.purpose ?? "CUSTOMER_REFUND") === "CUSTOMER_REFUND" ? "CUSTOMER_REQUEST" : null,
        amount: options.amount,
        status: options.status,
        processedAt: options.status === "COMPLETED" ? new Date(baseNow.getTime() - 3 * day) : null,
      })
      .returning({ id: refunds.id });
    if (!ref) throw new Error("Failed to seed refund");
    createdRefundIds.push(ref.id);
    return ref.id;
  }

  beforeAll(async () => {
    const suffix = uniqueTestSuffix();

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("settle-admin"),
          emailVerified: true,
          name: "Settlement Admin",
          username: makeTestUsername("stl_adm"),
          platformRole: "ADMIN",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("settle-mgr"),
          emailVerified: true,
          name: "Settlement Manager",
          username: makeTestUsername("stl_mgr"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("settle-buyer"),
          emailVerified: true,
          name: "Settlement Buyer",
          username: makeTestUsername("stl_buy"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    if (insertedUsers.length !== 3) throw new Error("Failed to seed users");
    adminId = insertedUsers[0]!.id;
    managerId = insertedUsers[1]!.id;
    buyerId = insertedUsers[2]!.id;
    createdUserIds.push(adminId, managerId, buyerId);

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `Settlement Cat ${suffix}`, slug: `settlement-cat-${suffix}` })
      .returning({ id: eventCategories.id });
    if (!cat) throw new Error("Failed to seed category");
    categoryId = cat.id;
    createdCategoryIds.push(categoryId);

    const [org] = await db
      .insert(organizations)
      .values({
        requesterId: managerId,
        name: `Settlement Org ${suffix}`,
        contactEmail: `settle-org-${suffix}@test.local`,
        status: "APPROVED",
        decidedAt: new Date(),
      })
      .returning({ id: organizations.id });
    if (!org) throw new Error("Failed to seed org");
    orgId = org.id;
    createdOrgIds.push(orgId);

    await db.insert(organizationMembers).values({
      organizationId: orgId,
      userId: managerId,
      role: "MANAGER",
      active: true,
    });

    const [rule] = await db
      .insert(commissionRules)
      .values({
        organizationId: orgId,
        ratePercent: "5.0000",
        fixedFee: 10_000,
        effectiveFrom: new Date(baseNow.getTime() - 30 * day),
        effectiveTo: new Date(baseNow.getTime() + 365 * day),
      })
      .returning({ id: commissionRules.id });
    if (!rule) throw new Error("Failed to seed rule");
    ruleId = rule.id;
    createdRuleIds.push(ruleId);
  });

  afterAll(async () => {
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        if (createdSettlementIds.length > 0) {
          await tx
            .delete(settlementPayouts)
            .where(inArray(settlementPayouts.settlementId, createdSettlementIds));
          await tx
            .delete(settlementOrderSnapshots)
            .where(inArray(settlementOrderSnapshots.settlementId, createdSettlementIds));
          await tx.delete(settlements).where(inArray(settlements.id, createdSettlementIds));
        }
        if (createdRefundIds.length > 0) {
          await tx.delete(refunds).where(inArray(refunds.id, createdRefundIds));
        }
        if (createdPaymentIds.length > 0) {
          await tx.delete(payments).where(inArray(payments.id, createdPaymentIds));
        }
        if (createdOrderIds.length > 0) {
          await tx.delete(orders).where(inArray(orders.id, createdOrderIds));
        }
        if (createdHoldIds.length > 0) {
          await tx.delete(ticketHolds).where(inArray(ticketHolds.id, createdHoldIds));
        }
        if (createdZoneIds.length > 0) {
          await tx.delete(zones).where(inArray(zones.id, createdZoneIds));
        }
        if (createdEventIds.length > 0) {
          await tx.delete(events).where(inArray(events.id, createdEventIds));
        }
        if (createdRuleIds.length > 0) {
          await tx.delete(commissionRules).where(inArray(commissionRules.id, createdRuleIds));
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
        if (createdSettlementIds.length > 0) {
          await db
            .delete(settlementPayouts)
            .where(inArray(settlementPayouts.settlementId, createdSettlementIds))
            .catch(() => undefined);
          await db
            .delete(settlementOrderSnapshots)
            .where(inArray(settlementOrderSnapshots.settlementId, createdSettlementIds))
            .catch(() => undefined);
          await db
            .delete(settlements)
            .where(inArray(settlements.id, createdSettlementIds))
            .catch(() => undefined);
        }
        if (createdRefundIds.length > 0) {
          await db.delete(refunds).where(inArray(refunds.id, createdRefundIds)).catch(() => undefined);
        }
        if (createdPaymentIds.length > 0) {
          await db.delete(payments).where(inArray(payments.id, createdPaymentIds)).catch(() => undefined);
        }
        if (createdOrderIds.length > 0) {
          await db.delete(orders).where(inArray(orders.id, createdOrderIds)).catch(() => undefined);
        }
        if (createdHoldIds.length > 0) {
          await db.delete(ticketHolds).where(inArray(ticketHolds.id, createdHoldIds)).catch(() => undefined);
        }
        if (createdZoneIds.length > 0) {
          await db.delete(zones).where(inArray(zones.id, createdZoneIds)).catch(() => undefined);
        }
        if (createdEventIds.length > 0) {
          await db.delete(events).where(inArray(events.id, createdEventIds)).catch(() => undefined);
        }
        if (createdRuleIds.length > 0) {
          await db.delete(commissionRules).where(inArray(commissionRules.id, createdRuleIds)).catch(() => undefined);
        }
        if (createdOrgIds.length > 0) {
          await db
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds))
            .catch(() => undefined);
          await db.delete(organizations).where(inArray(organizations.id, createdOrgIds)).catch(() => undefined);
        }
        if (createdCategoryIds.length > 0) {
          await db
            .delete(eventCategories)
            .where(inArray(eventCategories.id, createdCategoryIds))
            .catch(() => undefined);
        }
        if (createdUserIds.length > 0) {
          await db.delete(users).where(inArray(users.id, createdUserIds)).catch(() => undefined);
        }
      });
  });

  it("recalculates per-order commission math, waives fixedFee on 100% refund, and is idempotent", async () => {
    const eventId = await seedEvent({ label: "Math", ended: true });

    const orderA = await seedOrder({
      eventId,
      totalAmount: 200_000,
      status: "PAID",
      paidAt: new Date(baseNow.getTime() - 6 * day),
      paymentStatus: "CAPTURED",
    });
    const orderB = await seedOrder({
      eventId,
      totalAmount: 200_000,
      status: "PAID",
      paidAt: new Date(baseNow.getTime() - 5 * day - 12 * hour),
      paymentStatus: "CAPTURED",
    });
    const orderC = await seedOrder({
      eventId,
      totalAmount: 100_000,
      status: "PAID",
      paidAt: new Date(baseNow.getTime() - 5 * day - 6 * hour),
      paymentStatus: "CAPTURED",
    });

    await seedRefund({
      orderId: orderB.orderId,
      paymentId: orderB.paymentId,
      amount: 100_000,
      status: "COMPLETED",
    });
    await seedRefund({
      orderId: orderC.orderId,
      paymentId: orderC.paymentId,
      amount: 100_000,
      status: "COMPLETED",
    });

    const first = await recalculateSettlementForEvent(adminId, eventId, baseNow);
    createdSettlementIds.push(first.settlementId);

    expect(first.status).toBe("DRAFT");
    expect(first.orderCount).toBe(3);
    expect(first.grossRevenue).toBe(500_000);
    expect(first.totalRefund).toBe(200_000);
    expect(first.totalCommission).toBe(35_000);
    expect(first.netPayable).toBe(265_000);

    const snaps = await db
      .select()
      .from(settlementOrderSnapshots)
      .where(eq(settlementOrderSnapshots.settlementId, first.settlementId));
    expect(snaps).toHaveLength(3);

    const snapA = snaps.find((s) => s.orderId === orderA.orderId);
    const snapB = snaps.find((s) => s.orderId === orderB.orderId);
    const snapC = snaps.find((s) => s.orderId === orderC.orderId);

    expect(snapA).toMatchObject({
      grossAmount: 200_000,
      refundAmount: 0,
      commissionAmount: 20_000,
      netAmount: 180_000,
    });
    expect(snapB).toMatchObject({
      grossAmount: 200_000,
      refundAmount: 100_000,
      commissionAmount: 15_000,
      netAmount: 85_000,
    });
    expect(snapC).toMatchObject({
      grossAmount: 100_000,
      refundAmount: 100_000,
      commissionAmount: 0,
      netAmount: 0,
    });

    const [audit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "SETTLEMENT"),
          eq(auditLogs.entityId, first.settlementId),
          eq(auditLogs.action, "SETTLEMENT_RECALCULATED"),
        ),
      );
    expect(audit).toBeDefined();

    // Idempotent second call
    const second = await recalculateSettlementForEvent(adminId, eventId, baseNow);
    expect(second.settlementId).toBe(first.settlementId);
    expect(second.netPayable).toBe(265_000);

    const snapsAfter = await db
      .select()
      .from(settlementOrderSnapshots)
      .where(eq(settlementOrderSnapshots.settlementId, first.settlementId));
    expect(snapsAfter).toHaveLength(3);
  });

  it("enforces all 3 confirmation blockers individually", async () => {
    // Blocker 1: EVENT_NOT_ENDED
    const futureEventId = await seedEvent({ label: "NotEnded", ended: false });
    await seedOrder({
      eventId: futureEventId,
      totalAmount: 150_000,
      status: "PAID",
      paymentStatus: "CAPTURED",
    });
    const futureSettle = await recalculateSettlementForEvent(adminId, futureEventId, baseNow);
    createdSettlementIds.push(futureSettle.settlementId);

    await expect(
      confirmSettlement(adminId, futureSettle.settlementId, baseNow),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FinanceServiceError &&
        err.code === "SETTLEMENT_BLOCKED" &&
        Boolean(err.blockers?.some((b) => b.code === "EVENT_NOT_ENDED")),
    );

    // Blocker 2: OPEN_ORDERS_OR_PAYMENTS (PENDING_PAYMENT order, PENDING payment, UNKNOWN payment)
    const openOrderEventId = await seedEvent({ label: "OpenOrderPay", ended: true });
    const pendingOrd = await seedOrder({
      eventId: openOrderEventId,
      totalAmount: 150_000,
      status: "PENDING_PAYMENT",
    });
    const openOrderSettle = await recalculateSettlementForEvent(adminId, openOrderEventId, baseNow);
    createdSettlementIds.push(openOrderSettle.settlementId);

    await expect(
      confirmSettlement(adminId, openOrderSettle.settlementId, baseNow),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FinanceServiceError &&
        err.code === "SETTLEMENT_BLOCKED" &&
        Boolean(err.blockers?.some((b) => b.code === "OPEN_ORDERS_OR_PAYMENTS")),
    );

    // Clear PENDING_PAYMENT order, add UNKNOWN payment on a PAID order
    await db.update(orders).set({ status: "CANCELLED" }).where(eq(orders.id, pendingOrd.orderId));
    const paidWithUnknownPay = await seedOrder({
      eventId: openOrderEventId,
      totalAmount: 200_000,
      status: "PAID",
      paymentStatus: "UNKNOWN",
    });

    await expect(
      confirmSettlement(adminId, openOrderSettle.settlementId, baseNow),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FinanceServiceError &&
        err.code === "SETTLEMENT_BLOCKED" &&
        Boolean(err.blockers?.some((b) => b.code === "OPEN_ORDERS_OR_PAYMENTS")),
    );

    // Flip UNKNOWN to PENDING and verify still blocked
    await db
      .update(payments)
      .set({ status: "PENDING" })
      .where(eq(payments.id, paidWithUnknownPay.paymentId!));
    await expect(
      confirmSettlement(adminId, openOrderSettle.settlementId, baseNow),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FinanceServiceError &&
        err.code === "SETTLEMENT_BLOCKED" &&
        Boolean(err.blockers?.some((b) => b.code === "OPEN_ORDERS_OR_PAYMENTS")),
    );

    // Blocker 3: OPEN_REFUNDS (REQUESTED & RETRYABLE)
    const openRefundEventId = await seedEvent({ label: "OpenRefund", ended: true });
    const ordForRefund = await seedOrder({
      eventId: openRefundEventId,
      totalAmount: 200_000,
      status: "PAID",
      paymentStatus: "CAPTURED",
    });
    const refId = await seedRefund({
      orderId: ordForRefund.orderId,
      paymentId: ordForRefund.paymentId,
      amount: 100_000,
      status: "REQUESTED",
    });
    const openRefundSettle = await recalculateSettlementForEvent(
      adminId,
      openRefundEventId,
      baseNow,
    );
    createdSettlementIds.push(openRefundSettle.settlementId);

    await expect(
      confirmSettlement(adminId, openRefundSettle.settlementId, baseNow),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FinanceServiceError &&
        err.code === "SETTLEMENT_BLOCKED" &&
        Boolean(err.blockers?.some((b) => b.code === "OPEN_REFUNDS")),
    );

    await db.update(refunds).set({ status: "RETRYABLE" }).where(eq(refunds.id, refId));
    await expect(
      confirmSettlement(adminId, openRefundSettle.settlementId, baseNow),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FinanceServiceError &&
        err.code === "SETTLEMENT_BLOCKED" &&
        Boolean(err.blockers?.some((b) => b.code === "OPEN_REFUNDS")),
    );

    // Ensure all 3 settlements remained DRAFT after rejected confirm attempts
    const rows = await db
      .select({ id: settlements.id, status: settlements.status })
      .from(settlements)
      .where(
        inArray(settlements.id, [
          futureSettle.settlementId,
          openOrderSettle.settlementId,
          openRefundSettle.settlementId,
        ]),
      );
    expect(rows.every((r) => r.status === "DRAFT")).toBe(true);
  });

  it("confirms DRAFT -> CONFIRMED, blocks recalc, executes 1-step payout -> PAID, and blocks duplicate payout", async () => {
    const eventId = await seedEvent({ label: "Payout", ended: true });
    await seedOrder({
      eventId,
      totalAmount: 300_000,
      status: "PAID",
      paymentStatus: "CAPTURED",
    });

    const draft = await recalculateSettlementForEvent(adminId, eventId, baseNow);
    createdSettlementIds.push(draft.settlementId);
    // 300,000 - (15,000 + 10,000) = 275,000
    expect(draft.netPayable).toBe(275_000);

    const confirmTime = new Date(baseNow.getTime() + 1_000);
    const confirmed = await confirmSettlement(adminId, draft.settlementId, confirmTime);
    expect(confirmed.status).toBe("CONFIRMED");
    expect(confirmed.confirmedAt.toISOString()).toBe(confirmTime.toISOString());
    expect(confirmed.paidAt).toBeNull();

    const [confirmedAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "SETTLEMENT"),
          eq(auditLogs.entityId, draft.settlementId),
          eq(auditLogs.action, "SETTLEMENT_CONFIRMED"),
        ),
      );
    expect(confirmedAudit).toBeDefined();

    await expect(
      recalculateSettlementForEvent(adminId, eventId, confirmTime),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof FinanceServiceError && err.code === "SETTLEMENT_NOT_DRAFT",
    );

    const payoutTime = new Date(baseNow.getTime() + 2_000);
    const rawAccount = "0123456789";
    const payout = await executeSettlementPayout(
      adminId,
      {
        settlementId: draft.settlementId,
        bankName: "Vietcombank",
        bankAccountNumber: rawAccount,
        accountHolderName: "CONG TY TNHH SU KIEN",
        note: "Chi trả quyết toán đợt 1",
      },
      payoutTime,
    );

    expect(payout.amount).toBe(275_000);
    expect(payout.providerReference.startsWith("SIM-PAYOUT-")).toBe(true);
    expect(payout.paidAt.toISOString()).toBe(payoutTime.toISOString());

    const [payoutRow] = await db
      .select()
      .from(settlementPayouts)
      .where(eq(settlementPayouts.settlementId, draft.settlementId));
    expect(payoutRow).toBeDefined();
    expect(payoutRow?.amount).toBe(275_000);
    expect(payoutRow?.status).toBe("SUCCEEDED");
    expect(payoutRow?.providerReference).toBe(payout.providerReference);

    const [settledRow] = await db
      .select()
      .from(settlements)
      .where(eq(settlements.id, draft.settlementId));
    expect(settledRow?.status).toBe("PAID");
    expect(settledRow?.paidAt?.toISOString()).toBe(payoutTime.toISOString());

    const [paidAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "SETTLEMENT"),
          eq(auditLogs.entityId, draft.settlementId),
          eq(auditLogs.action, "SETTLEMENT_PAID"),
        ),
      );
    expect(paidAudit).toBeDefined();
    const auditMetadata = JSON.stringify(paidAudit?.metadata ?? {});
    expect(auditMetadata).not.toContain(rawAccount);
    expect(auditMetadata).toContain("****6789");

    // Duplicate payout rejected
    await expect(
      executeSettlementPayout(
        adminId,
        {
          settlementId: draft.settlementId,
          bankName: "Vietcombank",
          bankAccountNumber: rawAccount,
          accountHolderName: "CONG TY TNHH SU KIEN",
        },
        payoutTime,
      ),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof FinanceServiceError && err.code === "PAYOUT_ALREADY_EXISTS",
    );
  });

  it("auto-transitions net_payable === 0 straight from DRAFT to PAID with 0 payout rows", async () => {
    // Case A: 0 paid orders
    const emptyEventId = await seedEvent({ label: "ZeroEmpty", ended: true });
    const emptyDraft = await recalculateSettlementForEvent(adminId, emptyEventId, baseNow);
    createdSettlementIds.push(emptyDraft.settlementId);
    expect(emptyDraft.netPayable).toBe(0);

    const emptyConfirmed = await confirmSettlement(adminId, emptyDraft.settlementId, baseNow);
    expect(emptyConfirmed.status).toBe("PAID");
    expect(emptyConfirmed.confirmedAt).toBeInstanceOf(Date);
    expect(emptyConfirmed.paidAt).toBeInstanceOf(Date);

    const emptyPayouts = await db
      .select()
      .from(settlementPayouts)
      .where(eq(settlementPayouts.settlementId, emptyDraft.settlementId));
    expect(emptyPayouts).toHaveLength(0);

    await expect(
      executeSettlementPayout(
        adminId,
        {
          settlementId: emptyDraft.settlementId,
          bankName: "ACB",
          bankAccountNumber: "987654321",
          accountHolderName: "CONG TY TEST",
        },
        baseNow,
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FinanceServiceError &&
        (err.code === "PAYOUT_ALREADY_EXISTS" || err.code === "SETTLEMENT_NOT_CONFIRMED"),
    );

    // Case B: 100% refunded paid order
    const refundedEventId = await seedEvent({ label: "ZeroRefunded", ended: true });
    const ord = await seedOrder({
      eventId: refundedEventId,
      totalAmount: 100_000,
      status: "PAID",
      paymentStatus: "CAPTURED",
    });
    await seedRefund({
      orderId: ord.orderId,
      paymentId: ord.paymentId,
      amount: 100_000,
      status: "COMPLETED",
    });
    const refDraft = await recalculateSettlementForEvent(adminId, refundedEventId, baseNow);
    createdSettlementIds.push(refDraft.settlementId);
    expect(refDraft.netPayable).toBe(0);

    const refConfirmed = await confirmSettlement(adminId, refDraft.settlementId, baseNow);
    expect(refConfirmed.status).toBe("PAID");
    expect(refConfirmed.paidAt).toBeInstanceOf(Date);

    const refPayouts = await db
      .select()
      .from(settlementPayouts)
      .where(eq(settlementPayouts.settlementId, refDraft.settlementId));
    expect(refPayouts).toHaveLength(0);
  });

  it("blocks on non-terminal PAYMENT_COMPENSATION, excludes completed compensation from totalRefund, and loads workbench data cleanly", async () => {
    const eventId = await seedEvent({ label: "Compensation", ended: true });
    const ord = await seedOrder({
      eventId,
      totalAmount: 200_000,
      status: "PAID",
      paidAt: new Date(baseNow.getTime() - 6 * day),
      paymentStatus: "CAPTURED",
    });

    await seedRefund({
      orderId: ord.orderId,
      paymentId: ord.paymentId,
      amount: 40_000,
      status: "COMPLETED",
      purpose: "CUSTOMER_REFUND",
    });
    const compRefundId = await seedRefund({
      orderId: ord.orderId,
      paymentId: ord.paymentId,
      amount: 50_000,
      status: "PROCESSING",
      purpose: "PAYMENT_COMPENSATION",
    });

    const draft = await recalculateSettlementForEvent(adminId, eventId, baseNow);
    createdSettlementIds.push(draft.settlementId);

    // Non-terminal PAYMENT_COMPENSATION must block confirmation with OPEN_REFUNDS
    await expect(
      confirmSettlement(adminId, draft.settlementId, baseNow),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FinanceServiceError &&
        err.code === "SETTLEMENT_BLOCKED" &&
        Boolean(err.blockers?.some((b) => b.code === "OPEN_REFUNDS")),
    );

    // Complete the compensation refund and verify only CUSTOMER_REFUND deducts from ticket revenue
    await db
      .update(refunds)
      .set({ status: "COMPLETED", processedAt: new Date(baseNow.getTime() - 3 * day) })
      .where(eq(refunds.id, compRefundId));

    const recalculated = await recalculateSettlementForEvent(adminId, eventId, baseNow);
    expect(recalculated.grossRevenue).toBe(200_000);
    expect(recalculated.totalRefund).toBe(40_000);
    // (200,000 - 40,000) * 5% + 10,000 = 18,000 -> netPayable = 142,000
    expect(recalculated.totalCommission).toBe(18_000);
    expect(recalculated.netPayable).toBe(142_000);

    const confirmed = await confirmSettlement(adminId, draft.settlementId, baseNow);
    expect(confirmed.status).toBe("CONFIRMED");
    expect(confirmed.totalRefund).toBe(40_000);
    expect(confirmed.netPayable).toBe(142_000);

    const rawAccount = "0987654321";
    const payout = await executeSettlementPayout(
      adminId,
      {
        settlementId: draft.settlementId,
        bankName: "Techcombank",
        bankAccountNumber: rawAccount,
        accountHolderName: "CONG TY TNHH SU KIEN",
      },
      new Date(baseNow.getTime() + 1_000),
    );

    const workbench = await getSettlementWorkbenchData(
      { status: "PAID", organizationId: orgId },
      new Date(baseNow.getTime() + 2_000),
    );
    const item = workbench.settlements.find((s) => s.id === draft.settlementId);
    expect(item).toBeDefined();
    expect(item?.totalRefund).toBe(40_000);
    expect(item?.netPayable).toBe(142_000);
    expect(item?.snapshots).toHaveLength(1);
    expect(item?.snapshots[0]).toMatchObject({
      orderId: ord.orderId,
      grossAmount: 200_000,
      refundAmount: 40_000,
      commissionAmount: 18_000,
      netAmount: 142_000,
    });
    expect(item?.payout).toMatchObject({
      id: payout.payoutId,
      amount: 142_000,
      bankName: "Techcombank",
      bankAccountMasked: "****4321",
      providerReference: payout.providerReference,
    });
  });
});
