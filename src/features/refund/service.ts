import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  events,
  orderItems,
  orders,
  payments,
  refunds,
  refundTickets,
  refundTransfers,
  seats,
  tickets,
  zones,
} from "@/db/schema";
import type { DbTransaction } from "@/features/purchase/hold-service";
import { uuidSchema } from "@/features/purchase/validators";
import { appendAuditLog } from "@/lib/audit";
import { SimulatedRefundGateway } from "./gateway";
import {
  approveRefundSchema,
  createRefundRequestSchema,
  rejectRefundSchema,
  retryRefundTransferSchema,
  type CreateRefundRequestInput,
} from "./validators";

export type RefundServiceErrorCode =
  | "VALIDATION_ERROR"
  | "ORDER_NOT_FOUND"
  | "REFUND_NOT_FOUND"
  | "EVENT_STARTED"
  | "EVENT_NOT_ELIGIBLE"
  | "TICKET_NOT_ELIGIBLE"
  | "TICKET_ALREADY_REFUNDING"
  | "OVER_REFUND_CAP"
  | "INVALID_STATE"
  | "FORBIDDEN";

export class RefundServiceError extends Error {
  readonly code: RefundServiceErrorCode;

  constructor(code: RefundServiceErrorCode, message: string) {
    super(message);
    this.name = "RefundServiceError";
    this.code = code;
  }
}

export interface ExecuteRefundTransferResult {
  status: "COMPLETED" | "RETRYABLE";
  attemptNo?: number;
  providerReference?: string | null;
  failureReason?: string | null;
}

function isPgUniqueViolation(err: unknown, expectedConstraint: string): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as {
    code?: unknown;
    constraint_name?: unknown;
    constraint?: unknown;
    cause?: {
      code?: unknown;
      constraint_name?: unknown;
      constraint?: unknown;
    };
  };
  const code = e.code ?? e.cause?.code;
  const constraint =
    e.constraint_name ??
    e.constraint ??
    e.cause?.constraint_name ??
    e.cause?.constraint;
  return code === "23505" && constraint === expectedConstraint;
}

function assertUuid(value: string, label: string): void {
  if (!uuidSchema.safeParse(value).success) {
    throw new RefundServiceError("VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
}

interface LockedTicketRow {
  id: string;
  orderItemId: string;
  seatId: string | null;
  status: string;
  paidAmount: number;
  zoneId: string;
}

interface LockedRefundGraph {
  event: {
    id: string;
    status: string;
    startTime: Date;
  };
  order: {
    id: string;
    userId: string;
    orderCode: string;
    status: string;
    acceptedPaymentId: string | null;
  };
  payment: {
    id: string;
    amount: number;
    status: string;
  } | null;
  refund: {
    id: string;
    orderId: string;
    paymentId: string | null;
    purpose: string;
    reasonType: string | null;
    amount: number;
    status: string;
    providerReference: string | null;
  };
  tickets: LockedTicketRow[];
}

/**
 * Acquires locks strictly in canonical PostgreSQL lock order:
 * `events (FOR SHARE) -> zones (ASC, FOR UPDATE) -> seats (ASC, FOR UPDATE)
 *  -> orders (FOR UPDATE) -> tickets (ASC, FOR UPDATE) -> payments (FOR UPDATE) -> refunds (FOR UPDATE)`.
 * Uses sequential awaits (never Promise.all) on a single `tx` connection.
 */
async function lockRefundGraph(
  tx: DbTransaction,
  refundId: string,
  opts: { lockInventory: boolean; lockTickets: boolean; lockPayment: boolean },
): Promise<LockedRefundGraph> {
  // Non-locking discovery read for IDs needed to lock in canonical order
  const [lookup] = await tx
    .select({
      refundId: refunds.id,
      orderId: refunds.orderId,
      paymentId: refunds.paymentId,
      purpose: refunds.purpose,
      eventId: orders.eventId,
    })
    .from(refunds)
    .innerJoin(orders, eq(refunds.orderId, orders.id))
    .where(eq(refunds.id, refundId))
    .limit(1);

  if (!lookup) {
    throw new RefundServiceError("REFUND_NOT_FOUND", "Không tìm thấy yêu cầu hoàn tiền.");
  }

  let linkedMeta: Array<{
    ticketId: string;
    zoneId: string;
    seatId: string | null;
  }> = [];

  if (lookup.purpose === "CUSTOMER_REFUND" && (opts.lockInventory || opts.lockTickets)) {
    linkedMeta = await tx
      .select({
        ticketId: refundTickets.ticketId,
        zoneId: orderItems.zoneId,
        seatId: tickets.seatId,
      })
      .from(refundTickets)
      .innerJoin(tickets, eq(refundTickets.ticketId, tickets.id))
      .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
      .where(eq(refundTickets.refundId, refundId));
  }

  // 1. Lock event FOR SHARE
  const [lockedEvent] = await tx
    .select({
      id: events.id,
      status: events.status,
      startTime: events.startTime,
    })
    .from(events)
    .where(eq(events.id, lookup.eventId))
    .for("share");

  if (!lockedEvent) {
    throw new RefundServiceError("EVENT_NOT_ELIGIBLE", "Không tìm thấy sự kiện của yêu cầu hoàn tiền.");
  }

  // 2 & 3. Lock standing zones (ASC) and seated seats (ASC) ONLY for CUSTOMER_REFUND
  if (opts.lockInventory && lookup.purpose === "CUSTOMER_REFUND") {
    const standingZoneIds = [
      ...new Set(linkedMeta.filter((m) => m.seatId === null).map((m) => m.zoneId)),
    ].sort((a, b) => a.localeCompare(b));

    if (standingZoneIds.length > 0) {
      await tx
        .select({ id: zones.id })
        .from(zones)
        .where(inArray(zones.id, standingZoneIds))
        .orderBy(asc(zones.id))
        .for("update");
    }

    const seatIds = [
      ...new Set(linkedMeta.filter((m) => m.seatId !== null).map((m) => m.seatId!)),
    ].sort((a, b) => a.localeCompare(b));

    if (seatIds.length > 0) {
      await tx
        .select({ id: seats.id })
        .from(seats)
        .where(inArray(seats.id, seatIds))
        .orderBy(asc(seats.id))
        .for("update");
    }
  }

  // 4. Lock order FOR UPDATE
  const [lockedOrder] = await tx
    .select({
      id: orders.id,
      userId: orders.userId,
      orderCode: orders.orderCode,
      status: orders.status,
      acceptedPaymentId: orders.acceptedPaymentId,
    })
    .from(orders)
    .where(eq(orders.id, lookup.orderId))
    .for("update");

  if (!lockedOrder) {
    throw new RefundServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng liên quan.");
  }

  // 5. Lock tickets (ASC) FOR UPDATE
  let lockedTickets: LockedTicketRow[] = [];
  if (opts.lockTickets && lookup.purpose === "CUSTOMER_REFUND") {
    const ticketIds = [...new Set(linkedMeta.map((m) => m.ticketId))].sort((a, b) =>
      a.localeCompare(b),
    );
    if (ticketIds.length > 0) {
      const zoneByTicket = new Map<string, string>();
      for (const m of linkedMeta) {
        zoneByTicket.set(m.ticketId, m.zoneId);
      }

      const rawTickets = await tx
        .select({
          id: tickets.id,
          orderItemId: tickets.orderItemId,
          seatId: tickets.seatId,
          status: tickets.status,
          paidAmount: tickets.paidAmount,
        })
        .from(tickets)
        .where(inArray(tickets.id, ticketIds))
        .orderBy(asc(tickets.id))
        .for("update");

      lockedTickets = rawTickets.map((t) => ({
        ...t,
        zoneId: zoneByTicket.get(t.id)!,
      }));
    }
  }

  // 6. Lock payment FOR UPDATE
  let lockedPayment: LockedRefundGraph["payment"] = null;
  if (opts.lockPayment && lookup.paymentId !== null) {
    const [paymentRow] = await tx
      .select({
        id: payments.id,
        amount: payments.amount,
        status: payments.status,
      })
      .from(payments)
      .where(eq(payments.id, lookup.paymentId))
      .for("update");
    lockedPayment = paymentRow ?? null;
  }

  // 7. Lock refund FOR UPDATE
  const [lockedRefund] = await tx
    .select({
      id: refunds.id,
      orderId: refunds.orderId,
      paymentId: refunds.paymentId,
      purpose: refunds.purpose,
      reasonType: refunds.reasonType,
      amount: refunds.amount,
      status: refunds.status,
      providerReference: refunds.providerReference,
    })
    .from(refunds)
    .where(eq(refunds.id, refundId))
    .for("update");

  if (!lockedRefund) {
    throw new RefundServiceError("REFUND_NOT_FOUND", "Không tìm thấy yêu cầu hoàn tiền.");
  }

  return {
    event: lockedEvent,
    order: lockedOrder,
    payment: lockedPayment,
    refund: lockedRefund,
    tickets: lockedTickets,
  };
}

/**
 * Transitions linked CUSTOMER_REFUND tickets from REFUND_PENDING -> REFUNDED,
 * closes refund_tickets.is_open = false, restores seated seats (SOLD -> AVAILABLE),
 * and decrements standing zones.sold_quantity (clamped >= 0).
 */
async function finalizeCustomerRefundTicketsAndInventory(
  tx: DbTransaction,
  refundId: string,
  lockedTickets: LockedTicketRow[],
  now: Date,
): Promise<void> {
  const openRefundTickets = await tx
    .select({ ticketId: refundTickets.ticketId })
    .from(refundTickets)
    .where(and(eq(refundTickets.refundId, refundId), eq(refundTickets.isOpen, true)));

  const openTicketIdSet = new Set(openRefundTickets.map((row) => row.ticketId));
  const allLinkedMatchOpen =
    openRefundTickets.length > 0 &&
    lockedTickets.length === openRefundTickets.length &&
    lockedTickets.every((t) => openTicketIdSet.has(t.id) && t.status === "REFUND_PENDING");

  if (!allLinkedMatchOpen) {
    throw new RefundServiceError(
      "INVALID_STATE",
      "Trạng thái vé liên quan không còn hợp lệ để hoàn tất hoàn tiền.",
    );
  }

  const pendingIds = lockedTickets.map((t) => t.id);

  await tx
    .update(tickets)
    .set({ status: "REFUNDED" })
    .where(and(inArray(tickets.id, pendingIds), eq(tickets.status, "REFUND_PENDING")));

  await tx
    .update(refundTickets)
    .set({ isOpen: false })
    .where(and(eq(refundTickets.refundId, refundId), eq(refundTickets.isOpen, true)));

  const seatIds = [
    ...new Set(lockedTickets.filter((t) => t.seatId !== null).map((t) => t.seatId!)),
  ].sort((a, b) => a.localeCompare(b));

  if (seatIds.length > 0) {
    await tx
      .update(seats)
      .set({ status: "AVAILABLE", updatedAt: now })
      .where(and(inArray(seats.id, seatIds), eq(seats.status, "SOLD")));
  }

  const standingCountByZone = new Map<string, number>();
  for (const t of lockedTickets) {
    if (t.seatId === null) {
      standingCountByZone.set(t.zoneId, (standingCountByZone.get(t.zoneId) ?? 0) + 1);
    }
  }

  const sortedZoneIds = [...standingCountByZone.keys()].sort((a, b) => a.localeCompare(b));
  for (const zoneId of sortedZoneIds) {
    const qty = standingCountByZone.get(zoneId) ?? 0;
    if (qty > 0) {
      await tx
        .update(zones)
        .set({
          soldQuantity: sql`GREATEST(0, ${zones.soldQuantity} - ${qty})`,
          updatedAt: now,
        })
        .where(and(eq(zones.id, zoneId), eq(zones.type, "STANDING")));
    }
  }
}

/**
 * Shared transactional helper executed by approveRefund, retryRefundTransfer,
 * and Phase 2 Task 3 executeEventCancellation.
 */
export async function executeRefundTransferForApprovedRefund(
  tx: DbTransaction,
  refundId: string,
  actorId: string | null,
  opts?: { simulateFailure?: boolean },
): Promise<ExecuteRefundTransferResult> {
  assertUuid(refundId, "Mã yêu cầu hoàn tiền");

  const graph = await lockRefundGraph(tx, refundId, {
    lockInventory: true,
    lockTickets: true,
    lockPayment: true,
  });

  const { refund, payment, order, tickets: lockedTickets } = graph;
  if (!["APPROVED", "PROCESSING", "RETRYABLE"].includes(refund.status)) {
    throw new RefundServiceError(
      "INVALID_STATE",
      "Yêu cầu hoàn tiền không ở trạng thái cho phép thực hiện chuyển tiền.",
    );
  }

  const now = new Date();

  // 0 VND refund: instant completion without creating a refund_transfers record
  if (Number(refund.amount) === 0) {
    await tx
      .update(refunds)
      .set({
        status: "COMPLETED",
        processedAt: now,
        updatedAt: now,
      })
      .where(eq(refunds.id, refund.id));

    if (refund.purpose === "CUSTOMER_REFUND") {
      await finalizeCustomerRefundTicketsAndInventory(tx, refund.id, lockedTickets, now);
    }

    await appendAuditLog(tx, {
      actorId,
      action: "REFUND_COMPLETED",
      entityType: "REFUND",
      entityId: refund.id,
      metadata: {
        orderId: order.id,
        purpose: refund.purpose,
        amount: 0,
        zeroAmountInstant: true,
      },
    });

    return { status: "COMPLETED" };
  }

  // Paid refund (> 0 VND)
  if (!refund.paymentId || !payment) {
    throw new RefundServiceError(
      "OVER_REFUND_CAP",
      "Không tìm thấy giao dịch thanh toán gốc để đối chiếu hạn mức hoàn tiền.",
    );
  }
  if (payment.status !== "CAPTURED") {
    throw new RefundServiceError(
      "INVALID_STATE",
      "Giao dịch thanh toán gốc chưa ở trạng thái đã thu tiền.",
    );
  }

  const [sumRow] = await tx
    .select({
      allocated: sql<number>`coalesce(sum(${refunds.amount}), 0)::bigint`,
    })
    .from(refunds)
    .where(
      and(
        eq(refunds.paymentId, refund.paymentId),
        ne(refunds.id, refund.id),
        inArray(refunds.status, [
          "COMPLETED",
          "PROCESSING",
          "APPROVED",
          "RETRYABLE",
          "NEEDS_RECONCILIATION",
        ]),
      ),
    );

  const otherAllocated = Number(sumRow?.allocated ?? 0);
  if (otherAllocated + Number(refund.amount) > Number(payment.amount)) {
    throw new RefundServiceError(
      "OVER_REFUND_CAP",
      "Tổng số tiền hoàn vượt quá số tiền đã thanh toán của giao dịch gốc.",
    );
  }

  const existingTransfers = await tx
    .select({
      id: refundTransfers.id,
      attemptNo: refundTransfers.attemptNo,
      status: refundTransfers.status,
    })
    .from(refundTransfers)
    .where(eq(refundTransfers.refundId, refund.id))
    .orderBy(desc(refundTransfers.attemptNo));

  const blockingTransfer = existingTransfers.find(
    (t) => t.status === "SUCCEEDED" || t.status === "UNKNOWN",
  );
  if (blockingTransfer) {
    throw new RefundServiceError(
      "INVALID_STATE",
      blockingTransfer.status === "SUCCEEDED"
        ? "Khoản hoàn tiền này đã có giao dịch chuyển tiền thành công."
        : "Đang có giao dịch hoàn tiền chờ đối soát, chưa thể gửi lại.",
    );
  }

  // Reuse an existing PENDING transfer row (e.g. attempt 1 created by PAYMENT_COMPENSATION)
  // so ux_refund_transfers_one_active is never violated.
  const existingPending = existingTransfers.find((t) => t.status === "PENDING") ?? null;
  const maxAttemptNo = existingTransfers[0]?.attemptNo ?? 0;
  const attemptNo = existingPending ? existingPending.attemptNo : maxAttemptNo + 1;

  const gatewayResult = await SimulatedRefundGateway.executeRefundTransfer({
    refundId: refund.id,
    attemptNo,
    amount: Number(refund.amount),
    simulateFailure: opts?.simulateFailure,
  });

  if (existingPending) {
    await tx
      .update(refundTransfers)
      .set({
        status: gatewayResult.status,
        providerReference:
          gatewayResult.status === "SUCCEEDED" ? gatewayResult.providerReference : null,
        failureReason: gatewayResult.status === "FAILED" ? gatewayResult.failureReason : null,
        processedAt: now,
      })
      .where(eq(refundTransfers.id, existingPending.id));
  } else {
    await tx.insert(refundTransfers).values({
      refundId: refund.id,
      attemptNo,
      status: gatewayResult.status,
      providerReference:
        gatewayResult.status === "SUCCEEDED" ? gatewayResult.providerReference : null,
      failureReason: gatewayResult.status === "FAILED" ? gatewayResult.failureReason : null,
      processedAt: now,
      createdAt: now,
    });
  }

  if (gatewayResult.status === "SUCCEEDED") {
    await tx
      .update(refunds)
      .set({
        status: "COMPLETED",
        providerReference: gatewayResult.providerReference,
        processedAt: now,
        updatedAt: now,
      })
      .where(eq(refunds.id, refund.id));

    if (refund.purpose === "CUSTOMER_REFUND") {
      await finalizeCustomerRefundTicketsAndInventory(tx, refund.id, lockedTickets, now);
    }

    await appendAuditLog(tx, {
      actorId,
      action: "REFUND_COMPLETED",
      entityType: "REFUND",
      entityId: refund.id,
      metadata: {
        orderId: order.id,
        paymentId: refund.paymentId,
        purpose: refund.purpose,
        amount: Number(refund.amount),
        attemptNo,
        providerReference: gatewayResult.providerReference,
      },
    });

    return {
      status: "COMPLETED",
      attemptNo,
      providerReference: gatewayResult.providerReference,
      failureReason: null,
    };
  }

  await tx
    .update(refunds)
    .set({
      status: "RETRYABLE",
      updatedAt: now,
    })
    .where(eq(refunds.id, refund.id));

  await appendAuditLog(tx, {
    actorId,
    action: "REFUND_TRANSFER_FAILED",
    entityType: "REFUND",
    entityId: refund.id,
    metadata: {
      orderId: order.id,
      paymentId: refund.paymentId,
      purpose: refund.purpose,
      amount: Number(refund.amount),
      attemptNo,
      failureReason: gatewayResult.failureReason,
    },
  });

  return {
    status: "RETRYABLE",
    attemptNo,
    providerReference: null,
    failureReason: gatewayResult.failureReason,
  };
}

/**
 * Creates a customer refund request for 1..8 ACTIVE tickets of a PAID order
 * before the event starts.
 */
export async function createCustomerRefundRequest(
  userId: string,
  input: CreateRefundRequestInput,
): Promise<{ id: string; status: "REQUESTED"; amount: number }> {
  assertUuid(userId, "Mã người dùng");

  const parsed = createRefundRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new RefundServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin yêu cầu hoàn vé không hợp lệ.",
    );
  }

  const { orderId, ticketIds, reason } = parsed.data;
  const sortedTicketIds = [...ticketIds].sort((a, b) => a.localeCompare(b));

  const [orderLookup] = await db
    .select({ id: orders.id, eventId: orders.eventId })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!orderLookup) {
    throw new RefundServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.");
  }

  try {
    return await db.transaction(async (tx) => {
      const now = new Date();

      // 1. Lock event FOR SHARE (canonical: events -> orders -> tickets)
      const [ev] = await tx
        .select({
          id: events.id,
          status: events.status,
          startTime: events.startTime,
        })
        .from(events)
        .where(eq(events.id, orderLookup.eventId))
        .for("share");

      if (!ev) {
        throw new RefundServiceError("EVENT_NOT_ELIGIBLE", "Không tìm thấy sự kiện của đơn hàng.");
      }

      // 2. Lock order FOR UPDATE
      const [order] = await tx
        .select({
          id: orders.id,
          userId: orders.userId,
          orderCode: orders.orderCode,
          status: orders.status,
          acceptedPaymentId: orders.acceptedPaymentId,
        })
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update");

      if (!order) {
        throw new RefundServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.");
      }
      if (order.userId !== userId) {
        throw new RefundServiceError(
          "FORBIDDEN",
          "Bạn không có quyền gửi yêu cầu hoàn vé cho đơn hàng này.",
        );
      }
      if (order.status !== "PAID") {
        throw new RefundServiceError(
          "INVALID_STATE",
          "Chỉ đơn hàng đã thanh toán mới có thể gửi yêu cầu hoàn vé.",
        );
      }
      if (ev.status !== "PUBLISHED") {
        throw new RefundServiceError(
          "EVENT_NOT_ELIGIBLE",
          "Sự kiện hiện không ở trạng thái cho phép gửi yêu cầu hoàn vé.",
        );
      }
      if (now.getTime() >= ev.startTime.getTime()) {
        throw new RefundServiceError(
          "EVENT_STARTED",
          "Sự kiện đã bắt đầu nên không thể gửi yêu cầu hoàn vé.",
        );
      }

      // 3. Lock requested tickets ASC FOR UPDATE
      const lockedTickets = await tx
        .select({
          id: tickets.id,
          orderItemId: tickets.orderItemId,
          status: tickets.status,
          paidAmount: tickets.paidAmount,
        })
        .from(tickets)
        .where(inArray(tickets.id, sortedTicketIds))
        .orderBy(asc(tickets.id))
        .for("update");

      if (lockedTickets.length !== sortedTicketIds.length) {
        throw new RefundServiceError(
          "TICKET_NOT_ELIGIBLE",
          "Một hoặc nhiều vé không tồn tại hoặc không hợp lệ.",
        );
      }

      const orderItemRows = await tx
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      const orderItemIdSet = new Set(orderItemRows.map((row) => row.id));

      let totalAmount = 0;
      for (const ticket of lockedTickets) {
        if (!orderItemIdSet.has(ticket.orderItemId)) {
          throw new RefundServiceError(
            "TICKET_NOT_ELIGIBLE",
            "Có vé không thuộc đơn hàng đã chọn.",
          );
        }
        if (ticket.status !== "ACTIVE") {
          throw new RefundServiceError(
            "TICKET_NOT_ELIGIBLE",
            "Chỉ vé còn hiệu lực chưa sử dụng mới có thể gửi hoàn tiền.",
          );
        }
        totalAmount += Number(ticket.paidAmount);
      }

      const [createdRefund] = await tx
        .insert(refunds)
        .values({
          orderId: order.id,
          paymentId: order.acceptedPaymentId,
          requesterId: userId,
          purpose: "CUSTOMER_REFUND",
          reasonType: "CUSTOMER_REQUEST",
          reason,
          amount: totalAmount,
          status: "REQUESTED",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: refunds.id });

      if (!createdRefund) {
        throw new RefundServiceError("INVALID_STATE", "Không thể tạo yêu cầu hoàn vé.");
      }

      await tx.insert(refundTickets).values(
        sortedTicketIds.map((ticketId) => ({
          refundId: createdRefund.id,
          ticketId,
          isOpen: true,
          createdAt: now,
        })),
      );

      await tx
        .update(tickets)
        .set({ status: "REFUND_PENDING" })
        .where(inArray(tickets.id, sortedTicketIds));

      await appendAuditLog(tx, {
        actorId: userId,
        action: "REFUND_REQUESTED",
        entityType: "REFUND",
        entityId: createdRefund.id,
        metadata: {
          orderId: order.id,
          orderCode: order.orderCode,
          ticketCount: sortedTicketIds.length,
          ticketIds: sortedTicketIds,
          amount: totalAmount,
        },
      });

      return {
        id: createdRefund.id,
        status: "REQUESTED" as const,
        amount: totalAmount,
      };
    });
  } catch (err) {
    if (err instanceof RefundServiceError) {
      throw err;
    }
    if (isPgUniqueViolation(err, "ux_refund_tickets_one_open")) {
      throw new RefundServiceError(
        "TICKET_ALREADY_REFUNDING",
        "Một hoặc nhiều vé đã nằm trong yêu cầu hoàn tiền đang mở.",
      );
    }
    throw err;
  }
}

/**
 * Approves a REQUESTED refund and immediately executes the refund transfer
 * inside the same database transaction (canonical lock order preserved).
 */
export async function approveRefund(
  adminId: string,
  refundId: string,
  input?: { adminNote?: string; simulateFailure?: boolean },
): Promise<ExecuteRefundTransferResult> {
  assertUuid(adminId, "Mã quản trị viên");

  const parsed = approveRefundSchema.safeParse({
    refundId,
    adminNote: input?.adminNote,
    simulateFailure: input?.simulateFailure,
  });
  if (!parsed.success) {
    throw new RefundServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Dữ liệu phê duyệt không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const graph = await lockRefundGraph(tx, parsed.data.refundId, {
      lockInventory: true,
      lockTickets: true,
      lockPayment: true,
    });

    if (graph.refund.status !== "REQUESTED") {
      throw new RefundServiceError(
        "INVALID_STATE",
        "Chỉ yêu cầu đang ở trạng thái chờ duyệt mới có thể phê duyệt.",
      );
    }

    const now = new Date();
    await tx
      .update(refunds)
      .set({
        reviewerId: adminId,
        adminNote: parsed.data.adminNote ?? null,
        decidedAt: now,
        status: "APPROVED",
        updatedAt: now,
      })
      .where(eq(refunds.id, graph.refund.id));

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "REFUND_APPROVED",
      entityType: "REFUND",
      entityId: graph.refund.id,
      metadata: {
        orderId: graph.order.id,
        amount: Number(graph.refund.amount),
        adminNote: parsed.data.adminNote ?? null,
      },
    });

    return executeRefundTransferForApprovedRefund(tx, graph.refund.id, adminId, {
      simulateFailure: parsed.data.simulateFailure,
    });
  });
}

/**
 * Retries a transfer for a RETRYABLE refund, or executes the initial transfer
 * for a PAYMENT_COMPENSATION refund currently in PROCESSING.
 */
export async function retryRefundTransfer(
  adminId: string,
  refundId: string,
  input?: { adminNote?: string; simulateFailure?: boolean },
): Promise<ExecuteRefundTransferResult> {
  assertUuid(adminId, "Mã quản trị viên");

  const parsed = retryRefundTransferSchema.safeParse({
    refundId,
    adminNote: input?.adminNote,
    simulateFailure: input?.simulateFailure,
  });
  if (!parsed.success) {
    throw new RefundServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Dữ liệu thử lại không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const graph = await lockRefundGraph(tx, parsed.data.refundId, {
      lockInventory: true,
      lockTickets: true,
      lockPayment: true,
    });

    const canRetry =
      graph.refund.status === "RETRYABLE" ||
      (graph.refund.purpose === "PAYMENT_COMPENSATION" && graph.refund.status === "PROCESSING");

    if (!canRetry) {
      throw new RefundServiceError(
        "INVALID_STATE",
        "Chỉ yêu cầu cần thử lại hoặc bồi hoàn thanh toán đang chờ xử lý mới có thể chuyển tiền lại.",
      );
    }

    const now = new Date();
    await tx
      .update(refunds)
      .set({
        reviewerId: adminId,
        ...(parsed.data.adminNote !== undefined ? { adminNote: parsed.data.adminNote } : {}),
        decidedAt: sql`coalesce(${refunds.decidedAt}, ${now.toISOString()}::timestamptz)`,
        updatedAt: now,
      })
      .where(eq(refunds.id, graph.refund.id));

    return executeRefundTransferForApprovedRefund(tx, graph.refund.id, adminId, {
      simulateFailure: parsed.data.simulateFailure,
    });
  });
}

/**
 * Rejects a REQUESTED CUSTOMER_REFUND, closes refund_tickets.is_open = false,
 * and restores REFUND_PENDING tickets to ACTIVE (or INVALIDATED if event was CANCELLED).
 */
export async function rejectRefund(
  adminId: string,
  refundId: string,
  input: { rejectionReason: string; adminNote?: string },
): Promise<{ id: string; status: "REJECTED"; restoredTicketStatus: "ACTIVE" | "INVALIDATED" }> {
  assertUuid(adminId, "Mã quản trị viên");

  const parsed = rejectRefundSchema.safeParse({
    refundId,
    rejectionReason: input.rejectionReason,
    adminNote: input.adminNote,
  });
  if (!parsed.success) {
    throw new RefundServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin từ chối không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const graph = await lockRefundGraph(tx, parsed.data.refundId, {
      lockInventory: false,
      lockTickets: true,
      lockPayment: false,
    });

    if (graph.refund.purpose !== "CUSTOMER_REFUND" || graph.refund.status !== "REQUESTED") {
      throw new RefundServiceError(
        "INVALID_STATE",
        "Chỉ yêu cầu hoàn vé khách đang chờ duyệt mới có thể từ chối.",
      );
    }

    const now = new Date();
    const restoredTicketStatus: "ACTIVE" | "INVALIDATED" =
      graph.event.status === "CANCELLED" ? "INVALIDATED" : "ACTIVE";

    await tx
      .update(refunds)
      .set({
        status: "REJECTED",
        rejectionReason: parsed.data.rejectionReason,
        adminNote: parsed.data.adminNote ?? null,
        reviewerId: adminId,
        decidedAt: now,
        updatedAt: now,
      })
      .where(eq(refunds.id, graph.refund.id));

    await tx
      .update(refundTickets)
      .set({ isOpen: false })
      .where(and(eq(refundTickets.refundId, graph.refund.id), eq(refundTickets.isOpen, true)));

    const pendingIds = graph.tickets
      .filter((t) => t.status === "REFUND_PENDING")
      .map((t) => t.id);

    if (pendingIds.length > 0) {
      await tx
        .update(tickets)
        .set({ status: restoredTicketStatus })
        .where(and(inArray(tickets.id, pendingIds), eq(tickets.status, "REFUND_PENDING")));
    }

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "REFUND_REJECTED",
      entityType: "REFUND",
      entityId: graph.refund.id,
      metadata: {
        orderId: graph.order.id,
        rejectionReason: parsed.data.rejectionReason,
        adminNote: parsed.data.adminNote ?? null,
        restoredTicketStatus,
        restoredTicketCount: pendingIds.length,
      },
    });

    return {
      id: graph.refund.id,
      status: "REJECTED" as const,
      restoredTicketStatus,
    };
  });
}
