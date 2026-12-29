import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  couponRedemptions,
  eventCancellationRequests,
  events,
  orderItems,
  orders,
  refunds,
  refundTickets,
  ticketHolds,
  tickets,
} from "@/db/schema";
import { releaseHoldById } from "@/features/purchase/hold-service";
import { uuidSchema } from "@/features/purchase/validators";
import { executeRefundTransferForApprovedRefund } from "@/features/refund/service";
import { appendAuditLog } from "@/lib/audit";
import { rejectCancellationSchema, submitCancellationRequestSchema } from "./validators";

export type CancellationServiceErrorCode =
  | "VALIDATION_ERROR"
  | "EVENT_NOT_FOUND"
  | "EVENT_NOT_CANCELLABLE"
  | "REQUEST_NOT_FOUND"
  | "REQUEST_ALREADY_PENDING"
  | "REQUEST_NOT_PENDING"
  | "FORBIDDEN";

export class CancellationServiceError extends Error {
  readonly code: CancellationServiceErrorCode;

  constructor(code: CancellationServiceErrorCode, message: string) {
    super(message);
    this.name = "CancellationServiceError";
    this.code = code;
  }
}

export interface EventCancellationSummary {
  eventId: string;
  releasedHolds: number;
  cancelledPendingOrders: number;
  autoApprovedRefunds: number;
  createdCancellationRefunds: number;
  retryableRefunds: number;
  usedTicketExceptions: number;
}

function assertUuid(value: string, label: string): void {
  if (!uuidSchema.safeParse(value).success) {
    throw new CancellationServiceError("VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
}

export async function submitCancellationRequest(
  actorId: string,
  orgId: string,
  input: { eventId: string; reason: string },
): Promise<{ eventId: string; status: "PENDING"; resubmitted: boolean }> {
  assertUuid(actorId, "Mã người dùng");

  const parsed = submitCancellationRequestSchema.safeParse({
    orgId,
    eventId: input.eventId,
    reason: input.reason,
  });
  if (!parsed.success) {
    throw new CancellationServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Dữ liệu yêu cầu hủy sự kiện không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const now = new Date();

    // Canonical lock order: events FOR UPDATE first
    const [ev] = await tx
      .select({
        id: events.id,
        organizationId: events.organizationId,
        status: events.status,
        startTime: events.startTime,
      })
      .from(events)
      .where(eq(events.id, parsed.data.eventId))
      .for("update");

    if (!ev) {
      throw new CancellationServiceError("EVENT_NOT_FOUND", "Không tìm thấy sự kiện.");
    }
    if (ev.organizationId !== parsed.data.orgId) {
      throw new CancellationServiceError(
        "FORBIDDEN",
        "Bạn không có quyền gửi yêu cầu hủy cho sự kiện của tổ chức khác.",
      );
    }
    if (ev.status !== "PUBLISHED" || now.getTime() >= ev.startTime.getTime()) {
      throw new CancellationServiceError(
        "EVENT_NOT_CANCELLABLE",
        "Chỉ sự kiện đã xuất bản và chưa bắt đầu mới có thể gửi yêu cầu hủy.",
      );
    }

    const [existing] = await tx
      .select({
        eventId: eventCancellationRequests.eventId,
        status: eventCancellationRequests.status,
      })
      .from(eventCancellationRequests)
      .where(eq(eventCancellationRequests.eventId, ev.id))
      .for("update");

    if (existing?.status === "PENDING") {
      throw new CancellationServiceError(
        "REQUEST_ALREADY_PENDING",
        "Sự kiện này đã có một yêu cầu hủy đang chờ quản trị viên duyệt.",
      );
    }
    if (existing?.status === "APPROVED") {
      throw new CancellationServiceError(
        "EVENT_NOT_CANCELLABLE",
        "Yêu cầu hủy cho sự kiện này đã được phê duyệt.",
      );
    }

    const resubmitted = existing?.status === "REJECTED";

    if (resubmitted) {
      await tx
        .update(eventCancellationRequests)
        .set({
          requestedBy: actorId,
          reason: parsed.data.reason,
          status: "PENDING",
          reviewerId: null,
          rejectionReason: null,
          requestedAt: now,
          decidedAt: null,
        })
        .where(eq(eventCancellationRequests.eventId, ev.id));
    } else {
      await tx.insert(eventCancellationRequests).values({
        eventId: ev.id,
        requestedBy: actorId,
        reason: parsed.data.reason,
        status: "PENDING",
        requestedAt: now,
      });
    }

    await appendAuditLog(tx, {
      actorId,
      action: "EVENT_CANCELLATION_REQUESTED",
      entityType: "EVENT",
      entityId: ev.id,
      metadata: {
        organizationId: parsed.data.orgId,
        reason: parsed.data.reason,
        resubmitted,
      },
    });

    return {
      eventId: ev.id,
      status: "PENDING" as const,
      resubmitted,
    };
  });
}

export async function rejectCancellationRequest(
  adminId: string,
  eventId: string,
  rejectionReason: string,
): Promise<{ eventId: string; status: "REJECTED" }> {
  assertUuid(adminId, "Mã quản trị viên");

  const parsed = rejectCancellationSchema.safeParse({
    eventId,
    rejectionReason,
  });
  if (!parsed.success) {
    throw new CancellationServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin từ chối không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const now = new Date();

    const [req] = await tx
      .select({
        eventId: eventCancellationRequests.eventId,
        status: eventCancellationRequests.status,
      })
      .from(eventCancellationRequests)
      .where(eq(eventCancellationRequests.eventId, parsed.data.eventId))
      .for("update");

    if (!req) {
      throw new CancellationServiceError(
        "REQUEST_NOT_FOUND",
        "Không tìm thấy yêu cầu hủy sự kiện.",
      );
    }
    if (req.status !== "PENDING") {
      throw new CancellationServiceError(
        "REQUEST_NOT_PENDING",
        "Chỉ yêu cầu hủy đang chờ duyệt mới có thể từ chối.",
      );
    }

    await tx
      .update(eventCancellationRequests)
      .set({
        status: "REJECTED",
        reviewerId: adminId,
        rejectionReason: parsed.data.rejectionReason,
        decidedAt: now,
      })
      .where(eq(eventCancellationRequests.eventId, parsed.data.eventId));

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "EVENT_CANCELLATION_REJECTED",
      entityType: "EVENT",
      entityId: parsed.data.eventId,
      metadata: {
        rejectionReason: parsed.data.rejectionReason,
      },
    });

    return {
      eventId: parsed.data.eventId,
      status: "REJECTED" as const,
    };
  });
}

export async function executeEventCancellation(
  adminId: string,
  eventId: string,
  input?: { reason?: string; adminNote?: string; fromPendingRequest?: boolean },
): Promise<EventCancellationSummary> {
  assertUuid(adminId, "Mã quản trị viên");
  assertUuid(eventId, "Mã sự kiện");

  const trimmedReason = input?.reason?.trim();
  if (trimmedReason !== undefined && trimmedReason.length > 0) {
    if (trimmedReason.length < 10 || trimmedReason.length > 500) {
      throw new CancellationServiceError(
        "VALIDATION_ERROR",
        "Lý do hủy sự kiện phải từ 10 đến 500 ký tự.",
      );
    }
  } else if (input?.reason !== undefined && !input.fromPendingRequest) {
    throw new CancellationServiceError(
      "VALIDATION_ERROR",
      "Lý do hủy sự kiện phải từ 10 đến 500 ký tự.",
    );
  }

  const trimmedAdminNote = input?.adminNote?.trim();
  if (trimmedAdminNote !== undefined && trimmedAdminNote.length > 1000) {
    throw new CancellationServiceError(
      "VALIDATION_ERROR",
      "Ghi chú nội bộ tối đa 1.000 ký tự.",
    );
  }
  const normalizedAdminNote =
    trimmedAdminNote && trimmedAdminNote.length > 0 ? trimmedAdminNote : undefined;
  const normalizedReason =
    trimmedReason && trimmedReason.length > 0 ? trimmedReason : undefined;

  return db.transaction(async (tx) => {
    const now = new Date();

    // 1. Canonical lock order: events FOR UPDATE first
    const [ev] = await tx
      .select({
        id: events.id,
        status: events.status,
        startTime: events.startTime,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .for("update");

    if (!ev) {
      throw new CancellationServiceError("EVENT_NOT_FOUND", "Không tìm thấy sự kiện.");
    }
    if (ev.status !== "PUBLISHED" || now.getTime() >= ev.startTime.getTime()) {
      throw new CancellationServiceError(
        "EVENT_NOT_CANCELLABLE",
        "Chỉ sự kiện đã xuất bản và chưa bắt đầu mới có thể hủy.",
      );
    }

    // 2. Check / approve pending cancellation request
    const [existingRequest] = await tx
      .select({
        eventId: eventCancellationRequests.eventId,
        status: eventCancellationRequests.status,
        reason: eventCancellationRequests.reason,
      })
      .from(eventCancellationRequests)
      .where(eq(eventCancellationRequests.eventId, eventId))
      .for("update");

    if (input?.fromPendingRequest && existingRequest?.status !== "PENDING") {
      throw new CancellationServiceError(
        "REQUEST_NOT_PENDING",
        "Không có yêu cầu hủy nào đang chờ duyệt cho sự kiện này.",
      );
    }

    if (existingRequest?.status === "PENDING") {
      await tx
        .update(eventCancellationRequests)
        .set({
          status: "APPROVED",
          reviewerId: adminId,
          decidedAt: now,
        })
        .where(eq(eventCancellationRequests.eventId, eventId));
    }

    const effectiveReason =
      normalizedReason ??
      (existingRequest?.status === "PENDING" ? existingRequest.reason : undefined) ??
      "Ban tổ chức/Quản trị hủy sự kiện";

    // 3. Transition event to CANCELLED
    await tx
      .update(events)
      .set({
        status: "CANCELLED",
        version: sql`${events.version} + 1`,
        updatedAt: now,
      })
      .where(eq(events.id, eventId));

    // 4. Release active holds & pending orders (canonical: ticket_holds -> zones -> seats -> orders)
    const activeHolds = await tx
      .select({ id: ticketHolds.id })
      .from(ticketHolds)
      .where(and(eq(ticketHolds.eventId, eventId), eq(ticketHolds.status, "ACTIVE")))
      .orderBy(asc(ticketHolds.id))
      .for("update");

    // Non-locking read of pending orders tied to active holds so count stays exact
    // without acquiring an orders lock before zones/seats locks inside releaseHoldById.
    const activeHoldIds = activeHolds.map((h) => h.id);
    const pendingOrderHoldIdSet = new Set<string>();
    if (activeHoldIds.length > 0) {
      const pendingForActiveHolds = await tx
        .select({ holdId: orders.holdId })
        .from(orders)
        .where(
          and(
            inArray(orders.holdId, activeHoldIds),
            eq(orders.status, "PENDING_PAYMENT"),
          ),
        );
      for (const row of pendingForActiveHolds) {
        pendingOrderHoldIdSet.add(row.holdId);
      }
    }

    let releasedHolds = 0;
    let cancelledPendingOrders = 0;

    for (const hold of activeHolds) {
      const didRelease = await releaseHoldById(tx, hold.id, "EVENT_CANCELLED");
      if (didRelease) {
        releasedHolds += 1;
        if (pendingOrderHoldIdSet.has(hold.id)) {
          cancelledPendingOrders += 1;
        }
      }
    }

    // Cancel any lingering PENDING_PAYMENT orders whose holds are no longer ACTIVE
    const lingeringPendingOrders = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.eventId, eventId), eq(orders.status, "PENDING_PAYMENT")))
      .orderBy(asc(orders.id))
      .for("update");

    if (lingeringPendingOrders.length > 0) {
      const lingeringOrderIds = lingeringPendingOrders.map((o) => o.id);
      await tx
        .update(couponRedemptions)
        .set({
          status: "RELEASED",
          releasedAt: now,
        })
        .where(
          and(
            inArray(couponRedemptions.orderId, lingeringOrderIds),
            eq(couponRedemptions.status, "RESERVED"),
          ),
        );

      await tx
        .update(orders)
        .set({
          status: "CANCELLED",
          updatedAt: now,
        })
        .where(
          and(
            inArray(orders.id, lingeringOrderIds),
            eq(orders.status, "PENDING_PAYMENT"),
          ),
        );

      cancelledPendingOrders += lingeringPendingOrders.length;
    }

    // 5. Cascade refunds for all PAID orders (ordered by orders.id ASC)
    const paidOrders = await tx
      .select({
        id: orders.id,
        userId: orders.userId,
        acceptedPaymentId: orders.acceptedPaymentId,
      })
      .from(orders)
      .where(and(eq(orders.eventId, eventId), eq(orders.status, "PAID")))
      .orderBy(asc(orders.id));

    let autoApprovedRefunds = 0;
    let createdCancellationRefunds = 0;
    let retryableRefunds = 0;
    let usedTicketExceptions = 0;

    if (paidOrders.length > 0) {
      const paidOrderIds = paidOrders.map((o) => o.id);

      // 5a. Process pre-existing open CUSTOMER_REFUND rows in REQUESTED / RETRYABLE
      const openRefunds = await tx
        .select({
          id: refunds.id,
          orderId: refunds.orderId,
          status: refunds.status,
          amount: refunds.amount,
        })
        .from(refunds)
        .where(
          and(
            inArray(refunds.orderId, paidOrderIds),
            eq(refunds.purpose, "CUSTOMER_REFUND"),
            inArray(refunds.status, ["REQUESTED", "RETRYABLE"]),
          ),
        )
        .orderBy(asc(refunds.id));

      for (const existingRefund of openRefunds) {
        if (existingRefund.status === "REQUESTED") {
          await tx
            .update(refunds)
            .set({
              status: "APPROVED",
              reviewerId: adminId,
              decidedAt: now,
              updatedAt: now,
              ...(normalizedAdminNote !== undefined ? { adminNote: normalizedAdminNote } : {}),
            })
            .where(eq(refunds.id, existingRefund.id));

          await appendAuditLog(tx, {
            actorId: adminId,
            action: "REFUND_APPROVED",
            entityType: "REFUND",
            entityId: existingRefund.id,
            metadata: {
              orderId: existingRefund.orderId,
              amount: Number(existingRefund.amount),
              eventCancellation: true,
              adminNote: normalizedAdminNote ?? null,
            },
          });
        }

        const transferResult = await executeRefundTransferForApprovedRefund(
          tx,
          existingRefund.id,
          adminId,
        );
        if (transferResult.status === "RETRYABLE") {
          retryableRefunds += 1;
        } else {
          autoApprovedRefunds += 1;
        }
      }

      // 5b. Create & complete EVENT_CANCELLATION refunds for remaining ACTIVE tickets per PAID order
      for (const paidOrder of paidOrders) {
        const activeTickets = await tx
          .select({
            id: tickets.id,
            paidAmount: tickets.paidAmount,
          })
          .from(tickets)
          .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
          .where(and(eq(orderItems.orderId, paidOrder.id), eq(tickets.status, "ACTIVE")))
          .orderBy(asc(tickets.id));

        if (activeTickets.length === 0) {
          continue;
        }

        const activeTicketIds = activeTickets.map((t) => t.id);
        const amount = activeTickets.reduce((sum, t) => sum + Number(t.paidAmount), 0);

        // Must mark tickets REFUND_PENDING and insert open refund_tickets BEFORE calling
        // executeRefundTransferForApprovedRefund (strict guard requires every linked ticket
        // to be REFUND_PENDING with isOpen = true).
        await tx
          .update(tickets)
          .set({ status: "REFUND_PENDING" })
          .where(and(inArray(tickets.id, activeTicketIds), eq(tickets.status, "ACTIVE")));

        const [createdRefund] = await tx
          .insert(refunds)
          .values({
            orderId: paidOrder.id,
            paymentId: paidOrder.acceptedPaymentId,
            requesterId: paidOrder.userId,
            reviewerId: adminId,
            purpose: "CUSTOMER_REFUND",
            reasonType: "EVENT_CANCELLATION",
            reason: effectiveReason,
            adminNote: normalizedAdminNote ?? null,
            amount,
            status: "APPROVED",
            decidedAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: refunds.id });

        if (!createdRefund) {
          throw new CancellationServiceError(
            "EVENT_NOT_CANCELLABLE",
            "Không thể khởi tạo hoàn tiền tự động khi hủy sự kiện.",
          );
        }

        await tx.insert(refundTickets).values(
          activeTicketIds.map((ticketId) => ({
            refundId: createdRefund.id,
            ticketId,
            isOpen: true,
            createdAt: now,
          })),
        );

        const transferResult = await executeRefundTransferForApprovedRefund(
          tx,
          createdRefund.id,
          adminId,
        );
        if (transferResult.status === "RETRYABLE") {
          retryableRefunds += 1;
        } else {
          createdCancellationRefunds += 1;
        }
      }

      // 5c. Flag USED tickets as exceptions (do NOT auto-refund)
      const usedTickets = await tx
        .select({
          id: tickets.id,
          orderId: orderItems.orderId,
          paidAmount: tickets.paidAmount,
        })
        .from(tickets)
        .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
        .where(
          and(
            inArray(orderItems.orderId, paidOrderIds),
            eq(tickets.status, "USED"),
          ),
        )
        .orderBy(asc(tickets.id));

      for (const usedTicket of usedTickets) {
        await appendAuditLog(tx, {
          actorId: adminId,
          action: "EVENT_CANCELLATION_USED_TICKET_EXCEPTION",
          entityType: "TICKET",
          entityId: usedTicket.id,
          metadata: {
            eventId,
            orderId: usedTicket.orderId,
            paidAmount: Number(usedTicket.paidAmount),
          },
        });
        usedTicketExceptions += 1;
      }
    }

    // 6. Final EVENT_CANCELLED audit log
    await appendAuditLog(tx, {
      actorId: adminId,
      action: "EVENT_CANCELLED",
      entityType: "EVENT",
      entityId: eventId,
      metadata: {
        releasedHolds,
        cancelledPendingOrders,
        autoApprovedRefunds,
        createdCancellationRefunds,
        retryableRefunds,
        usedTicketExceptions,
        fromPendingRequest: Boolean(input?.fromPendingRequest),
        reason: effectiveReason,
        adminNote: normalizedAdminNote ?? null,
      },
    });

    return {
      eventId,
      releasedHolds,
      cancelledPendingOrders,
      autoApprovedRefunds,
      createdCancellationRefunds,
      retryableRefunds,
      usedTicketExceptions,
    };
  });
}
