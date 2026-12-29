import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, type Database } from "@/db";
import {
  commissionRules,
  events,
  orders,
  payments,
  refunds,
  settlementOrderSnapshots,
  settlementPayouts,
  settlements,
} from "@/db/schema";
import { appendAuditLog } from "@/lib/audit";
import { calculateOrderCommission } from "@/lib/money";
import {
  FinanceServiceError,
  type SettlementBlocker,
  uuidSchema,
} from "./validators";

type DbClient = Pick<Database, "select">;
type TxClient = Parameters<Parameters<Database["transaction"]>[0]>[0];

const SNAPSHOT_INSERT_BATCH_SIZE = 500;

export interface RecalculateSettlementResult {
  settlementId: string;
  eventId: string;
  status: "DRAFT";
  orderCount: number;
  grossRevenue: number;
  totalRefund: number;
  totalCommission: number;
  netPayable: number;
}

export interface ConfirmSettlementResult {
  settlementId: string;
  status: "CONFIRMED" | "PAID";
  orderCount: number;
  grossRevenue: number;
  totalRefund: number;
  totalCommission: number;
  netPayable: number;
  confirmedAt: Date;
  paidAt: Date | null;
}

export interface ExecutePayoutResult {
  settlementId: string;
  payoutId: string;
  amount: number;
  providerReference: string;
  paidAt: Date;
}

export function maskBankAccountNumber(raw: string): string {
  const compact = raw.replace(/[\s-]+/g, "");
  if (compact.length <= 4) return "****";
  return `****${compact.slice(-4)}`;
}

export function buildSettlementBlockers(params: {
  eventEndTime: Date;
  now: Date;
  pendingOrdersCount: number;
  openPaymentsCount: number;
  openRefundsCount: number;
}): SettlementBlocker[] {
  const blockers: SettlementBlocker[] = [];

  if (params.now.getTime() < params.eventEndTime.getTime()) {
    blockers.push({
      code: "EVENT_NOT_ENDED",
      message: "Sự kiện chưa kết thúc — chỉ có thể chốt quyết toán sau giờ kết thúc sự kiện.",
    });
  }

  const openOrdersAndPayments = params.pendingOrdersCount + params.openPaymentsCount;
  if (openOrdersAndPayments > 0) {
    blockers.push({
      code: "OPEN_ORDERS_OR_PAYMENTS",
      count: openOrdersAndPayments,
      message: "Còn đơn hàng chờ thanh toán hoặc giao dịch đang chờ xác minh.",
    });
  }

  if (params.openRefundsCount > 0) {
    blockers.push({
      code: "OPEN_REFUNDS",
      count: params.openRefundsCount,
      message:
        "Còn yêu cầu hoàn tiền chưa xử lý xong (chưa ở trạng thái Hoàn tất hoặc Từ chối).",
    });
  }

  return blockers;
}

function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === "string") return record.code;
  if (typeof record.cause?.code === "string") return record.cause.code;
  return undefined;
}

export function isPgSerializationFailure(err: unknown): boolean {
  return getPgErrorCode(err) === "40001";
}

function isPgPayoutUniqueViolation(err: unknown): boolean {
  if (getPgErrorCode(err) !== "23505") return false;
  if (!err || typeof err !== "object") return false;
  const record = err as {
    constraint_name?: unknown;
    constraint?: unknown;
    cause?: {
      constraint_name?: unknown;
      constraint?: unknown;
    };
  };

  const constraint =
    record.constraint_name ??
    record.constraint ??
    record.cause?.constraint_name ??
    record.cause?.constraint;

  if (typeof constraint === "string") {
    return constraint.includes("settlement_payouts") || constraint.includes("settlement_id");
  }
  return true;
}

export async function evaluateSettlementBlockers(
  txOrDb: DbClient,
  eventId: string,
  eventEndTime: Date,
  now: Date = new Date(),
): Promise<SettlementBlocker[]> {
  // Run sequentially to remain 100% safe when txOrDb is a Drizzle transaction client.
  const [pendingOrdersRow] = await txOrDb
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(orders)
    .where(and(eq(orders.eventId, eventId), eq(orders.status, "PENDING_PAYMENT")));

  const [openPaymentsRow] = await txOrDb
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(payments)
    .innerJoin(orders, eq(payments.orderId, orders.id))
    .where(and(eq(orders.eventId, eventId), inArray(payments.status, ["PENDING", "UNKNOWN"])));

  const [openRefundsRow] = await txOrDb
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(refunds)
    .innerJoin(orders, eq(refunds.orderId, orders.id))
    .where(
      and(
        eq(orders.eventId, eventId),
        notInArray(refunds.status, ["COMPLETED", "REJECTED"]),
      ),
    );

  return buildSettlementBlockers({
    eventEndTime,
    now,
    pendingOrdersCount: pendingOrdersRow?.count ?? 0,
    openPaymentsCount: openPaymentsRow?.count ?? 0,
    openRefundsCount: openRefundsRow?.count ?? 0,
  });
}

async function computeAndPersistSnapshots(
  tx: TxClient,
  params: {
    settlementId: string;
    eventId: string;
    ratePercent: number;
    fixedFee: number;
    now: Date;
  },
): Promise<{
  grossRevenue: number;
  totalRefund: number;
  totalCommission: number;
  netPayable: number;
  orderCount: number;
}> {
  const paidOrders = await tx
    .select({
      id: orders.id,
      totalAmount: orders.totalAmount,
    })
    .from(orders)
    .where(and(eq(orders.eventId, params.eventId), eq(orders.status, "PAID")))
    .orderBy(asc(orders.paidAt), asc(orders.createdAt), asc(orders.id));

  const refundRows = await tx
    .select({
      orderId: refunds.orderId,
      refunded: sql<string>`COALESCE(SUM(${refunds.amount}), 0)::text`,
    })
    .from(refunds)
    .innerJoin(orders, eq(refunds.orderId, orders.id))
    .where(
      and(
        eq(orders.eventId, params.eventId),
        eq(orders.status, "PAID"),
        eq(refunds.purpose, "CUSTOMER_REFUND"),
        eq(refunds.status, "COMPLETED"),
      ),
    )
    .groupBy(refunds.orderId);

  const refundByOrder = new Map<string, number>();
  for (const row of refundRows) {
    refundByOrder.set(row.orderId, Number(row.refunded));
  }

  let grossRevenue = 0;
  let totalRefund = 0;
  let totalCommission = 0;
  let netPayable = 0;

  const snapshotValues: Array<{
    settlementId: string;
    orderId: string;
    grossAmount: number;
    refundAmount: number;
    commissionAmount: number;
    netAmount: number;
    createdAt: Date;
  }> = [];

  for (const order of paidOrders) {
    const grossAmount = Number(order.totalAmount);
    const rawRefund = refundByOrder.get(order.id) ?? 0;
    const refundAmount = Math.min(grossAmount, Math.max(0, rawRefund));

    const { commission, net } = calculateOrderCommission({
      ticketRevenue: grossAmount,
      completedRefund: refundAmount,
      ratePercent: params.ratePercent,
      fixedFee: params.fixedFee,
    });

    grossRevenue += grossAmount;
    totalRefund += refundAmount;
    totalCommission += commission;
    netPayable += net;

    snapshotValues.push({
      settlementId: params.settlementId,
      orderId: order.id,
      grossAmount,
      refundAmount,
      commissionAmount: commission,
      netAmount: net,
      createdAt: params.now,
    });
  }

  await tx
    .delete(settlementOrderSnapshots)
    .where(eq(settlementOrderSnapshots.settlementId, params.settlementId));

  for (let i = 0; i < snapshotValues.length; i += SNAPSHOT_INSERT_BATCH_SIZE) {
    const chunk = snapshotValues.slice(i, i + SNAPSHOT_INSERT_BATCH_SIZE);
    await tx.insert(settlementOrderSnapshots).values(chunk);
  }

  await tx
    .update(settlements)
    .set({
      grossRevenue,
      totalRefund,
      totalCommission,
      netPayable,
      updatedAt: params.now,
    })
    .where(eq(settlements.id, params.settlementId));

  return {
    grossRevenue,
    totalRefund,
    totalCommission,
    netPayable,
    orderCount: paidOrders.length,
  };
}

export async function recalculateSettlementForEvent(
  adminId: string,
  eventId: string,
  now: Date = new Date(),
): Promise<RecalculateSettlementResult> {
  if (!uuidSchema.safeParse(eventId).success) {
    throw new FinanceServiceError("VALIDATION_ERROR", "Mã sự kiện không hợp lệ.");
  }

  return db.transaction(async (tx) => {
    // Canonical lock order: events -> ... -> settlements
    const [eventRow] = await tx
      .select({
        id: events.id,
        status: events.status,
        commissionRuleId: events.commissionRuleId,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .for("share");

    if (!eventRow) {
      throw new FinanceServiceError("EVENT_NOT_FOUND", "Không tìm thấy sự kiện.");
    }
    if (eventRow.status !== "PUBLISHED" && eventRow.status !== "CANCELLED") {
      throw new FinanceServiceError(
        "VALIDATION_ERROR",
        "Chỉ có thể quyết toán sự kiện đã xuất bản hoặc đã hủy.",
      );
    }
    if (!eventRow.commissionRuleId) {
      throw new FinanceServiceError(
        "RULE_NOT_FOUND",
        "Sự kiện chưa được gán chính sách hoa hồng.",
      );
    }

    const [ruleRow] = await tx
      .select({
        id: commissionRules.id,
        ratePercent: commissionRules.ratePercent,
        fixedFee: commissionRules.fixedFee,
      })
      .from(commissionRules)
      .where(eq(commissionRules.id, eventRow.commissionRuleId))
      .limit(1);

    if (!ruleRow) {
      throw new FinanceServiceError("RULE_NOT_FOUND", "Không tìm thấy chính sách hoa hồng của sự kiện.");
    }

    let [settlementRow] = await tx
      .select()
      .from(settlements)
      .where(eq(settlements.eventId, eventId))
      .for("update");

    if (!settlementRow) {
      const [inserted] = await tx
        .insert(settlements)
        .values({
          eventId,
          grossRevenue: 0,
          totalRefund: 0,
          totalCommission: 0,
          netPayable: 0,
          status: "DRAFT",
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: settlements.eventId })
        .returning();

      if (inserted) {
        settlementRow = inserted;
      } else {
        const [refetched] = await tx
          .select()
          .from(settlements)
          .where(eq(settlements.eventId, eventId))
          .for("update");
        settlementRow = refetched;
      }
    }

    if (!settlementRow) {
      throw new FinanceServiceError("SETTLEMENT_NOT_FOUND", "Không thể khởi tạo bảng kê quyết toán.");
    }
    if (settlementRow.status !== "DRAFT") {
      throw new FinanceServiceError(
        "SETTLEMENT_NOT_DRAFT",
        "Chỉ có thể tính lại bảng kê quyết toán ở trạng thái Bản nháp.",
      );
    }

    const totals = await computeAndPersistSnapshots(tx, {
      settlementId: settlementRow.id,
      eventId,
      ratePercent: Number(ruleRow.ratePercent),
      fixedFee: Number(ruleRow.fixedFee),
      now,
    });

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "SETTLEMENT_RECALCULATED",
      entityType: "SETTLEMENT",
      entityId: settlementRow.id,
      metadata: {
        eventId,
        orderCount: totals.orderCount,
        grossRevenue: totals.grossRevenue,
        totalRefund: totals.totalRefund,
        totalCommission: totals.totalCommission,
        netPayable: totals.netPayable,
      },
    });

    return {
      settlementId: settlementRow.id,
      eventId,
      status: "DRAFT",
      ...totals,
    };
  });
}

export async function confirmSettlement(
  adminId: string,
  settlementId: string,
  now: Date = new Date(),
): Promise<ConfirmSettlementResult> {
  if (!uuidSchema.safeParse(settlementId).success) {
    throw new FinanceServiceError("VALIDATION_ERROR", "Mã bảng kê quyết toán không hợp lệ.");
  }

  try {
    return await db.transaction(
      async (tx) => {
        // Read eventId without locking settlements first to preserve canonical lock order: events -> settlements
        const [lookupRow] = await tx
          .select({ id: settlements.id, eventId: settlements.eventId })
          .from(settlements)
          .where(eq(settlements.id, settlementId))
          .limit(1);

        if (!lookupRow) {
          throw new FinanceServiceError("SETTLEMENT_NOT_FOUND", "Không tìm thấy bảng kê quyết toán.");
        }

        const [eventRow] = await tx
          .select({
            id: events.id,
            status: events.status,
            endTime: events.endTime,
            commissionRuleId: events.commissionRuleId,
          })
          .from(events)
          .where(eq(events.id, lookupRow.eventId))
          .for("share");

        if (!eventRow) {
          throw new FinanceServiceError("EVENT_NOT_FOUND", "Không tìm thấy sự kiện.");
        }
        if (eventRow.status !== "PUBLISHED" && eventRow.status !== "CANCELLED") {
          throw new FinanceServiceError(
            "VALIDATION_ERROR",
            "Chỉ có thể quyết toán sự kiện đã xuất bản hoặc đã hủy.",
          );
        }
        if (!eventRow.commissionRuleId) {
          throw new FinanceServiceError(
            "RULE_NOT_FOUND",
            "Sự kiện chưa được gán chính sách hoa hồng.",
          );
        }

        const [settlementRow] = await tx
          .select()
          .from(settlements)
          .where(eq(settlements.id, settlementId))
          .for("update");

        if (!settlementRow || settlementRow.eventId !== eventRow.id) {
          throw new FinanceServiceError("SETTLEMENT_NOT_FOUND", "Không tìm thấy bảng kê quyết toán.");
        }
        if (settlementRow.status !== "DRAFT") {
          throw new FinanceServiceError(
            "SETTLEMENT_NOT_DRAFT",
            "Chỉ có thể chốt bảng kê quyết toán ở trạng thái Bản nháp.",
          );
        }

        const [ruleRow] = await tx
          .select({
            id: commissionRules.id,
            ratePercent: commissionRules.ratePercent,
            fixedFee: commissionRules.fixedFee,
          })
          .from(commissionRules)
          .where(eq(commissionRules.id, eventRow.commissionRuleId))
          .limit(1);

        if (!ruleRow) {
          throw new FinanceServiceError("RULE_NOT_FOUND", "Không tìm thấy chính sách hoa hồng của sự kiện.");
        }

        // Evaluate blockers first under the same REPEATABLE READ MVCC snapshot so blocked
        // settlements fast-fail without rewriting snapshots, and orders/refunds stay consistent.
        const blockers = await evaluateSettlementBlockers(tx, eventRow.id, eventRow.endTime, now);
        if (blockers.length > 0) {
          throw new FinanceServiceError(
            "SETTLEMENT_BLOCKED",
            blockers.map((b) => b.message).join(" "),
            blockers,
          );
        }

        const totals = await computeAndPersistSnapshots(tx, {
          settlementId: settlementRow.id,
          eventId: eventRow.id,
          ratePercent: Number(ruleRow.ratePercent),
          fixedFee: Number(ruleRow.fixedFee),
          now,
        });

        const autoPaidZeroNet = totals.netPayable === 0;
        const nextStatus: "CONFIRMED" | "PAID" = autoPaidZeroNet ? "PAID" : "CONFIRMED";
        const confirmedAt = now;
        const paidAt = autoPaidZeroNet ? now : null;

        await tx
          .update(settlements)
          .set({
            status: nextStatus,
            confirmedAt,
            paidAt,
            updatedAt: now,
          })
          .where(eq(settlements.id, settlementRow.id));

        await appendAuditLog(tx, {
          actorId: adminId,
          action: "SETTLEMENT_CONFIRMED",
          entityType: "SETTLEMENT",
          entityId: settlementRow.id,
          metadata: {
            eventId: eventRow.id,
            status: nextStatus,
            autoPaidZeroNet,
            grossRevenue: totals.grossRevenue,
            totalRefund: totals.totalRefund,
            totalCommission: totals.totalCommission,
            netPayable: totals.netPayable,
          },
        });

        return {
          settlementId: settlementRow.id,
          status: nextStatus,
          ...totals,
          confirmedAt,
          paidAt,
        };
      },
      { isolationLevel: "repeatable read" },
    );
  } catch (err) {
    if (isPgSerializationFailure(err)) {
      throw new FinanceServiceError(
        "CONCURRENCY_CONFLICT",
        "Dữ liệu quyết toán vừa được cập nhật đồng thời bởi thao tác khác. Vui lòng thử lại.",
      );
    }
    throw err;
  }
}

export async function executeSettlementPayout(
  adminId: string,
  input: {
    settlementId: string;
    bankName: string;
    bankAccountNumber: string;
    accountHolderName: string;
    note?: string | null;
  },
  now: Date = new Date(),
): Promise<ExecutePayoutResult> {
  if (!uuidSchema.safeParse(input.settlementId).success) {
    throw new FinanceServiceError("VALIDATION_ERROR", "Mã bảng kê quyết toán không hợp lệ.");
  }

  const bankName = input.bankName.trim();
  const bankAccountNumber = input.bankAccountNumber.trim();
  const accountHolderName = input.accountHolderName.trim();
  const note = input.note && input.note.trim().length > 0 ? input.note.trim() : null;

  return db.transaction(async (tx) => {
    const [settlementRow] = await tx
      .select()
      .from(settlements)
      .where(eq(settlements.id, input.settlementId))
      .for("update");

    if (!settlementRow) {
      throw new FinanceServiceError("SETTLEMENT_NOT_FOUND", "Không tìm thấy bảng kê quyết toán.");
    }

    const [existingPayout] = await tx
      .select({ id: settlementPayouts.id })
      .from(settlementPayouts)
      .where(eq(settlementPayouts.settlementId, settlementRow.id))
      .limit(1);

    if (existingPayout) {
      throw new FinanceServiceError(
        "PAYOUT_ALREADY_EXISTS",
        "Bảng kê quyết toán này đã được chi trả trước đó.",
      );
    }

    if (settlementRow.status === "PAID") {
      throw new FinanceServiceError(
        "PAYOUT_ALREADY_EXISTS",
        "Bảng kê quyết toán đã ở trạng thái Đã chi trả.",
      );
    }
    if (settlementRow.status !== "CONFIRMED") {
      throw new FinanceServiceError(
        "SETTLEMENT_NOT_CONFIRMED",
        "Chỉ có thể chi trả cho bảng kê đã được chốt (CONFIRMED).",
      );
    }
    if (settlementRow.netPayable <= 0) {
      throw new FinanceServiceError(
        "VALIDATION_ERROR",
        "Số tiền cần chi trả phải lớn hơn 0 ₫.",
      );
    }

    const providerReference = `SIM-PAYOUT-${randomBytes(4).toString("hex").toUpperCase()}`;

    let payout: { id: string } | undefined;
    try {
      const [inserted] = await tx
        .insert(settlementPayouts)
        .values({
          settlementId: settlementRow.id,
          amount: settlementRow.netPayable,
          bankName,
          bankAccountNumber,
          accountHolderName,
          note,
          status: "SUCCEEDED",
          providerReference,
          processedAt: now,
        })
        .returning({ id: settlementPayouts.id });
      payout = inserted;
    } catch (err) {
      if (isPgPayoutUniqueViolation(err)) {
        throw new FinanceServiceError(
          "PAYOUT_ALREADY_EXISTS",
          "Bảng kê quyết toán này đã được chi trả trước đó.",
        );
      }
      throw err;
    }

    if (!payout) {
      throw new Error("Không thể tạo bản ghi chi trả quyết toán.");
    }

    await tx
      .update(settlements)
      .set({
        status: "PAID",
        paidAt: now,
        updatedAt: now,
      })
      .where(eq(settlements.id, settlementRow.id));

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "SETTLEMENT_PAID",
      entityType: "SETTLEMENT",
      entityId: settlementRow.id,
      metadata: {
        payoutId: payout.id,
        eventId: settlementRow.eventId,
        amount: settlementRow.netPayable,
        bankName,
        bankAccountMasked: maskBankAccountNumber(bankAccountNumber),
        providerReference,
      },
    });

    return {
      settlementId: settlementRow.id,
      payoutId: payout.id,
      amount: settlementRow.netPayable,
      providerReference,
      paidAt: now,
    };
  });
}
