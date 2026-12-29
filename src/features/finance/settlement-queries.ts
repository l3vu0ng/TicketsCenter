import { and, asc, desc, eq, inArray, isNotNull, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  commissionRules,
  events,
  orders,
  organizations,
  payments,
  refunds,
  settlementOrderSnapshots,
  settlementPayouts,
  settlements,
} from "@/db/schema";
import {
  buildSettlementBlockers,
  maskBankAccountNumber,
} from "./settlement-service";
import { type SettlementBlocker, uuidSchema } from "./validators";

export type SettlementStatus = "DRAFT" | "CONFIRMED" | "PAID";
export type SettlementStatusFilter = "ALL" | SettlementStatus;

export interface SettlementSnapshotRow {
  id: string;
  orderId: string;
  orderCode: string;
  orderPaidAt: Date | null;
  grossAmount: number;
  refundAmount: number;
  commissionAmount: number;
  netAmount: number;
}

export interface SettlementPayoutRow {
  id: string;
  amount: number;
  bankName: string;
  bankAccountMasked: string;
  accountHolderName: string;
  note: string | null;
  status: string;
  providerReference: string | null;
  processedAt: Date;
}

export interface SettlementWorkbenchItem {
  id: string;
  eventId: string;
  eventTitle: string;
  eventStatus: string;
  eventEndTime: Date;
  organizationId: string;
  organizationName: string;
  ratePercent: number | null;
  fixedFee: number | null;
  grossRevenue: number;
  totalRefund: number;
  totalCommission: number;
  netPayable: number;
  status: SettlementStatus;
  confirmedAt: Date | null;
  paidAt: Date | null;
  updatedAt: Date;
  snapshots: SettlementSnapshotRow[];
  payout: SettlementPayoutRow | null;
  blockers: SettlementBlocker[];
}

export interface UnsettledEventItem {
  eventId: string;
  title: string;
  status: string;
  endTime: Date;
  organizationId: string;
  organizationName: string;
  ratePercent: number;
  fixedFee: number;
}

export interface SettlementOrgOption {
  id: string;
  name: string;
}

export interface SettlementStatusCounts {
  ALL: number;
  DRAFT: number;
  CONFIRMED: number;
  PAID: number;
}

export interface SettlementWorkbenchData {
  settlements: SettlementWorkbenchItem[];
  counts: SettlementStatusCounts;
  unsettledEvents: UnsettledEventItem[];
  organizations: SettlementOrgOption[];
}

export async function getSettlementWorkbenchData(
  options?: {
    status?: SettlementStatusFilter;
    organizationId?: string | null;
  },
  now: Date = new Date(),
): Promise<SettlementWorkbenchData> {
  const statusFilter: SettlementStatusFilter = options?.status ?? "ALL";
  const rawOrgId = options?.organizationId?.trim() ?? "";
  let filterOrgId: string | null = null;

  if (rawOrgId !== "") {
    const parsed = uuidSchema.safeParse(rawOrgId);
    if (!parsed.success) {
      return {
        settlements: [],
        counts: { ALL: 0, DRAFT: 0, CONFIRMED: 0, PAID: 0 },
        unsettledEvents: [],
        organizations: [],
      };
    }
    filterOrgId = parsed.data;
  }

  const baseSettlementQuery = db
    .select({
      id: settlements.id,
      eventId: settlements.eventId,
      eventTitle: events.title,
      eventStatus: events.status,
      eventEndTime: events.endTime,
      organizationId: organizations.id,
      organizationName: organizations.name,
      ratePercent: commissionRules.ratePercent,
      fixedFee: commissionRules.fixedFee,
      grossRevenue: settlements.grossRevenue,
      totalRefund: settlements.totalRefund,
      totalCommission: settlements.totalCommission,
      netPayable: settlements.netPayable,
      status: settlements.status,
      confirmedAt: settlements.confirmedAt,
      paidAt: settlements.paidAt,
      updatedAt: settlements.updatedAt,
      payoutId: settlementPayouts.id,
      payoutAmount: settlementPayouts.amount,
      payoutBankName: settlementPayouts.bankName,
      payoutBankAccountNumber: settlementPayouts.bankAccountNumber,
      payoutAccountHolderName: settlementPayouts.accountHolderName,
      payoutNote: settlementPayouts.note,
      payoutStatus: settlementPayouts.status,
      payoutProviderReference: settlementPayouts.providerReference,
      payoutProcessedAt: settlementPayouts.processedAt,
    })
    .from(settlements)
    .innerJoin(events, eq(settlements.eventId, events.id))
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .leftJoin(commissionRules, eq(events.commissionRuleId, commissionRules.id))
    .leftJoin(settlementPayouts, eq(settlementPayouts.settlementId, settlements.id));

  const unsettledConditions = [
    inArray(events.status, ["PUBLISHED", "CANCELLED"]),
    isNotNull(events.commissionRuleId),
    sql`NOT EXISTS (SELECT 1 FROM ${settlements} WHERE ${settlements.eventId} = ${events.id})`,
  ];
  if (filterOrgId) {
    unsettledConditions.push(eq(events.organizationId, filterOrgId));
  }

  const [allSettlementRows, unsettledRows, orgRows] = await Promise.all([
    filterOrgId
      ? baseSettlementQuery
          .where(eq(events.organizationId, filterOrgId))
          .orderBy(desc(events.endTime), desc(settlements.updatedAt))
      : baseSettlementQuery.orderBy(desc(events.endTime), desc(settlements.updatedAt)),
    db
      .select({
        eventId: events.id,
        title: events.title,
        status: events.status,
        endTime: events.endTime,
        organizationId: organizations.id,
        organizationName: organizations.name,
        ratePercent: commissionRules.ratePercent,
        fixedFee: commissionRules.fixedFee,
      })
      .from(events)
      .innerJoin(organizations, eq(events.organizationId, organizations.id))
      .innerJoin(commissionRules, eq(events.commissionRuleId, commissionRules.id))
      .where(and(...unsettledConditions))
      .orderBy(desc(events.endTime)),
    db
      .select({
        id: organizations.id,
        name: organizations.name,
      })
      .from(organizations)
      .where(
        or(
          sql`EXISTS (
            SELECT 1 FROM ${events}
            WHERE ${events.organizationId} = ${organizations.id}
              AND ${events.status} IN ('PUBLISHED', 'CANCELLED')
          )`,
          sql`EXISTS (
            SELECT 1 FROM ${settlements}
            INNER JOIN ${events} ON ${settlements.eventId} = ${events.id}
            WHERE ${events.organizationId} = ${organizations.id}
          )`,
        ),
      )
      .orderBy(asc(organizations.name)),
  ]);

  const counts: SettlementStatusCounts = {
    ALL: allSettlementRows.length,
    DRAFT: 0,
    CONFIRMED: 0,
    PAID: 0,
  };
  for (const row of allSettlementRows) {
    if (row.status === "DRAFT") counts.DRAFT += 1;
    else if (row.status === "CONFIRMED") counts.CONFIRMED += 1;
    else if (row.status === "PAID") counts.PAID += 1;
  }

  const filteredRows =
    statusFilter === "ALL"
      ? allSettlementRows
      : allSettlementRows.filter((row) => row.status === statusFilter);

  const filteredSettlementIds = filteredRows.map((r) => r.id);
  const draftEventIds = Array.from(
    new Set(filteredRows.filter((r) => r.status === "DRAFT").map((r) => r.eventId)),
  );

  const snapshotRowsPromise =
    filteredSettlementIds.length > 0
      ? db
          .select({
            id: settlementOrderSnapshots.id,
            settlementId: settlementOrderSnapshots.settlementId,
            orderId: settlementOrderSnapshots.orderId,
            orderCode: orders.orderCode,
            orderPaidAt: orders.paidAt,
            grossAmount: settlementOrderSnapshots.grossAmount,
            refundAmount: settlementOrderSnapshots.refundAmount,
            commissionAmount: settlementOrderSnapshots.commissionAmount,
            netAmount: settlementOrderSnapshots.netAmount,
          })
          .from(settlementOrderSnapshots)
          .innerJoin(orders, eq(settlementOrderSnapshots.orderId, orders.id))
          .where(inArray(settlementOrderSnapshots.settlementId, filteredSettlementIds))
          .orderBy(asc(orders.paidAt), asc(orders.id))
      : Promise.resolve([]);

  const pendingOrdersPromise =
    draftEventIds.length > 0
      ? db
          .select({
            eventId: orders.eventId,
            count: sql<number>`COUNT(*)::int`,
          })
          .from(orders)
          .where(
            and(
              inArray(orders.eventId, draftEventIds),
              eq(orders.status, "PENDING_PAYMENT"),
            ),
          )
          .groupBy(orders.eventId)
      : Promise.resolve([]);

  const openPaymentsPromise =
    draftEventIds.length > 0
      ? db
          .select({
            eventId: orders.eventId,
            count: sql<number>`COUNT(*)::int`,
          })
          .from(payments)
          .innerJoin(orders, eq(payments.orderId, orders.id))
          .where(
            and(
              inArray(orders.eventId, draftEventIds),
              inArray(payments.status, ["PENDING", "UNKNOWN"]),
            ),
          )
          .groupBy(orders.eventId)
      : Promise.resolve([]);

  const openRefundsPromise =
    draftEventIds.length > 0
      ? db
          .select({
            eventId: orders.eventId,
            count: sql<number>`COUNT(*)::int`,
          })
          .from(refunds)
          .innerJoin(orders, eq(refunds.orderId, orders.id))
          .where(
            and(
              inArray(orders.eventId, draftEventIds),
              notInArray(refunds.status, ["COMPLETED", "REJECTED"]),
            ),
          )
          .groupBy(orders.eventId)
      : Promise.resolve([]);

  const [snapshotRows, pendingOrdersRows, openPaymentsRows, openRefundsRows] =
    await Promise.all([
      snapshotRowsPromise,
      pendingOrdersPromise,
      openPaymentsPromise,
      openRefundsPromise,
    ]);

  const snapshotsBySettlement = new Map<string, SettlementSnapshotRow[]>();
  for (const snap of snapshotRows) {
    const list = snapshotsBySettlement.get(snap.settlementId) ?? [];
    list.push({
      id: snap.id,
      orderId: snap.orderId,
      orderCode: snap.orderCode,
      orderPaidAt: snap.orderPaidAt,
      grossAmount: Number(snap.grossAmount),
      refundAmount: Number(snap.refundAmount),
      commissionAmount: Number(snap.commissionAmount),
      netAmount: Number(snap.netAmount),
    });
    snapshotsBySettlement.set(snap.settlementId, list);
  }

  const pendingOrdersByEvent = new Map(pendingOrdersRows.map((r) => [r.eventId, r.count]));
  const openPaymentsByEvent = new Map(openPaymentsRows.map((r) => [r.eventId, r.count]));
  const openRefundsByEvent = new Map(openRefundsRows.map((r) => [r.eventId, r.count]));

  const items: SettlementWorkbenchItem[] = filteredRows.map((row) => {
    const status = row.status as SettlementStatus;
    const blockers =
      status === "DRAFT"
        ? buildSettlementBlockers({
            eventEndTime: row.eventEndTime,
            now,
            pendingOrdersCount: pendingOrdersByEvent.get(row.eventId) ?? 0,
            openPaymentsCount: openPaymentsByEvent.get(row.eventId) ?? 0,
            openRefundsCount: openRefundsByEvent.get(row.eventId) ?? 0,
          })
        : [];

    const payout: SettlementPayoutRow | null = row.payoutId
      ? {
          id: row.payoutId,
          amount: Number(row.payoutAmount ?? 0),
          bankName: row.payoutBankName ?? "",
          bankAccountMasked: maskBankAccountNumber(row.payoutBankAccountNumber ?? ""),
          accountHolderName: row.payoutAccountHolderName ?? "",
          note: row.payoutNote ?? null,
          status: row.payoutStatus ?? "SUCCEEDED",
          providerReference: row.payoutProviderReference ?? null,
          processedAt: row.payoutProcessedAt ?? row.paidAt ?? row.updatedAt,
        }
      : null;

    return {
      id: row.id,
      eventId: row.eventId,
      eventTitle: row.eventTitle,
      eventStatus: row.eventStatus,
      eventEndTime: row.eventEndTime,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      ratePercent: row.ratePercent !== null ? Number(row.ratePercent) : null,
      fixedFee: row.fixedFee !== null ? Number(row.fixedFee) : null,
      grossRevenue: Number(row.grossRevenue),
      totalRefund: Number(row.totalRefund),
      totalCommission: Number(row.totalCommission),
      netPayable: Number(row.netPayable),
      status,
      confirmedAt: row.confirmedAt,
      paidAt: row.paidAt,
      updatedAt: row.updatedAt,
      snapshots: snapshotsBySettlement.get(row.id) ?? [],
      payout,
      blockers,
    };
  });

  return {
    settlements: items,
    counts,
    unsettledEvents: unsettledRows.map((row) => ({
      eventId: row.eventId,
      title: row.title,
      status: row.status,
      endTime: row.endTime,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      ratePercent: Number(row.ratePercent),
      fixedFee: Number(row.fixedFee),
    })),
    organizations: orgRows,
  };
}
