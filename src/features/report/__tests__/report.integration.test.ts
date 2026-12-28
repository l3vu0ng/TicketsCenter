import { inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getTestDb,
  isTestDbReady,
  makeTestEmail,
  makeTestUsername,
  uniqueTestSuffix,
} from "@/db/__tests__/test-db";
import {
  commissionRules,
  eventCategories,
  events,
  orderItems,
  orders,
  organizationMembers,
  organizations,
  payments,
  refunds,
  settlementPayouts,
  settlements,
  ticketHolds,
  tickets,
  users,
  zones,
} from "@/db/schema";
import {
  listApprovedOrganizationsForReportFilter,
  runReport,
} from "../queries";
import { parseVnDateRange } from "../validators";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("report queries integration", () => {
  const db = getTestDb();

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdRuleIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdZoneIds: string[] = [];
  const createdHoldIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdOrderItemIds: string[] = [];
  const createdPaymentIds: string[] = [];
  const createdTicketIds: string[] = [];
  const createdRefundIds: string[] = [];
  const createdSettlementIds: string[] = [];
  const createdPayoutIds: string[] = [];

  let orgAId: string;
  let orgBId: string;
  let orgAName: string;
  let orgBName: string;
  let eventAId: string;
  let eventBId: string;
  let buyerId: string;
  let seq = 0;

  beforeAll(async () => {
    const sfx = uniqueTestSuffix();
    orgAName = `Report Org A ${sfx}`;
    orgBName = `Report Org B ${sfx}`;

    const [managerA, managerB, buyer] = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("rpt-mgra"),
          emailVerified: true,
          name: "Report Manager A",
          username: makeTestUsername("rpt_mgra"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("rpt-mgrb"),
          emailVerified: true,
          name: "Report Manager B",
          username: makeTestUsername("rpt_mgrb"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("rpt-buyer"),
          emailVerified: true,
          name: "Report Buyer",
          username: makeTestUsername("rpt_buyer"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    buyerId = buyer!.id;
    createdUserIds.push(managerA!.id, managerB!.id, buyerId);

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `Report Cat ${sfx}`, slug: `report-cat-${sfx}` })
      .returning({ id: eventCategories.id });
    createdCategoryIds.push(cat!.id);

    const [orgA, orgB] = await db
      .insert(organizations)
      .values([
        {
          requesterId: managerA!.id,
          name: orgAName,
          contactEmail: `rpt-orga-${sfx}@test.local`,
          status: "APPROVED",
        },
        {
          requesterId: managerB!.id,
          name: orgBName,
          contactEmail: `rpt-orgb-${sfx}@test.local`,
          status: "APPROVED",
        },
      ])
      .returning({ id: organizations.id });
    orgAId = orgA!.id;
    orgBId = orgB!.id;
    createdOrgIds.push(orgAId, orgBId);

    await db.insert(organizationMembers).values([
      { organizationId: orgAId, userId: managerA!.id, role: "MANAGER", active: true },
      { organizationId: orgBId, userId: managerB!.id, role: "MANAGER", active: true },
    ]);

    const [ruleA, ruleB] = await db
      .insert(commissionRules)
      .values([
        {
          organizationId: orgAId,
          ratePercent: "5.0000",
          fixedFee: 10_000,
          effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
          effectiveTo: new Date("2027-12-31T23:59:59.000Z"),
        },
        {
          organizationId: orgBId,
          ratePercent: "10.0000",
          fixedFee: 0,
          effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
          effectiveTo: new Date("2027-12-31T23:59:59.000Z"),
        },
      ])
      .returning({ id: commissionRules.id });
    createdRuleIds.push(ruleA!.id, ruleB!.id);

    // Event A ends on VN day 2026-12-15 22:00 (15:00Z)
    // Event B ends on VN day 2026-12-16 21:00 (14:00Z)
    const [evA, evB] = await db
      .insert(events)
      .values([
        {
          organizationId: orgAId,
          categoryId: cat!.id,
          commissionRuleId: ruleA!.id,
          title: `Report Event A ${sfx}`,
          description: "Cohort vs Cash Flow fixture",
          venueName: "Saigon Hall",
          venueAddress: "123 Le Loi, Q1",
          saleStart: new Date("2026-11-01T00:00:00.000Z"),
          saleEnd: new Date("2026-12-15T12:00:00.000Z"),
          startTime: new Date("2026-12-15T12:00:00.000Z"),
          endTime: new Date("2026-12-15T15:00:00.000Z"),
          status: "DRAFT",
        },
        {
          organizationId: orgBId,
          categoryId: cat!.id,
          commissionRuleId: ruleB!.id,
          title: `Report Event B ${sfx}`,
          description: "Cross-org fixture with settlement",
          venueName: "Hanoi Arena",
          venueAddress: "456 Trang Tien",
          saleStart: new Date("2026-11-01T00:00:00.000Z"),
          saleEnd: new Date("2026-12-16T11:00:00.000Z"),
          startTime: new Date("2026-12-16T11:00:00.000Z"),
          endTime: new Date("2026-12-16T14:00:00.000Z"),
          status: "DRAFT",
        },
      ])
      .returning({ id: events.id });
    eventAId = evA!.id;
    eventBId = evB!.id;
    createdEventIds.push(eventAId, eventBId);

    // Seed zones BEFORE publishing (trg_protect_published_zone_layout)
    const [zoneA, zoneB] = await db
      .insert(zones)
      .values([
        { eventId: eventAId, name: "GA A", type: "STANDING", price: 500_000, capacity: 20 },
        { eventId: eventBId, name: "GA B", type: "STANDING", price: 400_000, capacity: 20 },
      ])
      .returning({ id: zones.id });
    createdZoneIds.push(zoneA!.id, zoneB!.id);

    await db
      .update(events)
      .set({ status: "PUBLISHED" })
      .where(inArray(events.id, [eventAId, eventBId]));

    // Org A order: paid on VN day 2026-12-10 01:00 (2026-12-09T18:00:00Z!)
    // Total = 1,000,000 (2 tickets x 500,000: 1 USED, 1 REFUNDED)
    // Customer refund = 500,000 completed on VN day 2026-12-12 02:00 (2026-12-11T19:00:00Z!)
    // Late duplicate payment capture = 1,000,000 on VN day 2026-12-10 02:00 (2026-12-09T19:00:00Z)
    // Compensation refund = 1,000,000 completed on VN day 2026-12-12 03:00 (2026-12-11T20:00:00Z)
    const orderAPaidAt = new Date("2026-12-09T18:00:00.000Z"); // 2026-12-10 01:00 VN
    const orderACompInAt = new Date("2026-12-09T19:00:00.000Z"); // 2026-12-10 02:00 VN
    const orderARefundAt = new Date("2026-12-11T19:00:00.000Z"); // 2026-12-12 02:00 VN
    const orderACompOutAt = new Date("2026-12-11T20:00:00.000Z"); // 2026-12-12 03:00 VN

    seq += 1;
    const [holdA] = await db
      .insert(ticketHolds)
      .values({
        userId: buyerId,
        eventId: eventAId,
        status: "CONSUMED",
        createdAt: new Date("2026-12-09T17:40:00.000Z"),
        expiresAt: new Date("2026-12-09T17:50:00.000Z"),
      })
      .returning({ id: ticketHolds.id });
    createdHoldIds.push(holdA!.id);

    const [orderA] = await db
      .insert(orders)
      .values({
        userId: buyerId,
        eventId: eventAId,
        holdId: holdA!.id,
        orderCode: `RPT-A-${sfx}-${seq}`,
        subtotalAmount: 1_000_000,
        discountAmount: 0,
        totalAmount: 1_000_000,
        status: "PAID",
        paidAt: orderAPaidAt,
      })
      .returning({ id: orders.id });
    createdOrderIds.push(orderA!.id);

    const [payAAccepted, payADuplicate] = await db
      .insert(payments)
      .values([
        {
          orderId: orderA!.id,
          txnRef: `RPT-TXN-A1-${sfx}`,
          provider: "MOCK",
          amount: 1_000_000,
          status: "CAPTURED",
          capturedAt: orderAPaidAt,
        },
        {
          orderId: orderA!.id,
          txnRef: `RPT-TXN-A2-${sfx}`,
          provider: "MOCK",
          amount: 1_000_000,
          status: "CAPTURED",
          capturedAt: orderACompInAt,
        },
      ])
      .returning({ id: payments.id });
    createdPaymentIds.push(payAAccepted!.id, payADuplicate!.id);

    await db
      .update(orders)
      .set({ acceptedPaymentId: payAAccepted!.id })
      .where(inArray(orders.id, [orderA!.id]));

    const [itemA] = await db
      .insert(orderItems)
      .values({
        orderId: orderA!.id,
        zoneId: zoneA!.id,
        quantity: 2,
        unitPrice: 500_000,
        zoneNameSnapshot: "GA A",
      })
      .returning({ id: orderItems.id });
    createdOrderItemIds.push(itemA!.id);

    const insertedTicketsA = await db
      .insert(tickets)
      .values([
        {
          orderItemId: itemA!.id,
          ticketCode: `RPT-TA1-${sfx}`,
          paidAmount: 500_000,
          status: "USED",
          usedAt: new Date("2026-12-15T13:00:00.000Z"),
        },
        {
          orderItemId: itemA!.id,
          ticketCode: `RPT-TA2-${sfx}`,
          paidAmount: 500_000,
          status: "REFUNDED",
        },
      ])
      .returning({ id: tickets.id });
    createdTicketIds.push(...insertedTicketsA.map((t) => t.id));

    const [refACust, refAComp] = await db
      .insert(refunds)
      .values([
        {
          orderId: orderA!.id,
          paymentId: payAAccepted!.id,
          requesterId: buyerId,
          purpose: "CUSTOMER_REFUND",
          reasonType: "CUSTOMER_REQUEST",
          amount: 500_000,
          status: "COMPLETED",
          processedAt: orderARefundAt,
        },
        {
          orderId: orderA!.id,
          paymentId: payADuplicate!.id,
          purpose: "PAYMENT_COMPENSATION",
          amount: 1_000_000,
          status: "COMPLETED",
          processedAt: orderACompOutAt,
        },
      ])
      .returning({ id: refunds.id });
    createdRefundIds.push(refACust!.id, refAComp!.id);

    // Org B order: paid on VN day 2026-12-11 (2026-12-11T04:00:00Z), 2 active tickets x 400,000 = 800,000
    // Confirmed settlement: gross 800,000, refund 0, commission 80,000 (10%), netPayable 720,000, payout 300,000?
    // Wait: payout status=SUCCEEDED 720,000 (or partial amount 400,000 for testing availableToPay math)
    seq += 1;
    const [holdB] = await db
      .insert(ticketHolds)
      .values({
        userId: buyerId,
        eventId: eventBId,
        status: "CONSUMED",
        createdAt: new Date("2026-12-11T03:40:00.000Z"),
        expiresAt: new Date("2026-12-11T03:50:00.000Z"),
      })
      .returning({ id: ticketHolds.id });
    createdHoldIds.push(holdB!.id);

    const [orderB] = await db
      .insert(orders)
      .values({
        userId: buyerId,
        eventId: eventBId,
        holdId: holdB!.id,
        orderCode: `RPT-B-${sfx}-${seq}`,
        subtotalAmount: 800_000,
        discountAmount: 0,
        totalAmount: 800_000,
        status: "PAID",
        paidAt: new Date("2026-12-11T04:00:00.000Z"),
      })
      .returning({ id: orders.id });
    createdOrderIds.push(orderB!.id);

    const [payB] = await db
      .insert(payments)
      .values({
        orderId: orderB!.id,
        txnRef: `RPT-TXN-B1-${sfx}`,
        provider: "MOCK",
        amount: 800_000,
        status: "CAPTURED",
        capturedAt: new Date("2026-12-11T04:00:00.000Z"),
      })
      .returning({ id: payments.id });
    createdPaymentIds.push(payB!.id);

    await db
      .update(orders)
      .set({ acceptedPaymentId: payB!.id })
      .where(inArray(orders.id, [orderB!.id]));

    const [itemB] = await db
      .insert(orderItems)
      .values({
        orderId: orderB!.id,
        zoneId: zoneB!.id,
        quantity: 2,
        unitPrice: 400_000,
        zoneNameSnapshot: "GA B",
      })
      .returning({ id: orderItems.id });
    createdOrderItemIds.push(itemB!.id);

    const insertedTicketsB = await db
      .insert(tickets)
      .values([
        {
          orderItemId: itemB!.id,
          ticketCode: `RPT-TB1-${sfx}`,
          paidAmount: 400_000,
          status: "ACTIVE",
        },
        {
          orderItemId: itemB!.id,
          ticketCode: `RPT-TB2-${sfx}`,
          paidAmount: 400_000,
          status: "ACTIVE",
        },
      ])
      .returning({ id: tickets.id });
    createdTicketIds.push(...insertedTicketsB.map((t) => t.id));

    const [settlementB] = await db
      .insert(settlements)
      .values({
        eventId: eventBId,
        grossRevenue: 800_000,
        totalRefund: 0,
        totalCommission: 80_000,
        netPayable: 720_000,
        status: "CONFIRMED",
        confirmedAt: new Date("2026-12-17T03:00:00.000Z"),
      })
      .returning({ id: settlements.id });
    createdSettlementIds.push(settlementB!.id);

    const [settlementA] = await db
      .insert(settlements)
      .values({
        eventId: eventAId,
        grossRevenue: 1_000_000,
        totalRefund: 500_000,
        totalCommission: 35_000,
        netPayable: 465_000,
        status: "CONFIRMED",
        confirmedAt: new Date("2026-12-16T03:00:00.000Z"),
      })
      .returning({ id: settlements.id });
    createdSettlementIds.push(settlementA!.id);

    const [payoutB] = await db
      .insert(settlementPayouts)
      .values({
        settlementId: settlementB!.id,
        amount: 720_000,
        bankName: "VCB",
        bankAccountNumber: "0123456789",
        accountHolderName: "REPORT ORG B",
        status: "SUCCEEDED",
      })
      .returning({ id: settlementPayouts.id });
    createdPayoutIds.push(payoutB!.id);
  });

  afterAll(async () => {
    const cleanup = async (txOrDb: typeof db) => {
      if (createdPayoutIds.length > 0) {
        await txOrDb.delete(settlementPayouts).where(inArray(settlementPayouts.id, createdPayoutIds));
      }
      if (createdSettlementIds.length > 0) {
        await txOrDb.delete(settlements).where(inArray(settlements.id, createdSettlementIds));
      }
      if (createdRefundIds.length > 0) {
        await txOrDb.delete(refunds).where(inArray(refunds.id, createdRefundIds));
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
      if (createdZoneIds.length > 0) {
        await txOrDb.delete(zones).where(inArray(zones.id, createdZoneIds));
      }
      if (createdEventIds.length > 0) {
        await txOrDb.delete(events).where(inArray(events.id, createdEventIds));
      }
      if (createdRuleIds.length > 0) {
        await txOrDb.delete(commissionRules).where(inArray(commissionRules.id, createdRuleIds));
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

  it("separates COHORT_REVENUE from CASH_FLOW across VN day boundaries", async () => {
    const range = parseVnDateRange("2026-12-10", "2026-12-12");

    const cohort = await runReport({
      type: "COHORT_REVENUE",
      ...range,
      organizationId: orgAId,
    });
    expect(cohort.type).toBe("COHORT_REVENUE");
    if (cohort.type !== "COHORT_REVENUE") return;

    // Order paid at 2026-12-09T18:00Z belongs to VN day 2026-12-10
    // Its customer refund completed on 2026-12-12 reduces D1's cohort net revenue!
    expect(cohort.rows).toEqual([
      {
        date: "2026-12-10",
        paidOrders: 1,
        grossRevenue: 1_000_000,
        completedRefunds: 500_000,
        netRevenue: 500_000,
      },
    ]);
    expect(cohort.summary).toEqual({
      totalPaidOrders: 1,
      totalGrossRevenue: 1_000_000,
      totalCompletedRefunds: 500_000,
      totalNetRevenue: 500_000,
    });

    // Refund completed on 2026-12-12 MUST be excluded when upper bound is 2026-12-10
    const cohortBeforeRefund = await runReport({
      type: "COHORT_REVENUE",
      ...parseVnDateRange("2026-12-10", "2026-12-10"),
      organizationId: orgAId,
    });
    expect(cohortBeforeRefund.type).toBe("COHORT_REVENUE");
    if (cohortBeforeRefund.type === "COHORT_REVENUE") {
      expect(cohortBeforeRefund.rows).toEqual([
        {
          date: "2026-12-10",
          paidOrders: 1,
          grossRevenue: 1_000_000,
          completedRefunds: 0,
          netRevenue: 1_000_000,
        },
      ]);
    }

    const cashFlow = await runReport({
      type: "CASH_FLOW",
      ...range,
      organizationId: orgAId,
    });
    expect(cashFlow.type).toBe("CASH_FLOW");
    if (cashFlow.type !== "CASH_FLOW") return;

    // Ordered DESC: 2026-12-12 outflow separately from 2026-12-10 inflow
    expect(cashFlow.rows).toEqual([
      {
        date: "2026-12-12",
        ticketInflow: 0,
        compensationInflow: 0,
        customerRefundOutflow: 500_000,
        compensationOutflow: 1_000_000,
        netCashFlow: -1_500_000,
      },
      {
        date: "2026-12-10",
        ticketInflow: 1_000_000,
        compensationInflow: 1_000_000,
        customerRefundOutflow: 0,
        compensationOutflow: 0,
        netCashFlow: 2_000_000,
      },
    ]);
    expect(cashFlow.summary).toEqual({
      totalTicketInflow: 1_000_000,
      totalCompensationInflow: 1_000_000,
      totalCustomerRefundOutflow: 500_000,
      totalCompensationOutflow: 1_000_000,
      totalNetCashFlow: 500_000,
    });
  });

  it("computes EVENT_SALES and SETTLEMENT_BALANCE accurately and respects org scoping", async () => {
    const range = parseVnDateRange("2026-12-15", "2026-12-16");

    const eventSalesA = await runReport({
      type: "EVENT_SALES",
      ...range,
      organizationId: orgAId,
    });
    expect(eventSalesA.type).toBe("EVENT_SALES");
    if (eventSalesA.type !== "EVENT_SALES") return;

    expect(eventSalesA.rows).toHaveLength(1);
    expect(eventSalesA.rows[0]).toMatchObject({
      eventId: eventAId,
      organizationName: orgAName,
      paidOrders: 1,
      activeTickets: 0,
      usedTickets: 1,
      refundedTickets: 1,
      grossRevenue: 1_000_000,
      completedRefunds: 500_000,
      commissionAmount: 35_000, // 5% of 500,000 + 10,000 fixed fee
      netRevenue: 465_000,
      settlementStatus: "CONFIRMED",
    });

    const settlementAll = await runReport({
      type: "SETTLEMENT_BALANCE",
      ...range,
      organizationId: null,
    });
    expect(settlementAll.type).toBe("SETTLEMENT_BALANCE");
    if (settlementAll.type !== "SETTLEMENT_BALANCE") return;

    const rowA = settlementAll.rows.find((r) => r.eventId === eventAId);
    const rowB = settlementAll.rows.find((r) => r.eventId === eventBId);
    expect(rowA).toMatchObject({
      organizationName: orgAName,
      grossRevenue: 1_000_000,
      totalRefund: 500_000,
      totalCommission: 35_000,
      netPayable: 465_000,
      paidAmount: 0,
      availableToPay: 465_000,
    });
    expect(rowB).toMatchObject({
      organizationName: orgBName,
      grossRevenue: 800_000,
      totalRefund: 0,
      totalCommission: 80_000,
      netPayable: 720_000,
      paidAmount: 720_000,
      availableToPay: 0,
    });

    const orgList = await listApprovedOrganizationsForReportFilter();
    expect(orgList.some((o) => o.id === orgAId)).toBe(true);
    expect(orgList.some((o) => o.id === orgBId)).toBe(true);
  });
});
