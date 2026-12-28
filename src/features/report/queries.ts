import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  commissionRules,
  events,
  orderItems,
  orders,
  organizations,
  payments,
  refunds,
  settlementPayouts,
  settlements,
  tickets,
} from "@/db/schema";
import { calculateOrderCommission } from "@/lib/money";
import type { ValidatedReportFilter } from "./validators";

export interface ReportOrganizationOption {
  id: string;
  name: string;
}

export interface CohortRevenueRow {
  date: string;
  paidOrders: number;
  grossRevenue: number;
  completedRefunds: number;
  netRevenue: number;
}

export interface CohortRevenueSummary {
  totalPaidOrders: number;
  totalGrossRevenue: number;
  totalCompletedRefunds: number;
  totalNetRevenue: number;
}

export interface CohortRevenueReport {
  type: "COHORT_REVENUE";
  fromDate: string;
  toDate: string;
  rows: CohortRevenueRow[];
  summary: CohortRevenueSummary;
}

export interface CashFlowRow {
  date: string;
  ticketInflow: number;
  compensationInflow: number;
  customerRefundOutflow: number;
  compensationOutflow: number;
  netCashFlow: number;
}

export interface CashFlowSummary {
  totalTicketInflow: number;
  totalCompensationInflow: number;
  totalCustomerRefundOutflow: number;
  totalCompensationOutflow: number;
  totalNetCashFlow: number;
}

export interface CashFlowReport {
  type: "CASH_FLOW";
  fromDate: string;
  toDate: string;
  rows: CashFlowRow[];
  summary: CashFlowSummary;
}

export interface EventSalesRow {
  eventId: string;
  eventTitle: string;
  organizationName: string;
  eventStatus: string;
  endTime: Date;
  paidOrders: number;
  activeTickets: number;
  usedTickets: number;
  refundedTickets: number;
  grossRevenue: number;
  completedRefunds: number;
  commissionAmount: number;
  netRevenue: number;
  settlementStatus: string;
}

export interface EventSalesSummary {
  totalEvents: number;
  totalPaidOrders: number;
  totalActiveTickets: number;
  totalUsedTickets: number;
  totalRefundedTickets: number;
  totalGrossRevenue: number;
  totalCompletedRefunds: number;
  totalCommissionAmount: number;
  totalNetRevenue: number;
}

export interface EventSalesReport {
  type: "EVENT_SALES";
  fromDate: string;
  toDate: string;
  rows: EventSalesRow[];
  summary: EventSalesSummary;
}

export interface SettlementBalanceRow {
  settlementId: string;
  eventId: string;
  eventTitle: string;
  organizationName: string;
  endTime: Date;
  status: string;
  grossRevenue: number;
  totalRefund: number;
  totalCommission: number;
  netPayable: number;
  paidAmount: number;
  availableToPay: number;
  confirmedAt: Date | null;
  paidAt: Date | null;
}

export interface SettlementBalanceSummary {
  totalSettlements: number;
  totalGrossRevenue: number;
  totalRefund: number;
  totalCommission: number;
  totalNetPayable: number;
  totalPaid: number;
  totalAvailableToPay: number;
}

export interface SettlementBalanceReport {
  type: "SETTLEMENT_BALANCE";
  fromDate: string;
  toDate: string;
  rows: SettlementBalanceRow[];
  summary: SettlementBalanceSummary;
}

export type ReportResult =
  | CohortRevenueReport
  | CashFlowReport
  | EventSalesReport
  | SettlementBalanceReport;

export async function listApprovedOrganizationsForReportFilter(): Promise<
  ReportOrganizationOption[]
> {
  return db
    .select({
      id: organizations.id,
      name: organizations.name,
    })
    .from(organizations)
    .where(eq(organizations.status, "APPROVED"))
    .orderBy(asc(organizations.name));
}

async function runCohortRevenueReport(
  filter: ValidatedReportFilter,
): Promise<CohortRevenueReport> {
  const orderDayExpr = sql<string>`to_char((${orders.paidAt} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD')`;
  const refundCohortDayExpr = sql<string>`to_char((${orders.paidAt} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD')`;

  const orderConditions = [
    eq(orders.status, "PAID"),
    gte(orders.paidAt, filter.fromUtc),
    lt(orders.paidAt, filter.toUtc),
  ];
  if (filter.organizationId) {
    orderConditions.push(eq(events.organizationId, filter.organizationId));
  }

  const [orderRows, refundRows] = await Promise.all([
    db
      .select({
        date: orderDayExpr,
        paidOrders: sql<number>`count(*)::int`,
        grossRevenue: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
      })
      .from(orders)
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(and(...orderConditions))
      .groupBy(orderDayExpr),
    db
      .select({
        date: refundCohortDayExpr,
        completedRefunds: sql<string>`coalesce(sum(${refunds.amount}), 0)::text`,
      })
      .from(refunds)
      .innerJoin(orders, eq(refunds.orderId, orders.id))
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(
        and(
          ...orderConditions,
          eq(refunds.purpose, "CUSTOMER_REFUND"),
          eq(refunds.status, "COMPLETED"),
          lt(refunds.processedAt, filter.toUtc),
        ),
      )
      .groupBy(refundCohortDayExpr),
  ]);

  const byDate = new Map<string, CohortRevenueRow>();
  for (const row of orderRows) {
    byDate.set(row.date, {
      date: row.date,
      paidOrders: Number(row.paidOrders),
      grossRevenue: Number(row.grossRevenue),
      completedRefunds: 0,
      netRevenue: Number(row.grossRevenue),
    });
  }
  for (const row of refundRows) {
    const existing = byDate.get(row.date);
    if (!existing) continue;
    const refundTotal = Number(row.completedRefunds);
    existing.completedRefunds = refundTotal;
    existing.netRevenue = existing.grossRevenue - refundTotal;
  }

  const rows = Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
  const summary: CohortRevenueSummary = rows.reduce(
    (acc, r) => ({
      totalPaidOrders: acc.totalPaidOrders + r.paidOrders,
      totalGrossRevenue: acc.totalGrossRevenue + r.grossRevenue,
      totalCompletedRefunds: acc.totalCompletedRefunds + r.completedRefunds,
      totalNetRevenue: acc.totalNetRevenue + r.netRevenue,
    }),
    {
      totalPaidOrders: 0,
      totalGrossRevenue: 0,
      totalCompletedRefunds: 0,
      totalNetRevenue: 0,
    },
  );

  return {
    type: "COHORT_REVENUE",
    fromDate: filter.fromDate,
    toDate: filter.toDate,
    rows,
    summary,
  };
}

async function runCashFlowReport(filter: ValidatedReportFilter): Promise<CashFlowReport> {
  const payDayExpr = sql<string>`to_char((${payments.capturedAt} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD')`;
  const refDayExpr = sql<string>`to_char((${refunds.processedAt} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD')`;

  const paymentConditions = [
    eq(payments.status, "CAPTURED"),
    gte(payments.capturedAt, filter.fromUtc),
    lt(payments.capturedAt, filter.toUtc),
  ];
  const refundConditions = [
    eq(refunds.status, "COMPLETED"),
    gte(refunds.processedAt, filter.fromUtc),
    lt(refunds.processedAt, filter.toUtc),
  ];

  if (filter.organizationId) {
    paymentConditions.push(eq(events.organizationId, filter.organizationId));
    refundConditions.push(eq(events.organizationId, filter.organizationId));
  }

  const [paymentRows, refundRows] = await Promise.all([
    db
      .select({
        date: payDayExpr,
        ticketInflow: sql<string>`coalesce(sum(${payments.amount}) filter (where ${orders.acceptedPaymentId} = ${payments.id}), 0)::text`,
        compensationInflow: sql<string>`coalesce(sum(${payments.amount}) filter (where ${orders.acceptedPaymentId} IS DISTINCT FROM ${payments.id}), 0)::text`,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(and(...paymentConditions))
      .groupBy(payDayExpr),
    db
      .select({
        date: refDayExpr,
        customerRefundOutflow: sql<string>`coalesce(sum(${refunds.amount}) filter (where ${refunds.purpose} = 'CUSTOMER_REFUND'), 0)::text`,
        compensationOutflow: sql<string>`coalesce(sum(${refunds.amount}) filter (where ${refunds.purpose} = 'PAYMENT_COMPENSATION'), 0)::text`,
      })
      .from(refunds)
      .innerJoin(orders, eq(refunds.orderId, orders.id))
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(and(...refundConditions))
      .groupBy(refDayExpr),
  ]);

  const byDate = new Map<string, CashFlowRow>();
  const ensureRow = (date: string): CashFlowRow => {
    const existing = byDate.get(date);
    if (existing) return existing;
    const created: CashFlowRow = {
      date,
      ticketInflow: 0,
      compensationInflow: 0,
      customerRefundOutflow: 0,
      compensationOutflow: 0,
      netCashFlow: 0,
    };
    byDate.set(date, created);
    return created;
  };

  for (const p of paymentRows) {
    const row = ensureRow(p.date);
    row.ticketInflow = Number(p.ticketInflow);
    row.compensationInflow = Number(p.compensationInflow);
  }
  for (const r of refundRows) {
    const row = ensureRow(r.date);
    row.customerRefundOutflow = Number(r.customerRefundOutflow);
    row.compensationOutflow = Number(r.compensationOutflow);
  }

  const rows = Array.from(byDate.values())
    .map((r) => ({
      ...r,
      netCashFlow:
        r.ticketInflow +
        r.compensationInflow -
        r.customerRefundOutflow -
        r.compensationOutflow,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const summary: CashFlowSummary = rows.reduce(
    (acc, r) => ({
      totalTicketInflow: acc.totalTicketInflow + r.ticketInflow,
      totalCompensationInflow: acc.totalCompensationInflow + r.compensationInflow,
      totalCustomerRefundOutflow: acc.totalCustomerRefundOutflow + r.customerRefundOutflow,
      totalCompensationOutflow: acc.totalCompensationOutflow + r.compensationOutflow,
      totalNetCashFlow: acc.totalNetCashFlow + r.netCashFlow,
    }),
    {
      totalTicketInflow: 0,
      totalCompensationInflow: 0,
      totalCustomerRefundOutflow: 0,
      totalCompensationOutflow: 0,
      totalNetCashFlow: 0,
    },
  );

  return {
    type: "CASH_FLOW",
    fromDate: filter.fromDate,
    toDate: filter.toDate,
    rows,
    summary,
  };
}

async function runEventSalesReport(filter: ValidatedReportFilter): Promise<EventSalesReport> {
  const eventConditions = [
    inArray(events.status, ["PUBLISHED", "CANCELLED"]),
    gte(events.endTime, filter.fromUtc),
    lt(events.endTime, filter.toUtc),
  ];
  if (filter.organizationId) {
    eventConditions.push(eq(events.organizationId, filter.organizationId));
  }

  const eventRows = await db
    .select({
      eventId: events.id,
      eventTitle: events.title,
      organizationName: organizations.name,
      eventStatus: events.status,
      endTime: events.endTime,
      ratePercent: commissionRules.ratePercent,
      fixedFee: commissionRules.fixedFee,
      settlementStatus: settlements.status,
      settlementCommission: settlements.totalCommission,
    })
    .from(events)
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .leftJoin(commissionRules, eq(events.commissionRuleId, commissionRules.id))
    .leftJoin(settlements, eq(settlements.eventId, events.id))
    .where(and(...eventConditions))
    .orderBy(desc(events.endTime));

  const eventIds = eventRows.map((e) => e.eventId);

  const ordersByEvent = new Map<string, Array<{ id: string; totalAmount: number }>>();
  const refundByOrder = new Map<string, number>();
  const ticketStatsByEvent = new Map<
    string,
    { activeTickets: number; usedTickets: number; refundedTickets: number }
  >();

  if (eventIds.length > 0) {
    const [paidOrderRows, ticketAggRows] = await Promise.all([
      db
        .select({
          id: orders.id,
          eventId: orders.eventId,
          totalAmount: orders.totalAmount,
        })
        .from(orders)
        .where(and(inArray(orders.eventId, eventIds), eq(orders.status, "PAID"))),
      db
        .select({
          eventId: orders.eventId,
          activeTickets: sql<number>`count(*) filter (where ${tickets.status} = 'ACTIVE')::int`,
          usedTickets: sql<number>`count(*) filter (where ${tickets.status} = 'USED')::int`,
          refundedTickets: sql<number>`count(*) filter (where ${tickets.status} = 'REFUNDED')::int`,
        })
        .from(tickets)
        .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(and(inArray(orders.eventId, eventIds), eq(orders.status, "PAID")))
        .groupBy(orders.eventId),
    ]);

    const paidOrderIds: string[] = [];
    for (const o of paidOrderRows) {
      paidOrderIds.push(o.id);
      const list = ordersByEvent.get(o.eventId) ?? [];
      list.push({ id: o.id, totalAmount: Number(o.totalAmount) });
      ordersByEvent.set(o.eventId, list);
    }

    for (const t of ticketAggRows) {
      ticketStatsByEvent.set(t.eventId, {
        activeTickets: Number(t.activeTickets),
        usedTickets: Number(t.usedTickets),
        refundedTickets: Number(t.refundedTickets),
      });
    }

    if (paidOrderIds.length > 0) {
      const orderRefundRows = await db
        .select({
          orderId: refunds.orderId,
          completedRefund: sql<string>`coalesce(sum(${refunds.amount}), 0)::text`,
        })
        .from(refunds)
        .where(
          and(
            inArray(refunds.orderId, paidOrderIds),
            eq(refunds.purpose, "CUSTOMER_REFUND"),
            eq(refunds.status, "COMPLETED"),
          ),
        )
        .groupBy(refunds.orderId);

      for (const r of orderRefundRows) {
        refundByOrder.set(r.orderId, Number(r.completedRefund));
      }
    }
  }

  const rows: EventSalesRow[] = eventRows.map((ev) => {
    const evOrders = ordersByEvent.get(ev.eventId) ?? [];
    const ticketStats = ticketStatsByEvent.get(ev.eventId) ?? {
      activeTickets: 0,
      usedTickets: 0,
      refundedTickets: 0,
    };

    const ratePercent = ev.ratePercent != null ? Number(ev.ratePercent) : 0;
    const fixedFee = ev.fixedFee != null ? Number(ev.fixedFee) : 0;

    let grossRevenue = 0;
    let completedRefunds = 0;
    let calculatedCommission = 0;

    for (const o of evOrders) {
      const orderRefund = refundByOrder.get(o.id) ?? 0;
      grossRevenue += o.totalAmount;
      completedRefunds += orderRefund;
      const { commission } = calculateOrderCommission({
        ticketRevenue: o.totalAmount,
        completedRefund: orderRefund,
        ratePercent,
        fixedFee,
      });
      calculatedCommission += commission;
    }

    const isSettled =
      ev.settlementStatus === "CONFIRMED" || ev.settlementStatus === "PAID";
    const commissionAmount =
      isSettled && ev.settlementCommission != null
        ? Number(ev.settlementCommission)
        : calculatedCommission;

    const netRevenue = grossRevenue - completedRefunds - commissionAmount;

    return {
      eventId: ev.eventId,
      eventTitle: ev.eventTitle,
      organizationName: ev.organizationName,
      eventStatus: ev.eventStatus,
      endTime: ev.endTime,
      paidOrders: evOrders.length,
      activeTickets: ticketStats.activeTickets,
      usedTickets: ticketStats.usedTickets,
      refundedTickets: ticketStats.refundedTickets,
      grossRevenue,
      completedRefunds,
      commissionAmount,
      netRevenue,
      settlementStatus: ev.settlementStatus ?? "UNSETTLED",
    };
  });

  const summary: EventSalesSummary = rows.reduce(
    (acc, r) => ({
      totalEvents: acc.totalEvents + 1,
      totalPaidOrders: acc.totalPaidOrders + r.paidOrders,
      totalActiveTickets: acc.totalActiveTickets + r.activeTickets,
      totalUsedTickets: acc.totalUsedTickets + r.usedTickets,
      totalRefundedTickets: acc.totalRefundedTickets + r.refundedTickets,
      totalGrossRevenue: acc.totalGrossRevenue + r.grossRevenue,
      totalCompletedRefunds: acc.totalCompletedRefunds + r.completedRefunds,
      totalCommissionAmount: acc.totalCommissionAmount + r.commissionAmount,
      totalNetRevenue: acc.totalNetRevenue + r.netRevenue,
    }),
    {
      totalEvents: 0,
      totalPaidOrders: 0,
      totalActiveTickets: 0,
      totalUsedTickets: 0,
      totalRefundedTickets: 0,
      totalGrossRevenue: 0,
      totalCompletedRefunds: 0,
      totalCommissionAmount: 0,
      totalNetRevenue: 0,
    },
  );

  return {
    type: "EVENT_SALES",
    fromDate: filter.fromDate,
    toDate: filter.toDate,
    rows,
    summary,
  };
}

async function runSettlementBalanceReport(
  filter: ValidatedReportFilter,
): Promise<SettlementBalanceReport> {
  const conditions = [
    gte(events.endTime, filter.fromUtc),
    lt(events.endTime, filter.toUtc),
  ];
  if (filter.organizationId) {
    conditions.push(eq(events.organizationId, filter.organizationId));
  }

  const rawRows = await db
    .select({
      settlementId: settlements.id,
      eventId: events.id,
      eventTitle: events.title,
      organizationName: organizations.name,
      endTime: events.endTime,
      status: settlements.status,
      grossRevenue: settlements.grossRevenue,
      totalRefund: settlements.totalRefund,
      totalCommission: settlements.totalCommission,
      netPayable: settlements.netPayable,
      paidAmount: sql<string>`coalesce(${settlementPayouts.amount}, 0)::text`,
      confirmedAt: settlements.confirmedAt,
      paidAt: settlements.paidAt,
    })
    .from(settlements)
    .innerJoin(events, eq(settlements.eventId, events.id))
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .leftJoin(
      settlementPayouts,
      and(
        eq(settlementPayouts.settlementId, settlements.id),
        eq(settlementPayouts.status, "SUCCEEDED"),
      ),
    )
    .where(and(...conditions))
    .orderBy(desc(events.endTime));

  const rows: SettlementBalanceRow[] = rawRows.map((row) => {
    const netPayable = Number(row.netPayable);
    const paidAmount = Number(row.paidAmount);
    return {
      settlementId: row.settlementId,
      eventId: row.eventId,
      eventTitle: row.eventTitle,
      organizationName: row.organizationName,
      endTime: row.endTime,
      status: row.status,
      grossRevenue: Number(row.grossRevenue),
      totalRefund: Number(row.totalRefund),
      totalCommission: Number(row.totalCommission),
      netPayable,
      paidAmount,
      availableToPay: netPayable - paidAmount,
      confirmedAt: row.confirmedAt,
      paidAt: row.paidAt,
    };
  });

  const summary: SettlementBalanceSummary = rows.reduce(
    (acc, r) => ({
      totalSettlements: acc.totalSettlements + 1,
      totalGrossRevenue: acc.totalGrossRevenue + r.grossRevenue,
      totalRefund: acc.totalRefund + r.totalRefund,
      totalCommission: acc.totalCommission + r.totalCommission,
      totalNetPayable: acc.totalNetPayable + r.netPayable,
      totalPaid: acc.totalPaid + r.paidAmount,
      totalAvailableToPay: acc.totalAvailableToPay + r.availableToPay,
    }),
    {
      totalSettlements: 0,
      totalGrossRevenue: 0,
      totalRefund: 0,
      totalCommission: 0,
      totalNetPayable: 0,
      totalPaid: 0,
      totalAvailableToPay: 0,
    },
  );

  return {
    type: "SETTLEMENT_BALANCE",
    fromDate: filter.fromDate,
    toDate: filter.toDate,
    rows,
    summary,
  };
}

export async function runReport(filter: ValidatedReportFilter): Promise<ReportResult> {
  switch (filter.type) {
    case "COHORT_REVENUE":
      return runCohortRevenueReport(filter);
    case "CASH_FLOW":
      return runCashFlowReport(filter);
    case "EVENT_SALES":
      return runEventSalesReport(filter);
    case "SETTLEMENT_BALANCE":
      return runSettlementBalanceReport(filter);
  }
}
