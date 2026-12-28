import { randomBytes, randomInt } from "node:crypto";
import type { Webhook, WebhookData } from "@payos/node";
import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  couponRedemptions,
  events,
  orderItems,
  orders,
  organizations,
  payments,
  refunds,
  refundTransfers,
  seats,
  ticketHoldItems,
  ticketHolds,
  tickets,
  users,
  zones,
} from "@/db/schema";
import {
  type DbTransaction,
  releaseExpiredHoldsForScopeStandalone,
} from "@/features/purchase/hold-service";
import { issueTicketsForPaidOrder } from "@/features/purchase/order-service";
import { uuidSchema } from "@/features/purchase/validators";
import { appendAuditLog } from "@/lib/audit";
import { sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { formatVnd } from "@/lib/money";
import { getPaymentGateway } from "@/lib/payos";
import { formatVnDateTime } from "@/lib/time";

export type PaymentServiceErrorCode =
  | "VALIDATION_ERROR"
  | "ORDER_NOT_FOUND"
  | "PAYMENT_NOT_FOUND"
  | "FORBIDDEN"
  | "HOLD_EXPIRED"
  | "EVENT_NOT_AVAILABLE"
  | "PAYMENT_IN_PROGRESS"
  | "GATEWAY_ERROR"
  | "AMOUNT_MISMATCH"
  | "PAYOS_DISABLED"
  | "INVALID_WEBHOOK_SIGNATURE"
  | "MOCK_DISABLED";

export class PaymentServiceError extends Error {
  readonly code: PaymentServiceErrorCode;

  constructor(code: PaymentServiceErrorCode, message: string) {
    super(message);
    this.name = "PaymentServiceError";
    this.code = code;
  }
}

export type InitiatePaymentResult =
  | { mode: "FREE_COMPLETED"; orderId: string }
  | {
      mode: "REDIRECT";
      checkoutUrl: string;
      txnRef: string;
      provider: "PAYOS" | "MOCK";
    };

export interface ApplyCapturedPaymentInput {
  payosOrderCode?: number;
  txnRef?: string;
  amount: number;
  providerReference: string;
}

export interface ApplyCapturedPaymentResult {
  outcome: "PAID" | "ALREADY_PAID" | "COMPENSATION_CREATED";
  orderId: string;
}

export interface ReconcileBatchStats {
  checked: number;
  captured: number;
  compensated: number;
  failed: number;
  stillPending: number;
  errors: number;
}

export interface MockPaymentView {
  paymentId: string;
  txnRef: string;
  provider: "MOCK";
  paymentStatus: "PENDING" | "CAPTURED" | "FAILED" | "UNKNOWN";
  amount: number;
  orderId: string;
  orderCode: string;
  orderStatus: "PENDING_PAYMENT" | "PAID" | "CANCELLED" | "EXPIRED";
  eventTitle: string;
  eventStartTime: Date;
  venueName: string;
  holdExpiresAt: Date;
}

export interface PaymentResultView {
  orderId: string;
  orderCode: string;
  orderStatus: "PENDING_PAYMENT" | "PAID" | "CANCELLED" | "EXPIRED";
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAt: Date | null;
  createdAt: Date;
  eventId: string;
  eventTitle: string;
  eventStartTime: Date;
  venueName: string;
  holdActive: boolean;
  ticketCount: number;
  latestPayment: {
    txnRef: string;
    provider: "PAYOS" | "MOCK";
    status: "PENDING" | "CAPTURED" | "FAILED" | "UNKNOWN";
    amount: number;
  } | null;
  compensationRefund: {
    id: string;
    amount: number;
    status: string;
    createdAt: Date;
  } | null;
}

function assertUuid(value: string, label: string): void {
  if (!uuidSchema.safeParse(value).success) {
    throw new PaymentServiceError("VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// payOS code "101" = LINK_NOT_FOUND ("231" = ORDER_CODE_EXISTS)
export function isNotFoundGatewayError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { status?: number; name?: string; code?: string; message?: string };
  if (e.status === 404 || e.name === "NotFoundError") return true;
  const msg = (e.message ?? "").toLowerCase();
  return msg.includes("not found") || msg.includes("không tồn tại") || e.code === "101";
}

/**
 * Generates a unique positive safe integer orderCode for payOS (<= Number.MAX_SAFE_INTEGER).
 */
export function generatePayosOrderCode(): number {
  return Date.now() * 1000 + randomInt(0, 1000);
}

export function generateTxnRef(): string {
  return `PAY-${randomBytes(8).toString("hex").toUpperCase()}`;
}

/**
 * Verifies a payOS webhook payload HMAC signature via `@payos/node`.
 */
export async function verifyPayosWebhookPayload(body: unknown): Promise<WebhookData> {
  const env = getEnv();
  if (env.PAYMENT_PROVIDER !== "payos") {
    throw new PaymentServiceError(
      "PAYOS_DISABLED",
      "payOS webhook không khả dụng khi PAYMENT_PROVIDER khác payos.",
    );
  }
  if (!env.PAYOS_CLIENT_ID || !env.PAYOS_API_KEY || !env.PAYOS_CHECKSUM_KEY) {
    throw new PaymentServiceError(
      "PAYOS_DISABLED",
      "Thiếu cấu hình khóa xác thực payOS.",
    );
  }
  if (!body || typeof body !== "object") {
    throw new PaymentServiceError(
      "INVALID_WEBHOOK_SIGNATURE",
      "Nội dung webhook payOS không hợp lệ.",
    );
  }

  const { PayOS } = await import("@payos/node");
  const payos = new PayOS({
    clientId: env.PAYOS_CLIENT_ID,
    apiKey: env.PAYOS_API_KEY,
    checksumKey: env.PAYOS_CHECKSUM_KEY,
  });

  try {
    return await payos.webhooks.verify(body as Webhook);
  } catch {
    throw new PaymentServiceError(
      "INVALID_WEBHOOK_SIGNATURE",
      "Chữ ký webhook payOS không hợp lệ.",
    );
  }
}

async function sendOrderConfirmationEmailBestEffort(orderId: string): Promise<void> {
  try {
    const [row] = await db
      .select({
        orderCode: orders.orderCode,
        totalAmount: orders.totalAmount,
        userEmail: users.email,
        userName: users.name,
        eventTitle: events.title,
        eventStartTime: events.startTime,
        venueName: events.venueName,
      })
      .from(orders)
      .innerJoin(users, eq(orders.userId, users.id))
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(eq(orders.id, orderId))
      .limit(1);

    if (!row) return;

    const itemRows = await db
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId));

    const ticketCountRow =
      itemRows.length > 0
        ? await db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(tickets)
            .where(
              inArray(
                tickets.orderItemId,
                itemRows.map((i) => i.id),
              ),
            )
        : [{ count: 0 }];

    const ticketCount = ticketCountRow[0]?.count ?? 0;
    const appUrl = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const ticketsUrl = `${appUrl}/me/tickets`;
    const eventTimeStr = formatVnDateTime(row.eventStartTime);
    const amountStr = formatVnd(row.totalAmount);

    await sendEmail({
      to: row.userEmail,
      subject: `[TicketsCenter] Xác nhận đơn vé ${row.orderCode}`,
      text: [
        `Xin chào ${row.userName},`,
        `Đơn hàng ${row.orderCode} của bạn đã thanh toán thành công.`,
        `Sự kiện: ${row.eventTitle}`,
        `Thời gian: ${eventTimeStr}`,
        `Địa điểm: ${row.venueName}`,
        `Số lượng vé: ${ticketCount} | Tổng thanh toán: ${amountStr}`,
        `Xem vé điện tử của bạn tại: ${ticketsUrl}`,
      ].join("\n"),
      html: `
        <div style="font-family: Arial, sans-serif; color: #111111; line-height: 1.6;">
          <h2 style="margin: 0 0 12px; color: #111111;">Thanh toán thành công — ${escapeHtml(row.orderCode)}</h2>
          <p>Xin chào <strong>${escapeHtml(row.userName)}</strong>,</p>
          <p>Đơn hàng của bạn đã được xác nhận và vé điện tử đã được phát hành.</p>
          <ul style="padding-left: 18px;">
            <li><strong>Sự kiện:</strong> ${escapeHtml(row.eventTitle)}</li>
            <li><strong>Thời gian:</strong> ${escapeHtml(eventTimeStr)}</li>
            <li><strong>Địa điểm:</strong> ${escapeHtml(row.venueName)}</li>
            <li><strong>Số lượng vé:</strong> ${ticketCount}</li>
            <li><strong>Tổng thanh toán:</strong> ${escapeHtml(amountStr)}</li>
          </ul>
          <p><a href="${escapeHtml(ticketsUrl)}" style="color: #e50914; font-weight: bold;">Xem vé điện tử của tôi</a></p>
        </div>
      `,
    });
  } catch (err) {
    console.error("[payment/service] Failed to send confirmation email:", err);
  }
}

/**
 * Helper to lock and transition hold inventory from HELD -> SOLD inside a tx.
 * Assumes `events` and `ticketHolds` have ALREADY been locked before calling.
 * Obeys canonical lock order: zones (ASC) -> seats (ASC).
 */
async function consumeHoldInventory(
  tx: DbTransaction,
  holdId: string,
  now: Date,
): Promise<void> {
  const holdItems = await tx
    .select({
      zoneId: ticketHoldItems.zoneId,
      seatId: ticketHoldItems.seatId,
      quantity: ticketHoldItems.quantity,
    })
    .from(ticketHoldItems)
    .where(eq(ticketHoldItems.holdId, holdId));

  const standingByZone = new Map<string, number>();
  const seatIds: string[] = [];

  for (const item of holdItems) {
    if (item.seatId) {
      seatIds.push(item.seatId);
    } else if (item.quantity > 0) {
      standingByZone.set(item.zoneId, (standingByZone.get(item.zoneId) ?? 0) + item.quantity);
    }
  }

  const sortedZoneIds = [...standingByZone.keys()].sort((a, b) => a.localeCompare(b));
  if (sortedZoneIds.length > 0) {
    await tx
      .select({ id: zones.id })
      .from(zones)
      .where(inArray(zones.id, sortedZoneIds))
      .orderBy(asc(zones.id))
      .for("update");

    for (const zoneId of sortedZoneIds) {
      const qty = standingByZone.get(zoneId) ?? 0;
      if (qty > 0) {
        await tx
          .update(zones)
          .set({
            heldQuantity: sql`GREATEST(0, ${zones.heldQuantity} - ${qty})`,
            soldQuantity: sql`${zones.soldQuantity} + ${qty}`,
            updatedAt: now,
          })
          .where(eq(zones.id, zoneId));
      }
    }
  }

  const sortedSeatIds = [...new Set(seatIds)].sort((a, b) => a.localeCompare(b));
  if (sortedSeatIds.length > 0) {
    await tx
      .select({ id: seats.id })
      .from(seats)
      .where(inArray(seats.id, sortedSeatIds))
      .orderBy(asc(seats.id))
      .for("update");

    await tx
      .update(seats)
      .set({
        status: "SOLD",
        updatedAt: now,
      })
      .where(and(inArray(seats.id, sortedSeatIds), eq(seats.status, "HELD")));
  }
}

/**
 * Initiates payment for a PENDING_PAYMENT order owned by `userId`.
 * - Free orders (totalAmount === 0) complete immediately inside a single canonical-lock tx.
 * - Paid orders reuse any existing PENDING/UNKNOWN payment link with matching amount,
 *   or create a new payment record and request a checkout link from the active PaymentGateway.
 */
export async function initiatePayment(
  userId: string,
  orderId: string,
): Promise<InitiatePaymentResult> {
  assertUuid(userId, "Mã người dùng");
  assertUuid(orderId, "Mã đơn hàng");

  await releaseExpiredHoldsForScopeStandalone({ userId });

  const [orderLookup] = await db
    .select({
      id: orders.id,
      userId: orders.userId,
      eventId: orders.eventId,
      holdId: orders.holdId,
      totalAmount: orders.totalAmount,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!orderLookup) {
    throw new PaymentServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.");
  }
  if (orderLookup.userId !== userId) {
    throw new PaymentServiceError("FORBIDDEN", "Bạn không có quyền thanh toán đơn hàng này.");
  }

  const gateway = getPaymentGateway();

  let lockInventoryForFree = orderLookup.totalAmount === 0;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const txResult = await db.transaction(async (tx) => {
      const now = new Date();

      // 1. Lock event FOR SHARE
      const [ev] = await tx
        .select({
          id: events.id,
          organizationId: events.organizationId,
          status: events.status,
          archivedAt: events.archivedAt,
        })
        .from(events)
        .where(eq(events.id, orderLookup.eventId))
        .for("share");

      if (!ev || ev.status !== "PUBLISHED" || ev.archivedAt !== null) {
        throw new PaymentServiceError(
          "EVENT_NOT_AVAILABLE",
          "Sự kiện hiện không còn mở bán vé.",
        );
      }

      const [org] = await tx
        .select({ status: organizations.status })
        .from(organizations)
        .where(eq(organizations.id, ev.organizationId))
        .limit(1);

      if (!org || org.status !== "APPROVED") {
        throw new PaymentServiceError(
          "EVENT_NOT_AVAILABLE",
          "Tổ chức sự kiện hiện không khả dụng.",
        );
      }

      // 2. Lock ticket_hold FOR UPDATE
      const [hold] = await tx
        .select({
          id: ticketHolds.id,
          userId: ticketHolds.userId,
          status: ticketHolds.status,
          expiresAt: ticketHolds.expiresAt,
        })
        .from(ticketHolds)
        .where(eq(ticketHolds.id, orderLookup.holdId))
        .for("update");

      if (!hold || hold.userId !== userId) {
        throw new PaymentServiceError("FORBIDDEN", "Lượt giữ chỗ không thuộc về bạn.");
      }
      if (hold.status !== "ACTIVE" || hold.expiresAt.getTime() <= now.getTime()) {
        throw new PaymentServiceError(
          "HOLD_EXPIRED",
          "Lượt giữ chỗ đã hết hạn. Vui lòng chọn lại vé.",
        );
      }

      // 3. If free order path, lock zones (ASC) -> seats (ASC) BEFORE locking orders
      if (lockInventoryForFree) {
        const holdItems = await tx
          .select({
            zoneId: ticketHoldItems.zoneId,
            seatId: ticketHoldItems.seatId,
            quantity: ticketHoldItems.quantity,
          })
          .from(ticketHoldItems)
          .where(eq(ticketHoldItems.holdId, hold.id));

        const standingZoneIds = [
          ...new Set(holdItems.filter((i) => !i.seatId && i.quantity > 0).map((i) => i.zoneId)),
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
          ...new Set(holdItems.filter((i) => i.seatId !== null).map((i) => i.seatId!)),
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
      const [order] = await tx
        .select({
          id: orders.id,
          userId: orders.userId,
          orderCode: orders.orderCode,
          status: orders.status,
          totalAmount: orders.totalAmount,
        })
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update");

      if (!order) {
        throw new PaymentServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.");
      }
      if (order.userId !== userId) {
        throw new PaymentServiceError("FORBIDDEN", "Bạn không có quyền thanh toán đơn hàng này.");
      }
      if (order.status === "PAID" && order.totalAmount === 0) {
        return { kind: "FREE_COMPLETED" as const, orderId: order.id, shouldSendEmail: false };
      }
      if (order.status !== "PENDING_PAYMENT") {
        throw new PaymentServiceError(
          "HOLD_EXPIRED",
          "Đơn hàng không còn ở trạng thái chờ thanh toán.",
        );
      }

      // If order became free between unlocked read and lock, retry with inventory locks
      if (order.totalAmount === 0 && !lockInventoryForFree) {
        return { kind: "RETRY_AS_FREE" as const };
      }

      // Free order instant completion
      if (order.totalAmount === 0) {
        await consumeHoldInventory(tx, hold.id, now);

        await tx
          .update(ticketHolds)
          .set({ status: "CONSUMED", updatedAt: now })
          .where(eq(ticketHolds.id, hold.id));

        await tx
          .update(couponRedemptions)
          .set({ status: "CONSUMED", consumedAt: now })
          .where(
            and(
              eq(couponRedemptions.orderId, order.id),
              eq(couponRedemptions.status, "RESERVED"),
            ),
          );

        await tx
          .update(orders)
          .set({
            status: "PAID",
            acceptedPaymentId: null,
            paidAt: now,
            updatedAt: now,
          })
          .where(eq(orders.id, order.id));

        await issueTicketsForPaidOrder(tx, order.id);

        await appendAuditLog(tx, {
          actorId: userId,
          action: "ORDER_PAID_FREE",
          entityType: "ORDER",
          entityId: order.id,
          metadata: {
            orderCode: order.orderCode,
            totalAmount: 0,
          },
        });

        return { kind: "FREE_COMPLETED" as const, orderId: order.id, shouldSendEmail: true };
      }

      // Paid order: check for reusable PENDING / UNKNOWN payment
      const existingPayments = await tx
        .select({
          id: payments.id,
          txnRef: payments.txnRef,
          provider: payments.provider,
          checkoutUrl: payments.checkoutUrl,
          amount: payments.amount,
          status: payments.status,
          createdAt: payments.createdAt,
        })
        .from(payments)
        .where(
          and(
            eq(payments.orderId, order.id),
            inArray(payments.status, ["PENDING", "UNKNOWN"]),
          ),
        )
        .orderBy(desc(payments.createdAt))
        .limit(1);

      const existing = existingPayments[0];
      if (existing) {
        if (
          existing.provider === gateway.provider &&
          existing.checkoutUrl &&
          existing.amount === order.totalAmount
        ) {
          return {
            kind: "REUSE" as const,
            checkoutUrl: existing.checkoutUrl,
            txnRef: existing.txnRef,
            provider: existing.provider as "PAYOS" | "MOCK",
          };
        }
        if (!existing.checkoutUrl) {
          if (now.getTime() - existing.createdAt.getTime() < 15_000) {
            throw new PaymentServiceError(
              "PAYMENT_IN_PROGRESS",
              "Giao dịch đang được khởi tạo, vui lòng đợi giây lát rồi thử lại.",
            );
          }
          if (existing.status === "PENDING") {
            await tx
              .update(payments)
              .set({ status: "UNKNOWN", updatedAt: now })
              .where(and(eq(payments.id, existing.id), eq(payments.status, "PENDING")));
          }
        }
      }

      const txnRef = generateTxnRef();
      const payosOrderCode = generatePayosOrderCode();

      const [createdPayment] = await tx
        .insert(payments)
        .values({
          orderId: order.id,
          txnRef,
          payosOrderCode,
          provider: gateway.provider,
          checkoutUrl: null,
          amount: order.totalAmount,
          currency: "VND",
          status: "PENDING",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: payments.id });

      if (!createdPayment) {
        throw new PaymentServiceError("GATEWAY_ERROR", "Không thể tạo bản ghi thanh toán.");
      }

      return {
        kind: "CREATED" as const,
        paymentId: createdPayment.id,
        txnRef,
        payosOrderCode,
        amount: order.totalAmount,
        orderCode: order.orderCode,
        orderId: order.id,
        holdExpiresAt: hold.expiresAt,
      };
    });

    if (txResult.kind === "RETRY_AS_FREE") {
      lockInventoryForFree = true;
      continue;
    }

    if (txResult.kind === "FREE_COMPLETED") {
      if (txResult.shouldSendEmail) {
        await sendOrderConfirmationEmailBestEffort(txResult.orderId);
      }
      return { mode: "FREE_COMPLETED", orderId: txResult.orderId };
    }

    if (txResult.kind === "REUSE") {
      return {
        mode: "REDIRECT",
        checkoutUrl: txResult.checkoutUrl,
        txnRef: txResult.txnRef,
        provider: txResult.provider,
      };
    }

    // Outside transaction: create external payment link
    const appUrl = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const returnUrl = `${appUrl}/api/payments/payos/return`;
    const cancelUrl = `${appUrl}/api/payments/payos/cancel`;

    let link: Awaited<ReturnType<typeof gateway.createLink>>;
    try {
      link = await gateway.createLink({
        orderCode: txResult.payosOrderCode,
        txnRef: txResult.txnRef,
        amount: txResult.amount,
        description: txResult.orderCode,
        returnUrl,
        cancelUrl,
        expiredAtEpochSeconds: Math.floor(txResult.holdExpiresAt.getTime() / 1000),
      });
    } catch (err) {
      // Mark the payment FAILED only when gateway.createLink itself threw
      await db
        .update(payments)
        .set({ status: "FAILED", updatedAt: new Date() })
        .where(and(eq(payments.id, txResult.paymentId), eq(payments.status, "PENDING")))
        .catch(() => undefined);

      console.error("[payment/service] gateway.createLink failed:", err);
      throw new PaymentServiceError(
        "GATEWAY_ERROR",
        "Không thể kết nối cổng thanh toán. Vui lòng thử lại sau giây lát.",
      );
    }

    try {
      const savedAt = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(payments)
          .set({
            checkoutUrl: link.checkoutUrl,
            providerReference: link.providerReference,
            updatedAt: savedAt,
          })
          .where(eq(payments.id, txResult.paymentId));

        await appendAuditLog(tx, {
          actorId: userId,
          action: "PAYMENT_INITIATED",
          entityType: "PAYMENT",
          entityId: txResult.paymentId,
          metadata: {
            orderId: txResult.orderId,
            txnRef: txResult.txnRef,
            provider: gateway.provider,
            amount: txResult.amount,
          },
        });
      });

      return {
        mode: "REDIRECT",
        checkoutUrl: link.checkoutUrl,
        txnRef: txResult.txnRef,
        provider: gateway.provider,
      };
    } catch (err) {
      // gateway.createLink already succeeded: never mark a live payment link FAILED
      console.error(
        `[payment/service] Post-createLink DB save failed for paymentId=${txResult.paymentId} txnRef=${txResult.txnRef}:`,
        err,
      );
      throw new PaymentServiceError(
        "GATEWAY_ERROR",
        "Liên kết thanh toán đã được khởi tạo nhưng chưa thể lưu trạng thái. Vui lòng kiểm tra lại đơn hàng sau giây lát.",
      );
    }
  }

  throw new PaymentServiceError("GATEWAY_ERROR", "Không thể khởi tạo thanh toán.");
}

/**
 * Authoritatively applies a captured payment from payOS webhook, return/cancel verification,
 * reconcile cron, or mock simulator.
 * Strictly obeys canonical lock order:
 * `events -> ticket_holds -> zones (ASC) -> seats (ASC) -> orders (ASC) -> payments`.
 */
export async function applyCapturedPayment(
  input: ApplyCapturedPaymentInput,
): Promise<ApplyCapturedPaymentResult> {
  if (input.payosOrderCode === undefined && !input.txnRef) {
    throw new PaymentServiceError(
      "VALIDATION_ERROR",
      "Thiếu mã giao dịch để xác nhận thanh toán.",
    );
  }
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new PaymentServiceError("VALIDATION_ERROR", "Số tiền thanh toán không hợp lệ.");
  }

  const paymentWhere =
    input.payosOrderCode !== undefined
      ? eq(payments.payosOrderCode, input.payosOrderCode)
      : eq(payments.txnRef, input.txnRef!);

  const [lookup] = await db
    .select({
      paymentId: payments.id,
      orderId: payments.orderId,
      eventId: orders.eventId,
      holdId: orders.holdId,
    })
    .from(payments)
    .innerJoin(orders, eq(payments.orderId, orders.id))
    .where(paymentWhere)
    .limit(1);

  if (!lookup) {
    throw new PaymentServiceError("PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch thanh toán.");
  }

  const txOutcome = await db.transaction(async (tx) => {
    const now = new Date();

    // 1. Lock event FOR SHARE
    const [ev] = await tx
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(eq(events.id, lookup.eventId))
      .for("share");

    // 2. Lock hold FOR UPDATE
    const [hold] = await tx
      .select({
        id: ticketHolds.id,
        status: ticketHolds.status,
        expiresAt: ticketHolds.expiresAt,
      })
      .from(ticketHolds)
      .where(eq(ticketHolds.id, lookup.holdId))
      .for("update");

    // 3. Only lock zones/seats (ASC) if hold is still ACTIVE and unexpired & event PUBLISHED
    // (Late / duplicate compensation NEVER touches seats or zones!)
    const canPotentiallyCaptureStandard =
      !!ev &&
      ev.status === "PUBLISHED" &&
      !!hold &&
      hold.status === "ACTIVE" &&
      hold.expiresAt.getTime() > now.getTime();

    if (canPotentiallyCaptureStandard) {
      const holdItems = await tx
        .select({
          zoneId: ticketHoldItems.zoneId,
          seatId: ticketHoldItems.seatId,
          quantity: ticketHoldItems.quantity,
        })
        .from(ticketHoldItems)
        .where(eq(ticketHoldItems.holdId, hold.id));

      const standingZoneIds = [
        ...new Set(holdItems.filter((i) => !i.seatId && i.quantity > 0).map((i) => i.zoneId)),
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
        ...new Set(holdItems.filter((i) => i.seatId !== null).map((i) => i.seatId!)),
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
    const [order] = await tx
      .select({
        id: orders.id,
        userId: orders.userId,
        orderCode: orders.orderCode,
        status: orders.status,
        acceptedPaymentId: orders.acceptedPaymentId,
        totalAmount: orders.totalAmount,
      })
      .from(orders)
      .where(eq(orders.id, lookup.orderId))
      .for("update");

    // 5. Lock payment FOR UPDATE
    const [payment] = await tx
      .select({
        id: payments.id,
        orderId: payments.orderId,
        txnRef: payments.txnRef,
        amount: payments.amount,
        status: payments.status,
        providerReference: payments.providerReference,
      })
      .from(payments)
      .where(eq(payments.id, lookup.paymentId))
      .for("update");

    if (!order || !payment) {
      throw new PaymentServiceError("PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch thanh toán.");
    }

    if (payment.amount !== input.amount) {
      throw new PaymentServiceError(
        "AMOUNT_MISMATCH",
        `Số tiền thanh toán không khớp (kỳ vọng ${payment.amount}, nhận ${input.amount}).`,
      );
    }

    // Idempotent replay of accepted payment
    if (payment.status === "CAPTURED" && order.acceptedPaymentId === payment.id) {
      return {
        outcome: "ALREADY_PAID" as const,
        orderId: order.id,
        shouldSendEmail: false,
      };
    }

    // Standard capture path
    if (canPotentiallyCaptureStandard && order.status === "PENDING_PAYMENT") {
      await tx
        .update(payments)
        .set({
          status: "CAPTURED",
          capturedAt: now,
          providerReference: input.providerReference,
          updatedAt: now,
        })
        .where(eq(payments.id, payment.id));

      await consumeHoldInventory(tx, hold.id, now);

      await tx
        .update(ticketHolds)
        .set({ status: "CONSUMED", updatedAt: now })
        .where(eq(ticketHolds.id, hold.id));

      await tx
        .update(couponRedemptions)
        .set({ status: "CONSUMED", consumedAt: now })
        .where(
          and(
            eq(couponRedemptions.orderId, order.id),
            eq(couponRedemptions.status, "RESERVED"),
          ),
        );

      await tx
        .update(orders)
        .set({
          status: "PAID",
          acceptedPaymentId: payment.id,
          paidAt: now,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id));

      await issueTicketsForPaidOrder(tx, order.id);

      await appendAuditLog(tx, {
        actorId: order.userId,
        action: "PAYMENT_CAPTURED",
        entityType: "ORDER",
        entityId: order.id,
        metadata: {
          paymentId: payment.id,
          txnRef: payment.txnRef,
          amount: payment.amount,
          providerReference: input.providerReference,
        },
      });

      return {
        outcome: "PAID" as const,
        orderId: order.id,
        shouldSendEmail: true,
      };
    }

    // Late or duplicate capture -> PAYMENT_COMPENSATION (NEVER touches inventory or tickets!)
    if (payment.status !== "CAPTURED") {
      await tx
        .update(payments)
        .set({
          status: "CAPTURED",
          capturedAt: now,
          providerReference: input.providerReference,
          updatedAt: now,
        })
        .where(eq(payments.id, payment.id));
    }

    const [createdRefund] = await tx
      .insert(refunds)
      .values({
        orderId: order.id,
        paymentId: payment.id,
        purpose: "PAYMENT_COMPENSATION",
        reason: "Thanh toán đến sau khi đơn hàng hết hạn hoặc đã được xử lý.",
        amount: payment.amount,
        status: "PROCESSING",
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({
        target: refunds.paymentId,
        where: sql`${refunds.purpose} = 'PAYMENT_COMPENSATION' AND ${refunds.status} IN ('PROCESSING', 'NEEDS_RECONCILIATION', 'COMPLETED')`,
      })
      .returning({ id: refunds.id });

    if (createdRefund) {
      await tx.insert(refundTransfers).values({
        refundId: createdRefund.id,
        attemptNo: 1,
        status: "PENDING",
        createdAt: now,
      });

      await appendAuditLog(tx, {
        actorId: null,
        action: "PAYMENT_COMPENSATION_CREATED",
        entityType: "REFUND",
        entityId: createdRefund.id,
        metadata: {
          orderId: order.id,
          paymentId: payment.id,
          amount: payment.amount,
          orderStatus: order.status,
          holdStatus: hold?.status ?? null,
          eventStatus: ev?.status ?? null,
        },
      });
    }

    return {
      outcome: "COMPENSATION_CREATED" as const,
      orderId: order.id,
      shouldSendEmail: false,
    };
  });

  if (txOutcome.shouldSendEmail) {
    await sendOrderConfirmationEmailBestEffort(txOutcome.orderId);
  }

  return {
    outcome: txOutcome.outcome,
    orderId: txOutcome.orderId,
  };
}

/**
 * Transitions a PENDING or UNKNOWN payment to FAILED. Never downgrades CAPTURED.
 */
export async function markPaymentFailed(input: {
  txnRef?: string;
  payosOrderCode?: number;
  reason?: string;
}): Promise<{ updated: boolean; orderId: string | null }> {
  if (input.payosOrderCode === undefined && !input.txnRef) {
    return { updated: false, orderId: null };
  }

  const paymentWhere =
    input.payosOrderCode !== undefined
      ? eq(payments.payosOrderCode, input.payosOrderCode)
      : eq(payments.txnRef, input.txnRef!);

  return db.transaction(async (tx) => {
    const [payment] = await tx
      .select({
        id: payments.id,
        orderId: payments.orderId,
        status: payments.status,
      })
      .from(payments)
      .where(paymentWhere)
      .for("update");

    if (!payment) {
      return { updated: false, orderId: null };
    }

    if (payment.status === "CAPTURED" || payment.status === "FAILED") {
      return { updated: false, orderId: payment.orderId };
    }

    const now = new Date();
    await tx
      .update(payments)
      .set({
        status: "FAILED",
        updatedAt: now,
      })
      .where(
        and(
          eq(payments.id, payment.id),
          inArray(payments.status, ["PENDING", "UNKNOWN"]),
        ),
      );

    await appendAuditLog(tx, {
      actorId: null,
      action: "PAYMENT_FAILED",
      entityType: "PAYMENT",
      entityId: payment.id,
      metadata: {
        orderId: payment.orderId,
        reason: input.reason ?? null,
      },
    });

    return { updated: true, orderId: payment.orderId };
  });
}

/**
 * Reconciles stale PENDING / UNKNOWN payOS payments created at least 2 minutes ago.
 */
export async function reconcilePendingPaymentsBatch(
  limit = 50,
): Promise<ReconcileBatchStats> {
  const stats: ReconcileBatchStats = {
    checked: 0,
    captured: 0,
    compensated: 0,
    failed: 0,
    stillPending: 0,
    errors: 0,
  };

  const gateway = getPaymentGateway();
  if (gateway.provider !== "PAYOS") {
    return stats;
  }

  const safeLimit = Number.isFinite(limit)
    ? Math.max(1, Math.min(Math.floor(limit), 200))
    : 50;

  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
  const candidates = await db
    .select({
      id: payments.id,
      payosOrderCode: payments.payosOrderCode,
      amount: payments.amount,
      providerReference: payments.providerReference,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(
      and(
        eq(payments.provider, "PAYOS"),
        inArray(payments.status, ["PENDING", "UNKNOWN"]),
        isNotNull(payments.payosOrderCode),
        lte(payments.createdAt, twoMinutesAgo),
      ),
    )
    .orderBy(asc(payments.createdAt))
    .limit(safeLimit);

  for (const row of candidates) {
    if (row.payosOrderCode === null) continue;
    stats.checked += 1;

    try {
      const status = await gateway.queryStatus(row.payosOrderCode, row.amount);
      if (status.status === "CAPTURED") {
        const res = await applyCapturedPayment({
          payosOrderCode: row.payosOrderCode,
          amount: status.amountPaid ?? row.amount,
          providerReference:
            status.providerReference ?? row.providerReference ?? String(row.payosOrderCode),
        });
        if (res.outcome === "COMPENSATION_CREATED") {
          stats.compensated += 1;
        } else {
          stats.captured += 1;
        }
      } else if (status.status === "FAILED") {
        await markPaymentFailed({
          payosOrderCode: row.payosOrderCode,
          reason: "RECONCILE_PROVIDER_FAILED",
        });
        stats.failed += 1;
      } else {
        stats.stillPending += 1;
      }
    } catch (err) {
      const ageMs = Date.now() - row.createdAt.getTime();
      if (isNotFoundGatewayError(err) && ageMs >= 30 * 60 * 1000) {
        await markPaymentFailed({
          payosOrderCode: row.payosOrderCode,
          reason: "RECONCILE_LINK_NOT_FOUND_30M",
        });
        stats.failed += 1;
      } else {
        console.error(
          `[payment/reconcile] Failed checking orderCode=${row.payosOrderCode}:`,
          err,
        );
        stats.errors += 1;
      }
    }
  }

  return stats;
}

/**
 * Looks up a payment by its payOS orderCode (used by return/cancel route handlers).
 */
export async function findPaymentByPayosOrderCode(payosOrderCode: number): Promise<{
  id: string;
  orderId: string;
  txnRef: string;
  amount: number;
  status: string;
  provider: string;
  providerReference: string | null;
} | null> {
  if (!Number.isSafeInteger(payosOrderCode) || payosOrderCode <= 0) {
    return null;
  }

  const [row] = await db
    .select({
      id: payments.id,
      orderId: payments.orderId,
      txnRef: payments.txnRef,
      amount: payments.amount,
      status: payments.status,
      provider: payments.provider,
      providerReference: payments.providerReference,
    })
    .from(payments)
    .where(eq(payments.payosOrderCode, payosOrderCode))
    .limit(1);

  return row ?? null;
}

/**
 * Authoritatively verifies a payOS return/cancel redirect by querying the gateway API
 * (never trusting URL query params like `status=PAID`), updates DB state accordingly,
 * and returns the associated orderId for redirecting to `/payments/result`.
 */
export async function handlePayosRedirectCallback(
  rawOrderCode: string | null,
  source: "return" | "cancel",
): Promise<string | null> {
  if (!rawOrderCode || !/^\d+$/.test(rawOrderCode.trim())) {
    return null;
  }
  const orderCode = Number(rawOrderCode.trim());
  if (!Number.isSafeInteger(orderCode) || orderCode <= 0) {
    return null;
  }

  const payment = await findPaymentByPayosOrderCode(orderCode);
  if (!payment) {
    return null;
  }

  if (payment.status !== "CAPTURED") {
    const gateway = getPaymentGateway();
    try {
      const status = await gateway.queryStatus(orderCode, payment.amount);
      if (status.status === "CAPTURED") {
        await applyCapturedPayment({
          payosOrderCode: orderCode,
          amount: status.amountPaid ?? payment.amount,
          providerReference:
            status.providerReference ?? payment.providerReference ?? String(orderCode),
        });
      } else if (status.status === "FAILED") {
        await markPaymentFailed({
          payosOrderCode: orderCode,
          reason: source === "cancel" ? "PAYOS_USER_CANCELLED" : "PAYOS_RETURN_FAILED",
        });
      }
    } catch (err) {
      console.error(
        `[payment/${source}] Authoritative gateway.queryStatus failed for orderCode=${orderCode}:`,
        err,
      );
    }
  }

  return payment.orderId;
}

/**
 * Loads mock payment screen details for the authenticated owner (gated to PAYMENT_PROVIDER === "mock").
 */
export async function getMockPaymentViewForUser(
  userId: string,
  txnRef: string,
): Promise<MockPaymentView | null> {
  if (getEnv().PAYMENT_PROVIDER !== "mock") {
    return null;
  }
  if (!uuidSchema.safeParse(userId).success || !txnRef.trim()) {
    return null;
  }

  const [row] = await db
    .select({
      paymentId: payments.id,
      txnRef: payments.txnRef,
      provider: payments.provider,
      paymentStatus: payments.status,
      amount: payments.amount,
      orderId: orders.id,
      orderUserId: orders.userId,
      orderCode: orders.orderCode,
      orderStatus: orders.status,
      eventTitle: events.title,
      eventStartTime: events.startTime,
      venueName: events.venueName,
      holdExpiresAt: ticketHolds.expiresAt,
    })
    .from(payments)
    .innerJoin(orders, eq(payments.orderId, orders.id))
    .innerJoin(events, eq(orders.eventId, events.id))
    .innerJoin(ticketHolds, eq(orders.holdId, ticketHolds.id))
    .where(and(eq(payments.txnRef, txnRef.trim()), eq(payments.provider, "MOCK")))
    .limit(1);

  if (!row || row.orderUserId !== userId) {
    return null;
  }

  return {
    paymentId: row.paymentId,
    txnRef: row.txnRef,
    provider: "MOCK",
    paymentStatus: row.paymentStatus as MockPaymentView["paymentStatus"],
    amount: row.amount,
    orderId: row.orderId,
    orderCode: row.orderCode,
    orderStatus: row.orderStatus as MockPaymentView["orderStatus"],
    eventTitle: row.eventTitle,
    eventStartTime: row.eventStartTime,
    venueName: row.venueName,
    holdExpiresAt: row.holdExpiresAt,
  };
}

/**
 * Completes or fails a MOCK payment on behalf of the verified order owner.
 */
export async function completeMockPaymentForUser(
  userId: string,
  txnRef: string,
  outcome: "SUCCESS" | "FAIL",
): Promise<{ orderId: string; result: "PAID" | "ALREADY_PAID" | "COMPENSATION_CREATED" | "FAILED" }> {
  if (getEnv().PAYMENT_PROVIDER !== "mock") {
    throw new PaymentServiceError(
      "MOCK_DISABLED",
      "Chế độ thanh toán giả lập không được bật trong môi trường này.",
    );
  }
  assertUuid(userId, "Mã người dùng");

  const trimmedRef = txnRef.trim();
  if (!trimmedRef) {
    throw new PaymentServiceError("VALIDATION_ERROR", "Mã giao dịch không hợp lệ.");
  }

  const [row] = await db
    .select({
      txnRef: payments.txnRef,
      provider: payments.provider,
      amount: payments.amount,
      providerReference: payments.providerReference,
      orderId: orders.id,
      orderUserId: orders.userId,
    })
    .from(payments)
    .innerJoin(orders, eq(payments.orderId, orders.id))
    .where(eq(payments.txnRef, trimmedRef))
    .limit(1);

  if (!row || row.provider !== "MOCK") {
    throw new PaymentServiceError("PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch giả lập.");
  }
  if (row.orderUserId !== userId) {
    throw new PaymentServiceError("FORBIDDEN", "Bạn không có quyền xác nhận giao dịch này.");
  }

  if (outcome === "SUCCESS") {
    const capture = await applyCapturedPayment({
      txnRef: row.txnRef,
      amount: row.amount,
      providerReference: row.providerReference ?? `MOCK-${row.txnRef}`,
    });
    return { orderId: capture.orderId, result: capture.outcome };
  }

  await markPaymentFailed({
    txnRef: row.txnRef,
    reason: "MOCK_USER_CANCELLED",
  });
  return { orderId: row.orderId, result: "FAILED" };
}

/**
 * Loads authoritative payment result state for `/payments/result?orderId=...`.
 */
export async function getPaymentResultForUser(
  userId: string,
  orderId: string,
): Promise<PaymentResultView | null> {
  if (!uuidSchema.safeParse(userId).success || !uuidSchema.safeParse(orderId).success) {
    return null;
  }

  await releaseExpiredHoldsForScopeStandalone({ userId });

  const [row] = await db
    .select({
      orderId: orders.id,
      orderUserId: orders.userId,
      orderCode: orders.orderCode,
      orderStatus: orders.status,
      subtotalAmount: orders.subtotalAmount,
      discountAmount: orders.discountAmount,
      totalAmount: orders.totalAmount,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
      eventId: events.id,
      eventTitle: events.title,
      eventStartTime: events.startTime,
      venueName: events.venueName,
      holdStatus: ticketHolds.status,
      holdExpiresAt: ticketHolds.expiresAt,
    })
    .from(orders)
    .innerJoin(events, eq(orders.eventId, events.id))
    .innerJoin(ticketHolds, eq(orders.holdId, ticketHolds.id))
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!row || row.orderUserId !== userId) {
    return null;
  }

  const [latestPayment] = await db
    .select({
      txnRef: payments.txnRef,
      provider: payments.provider,
      status: payments.status,
      amount: payments.amount,
    })
    .from(payments)
    .where(eq(payments.orderId, orderId))
    .orderBy(desc(payments.createdAt))
    .limit(1);

  const [compRefund] = await db
    .select({
      id: refunds.id,
      amount: refunds.amount,
      status: refunds.status,
      createdAt: refunds.createdAt,
    })
    .from(refunds)
    .where(
      and(
        eq(refunds.orderId, orderId),
        eq(refunds.purpose, "PAYMENT_COMPENSATION"),
      ),
    )
    .orderBy(desc(refunds.createdAt))
    .limit(1);

  const itemRows = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));

  let ticketCount = 0;
  if (itemRows.length > 0) {
    const [countRow] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(tickets)
      .where(
        inArray(
          tickets.orderItemId,
          itemRows.map((i) => i.id),
        ),
      );
    ticketCount = countRow?.count ?? 0;
  }

  const now = Date.now();
  const holdActive =
    row.holdStatus === "ACTIVE" && row.holdExpiresAt.getTime() > now;

  return {
    orderId: row.orderId,
    orderCode: row.orderCode,
    orderStatus: row.orderStatus as PaymentResultView["orderStatus"],
    subtotalAmount: row.subtotalAmount,
    discountAmount: row.discountAmount,
    totalAmount: row.totalAmount,
    paidAt: row.paidAt,
    createdAt: row.createdAt,
    eventId: row.eventId,
    eventTitle: row.eventTitle,
    eventStartTime: row.eventStartTime,
    venueName: row.venueName,
    holdActive,
    ticketCount,
    latestPayment: latestPayment
      ? {
          txnRef: latestPayment.txnRef,
          provider: latestPayment.provider as "PAYOS" | "MOCK",
          status: latestPayment.status as "PENDING" | "CAPTURED" | "FAILED" | "UNKNOWN",
          amount: latestPayment.amount,
        }
      : null,
    compensationRefund: compRefund ?? null,
  };
}
