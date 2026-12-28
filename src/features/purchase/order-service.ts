import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  couponRedemptions,
  coupons,
  events,
  orderItems,
  orders,
  organizations,
  payments,
  seats,
  ticketHoldItems,
  ticketHolds,
  tickets,
  zones,
} from "@/db/schema";
import { appendAuditLog } from "@/lib/audit";
import {
  allocateTicketPaidAmounts,
  calculateCouponDiscount,
  type TicketPriceUnit,
} from "@/lib/money";
import {
  type DbTransaction,
  releaseExpiredHoldsForScopeStandalone,
} from "./hold-service";
import { uuidSchema } from "./validators";

export type OrderServiceErrorCode =
  | "VALIDATION_ERROR"
  | "NO_ACTIVE_HOLD"
  | "HOLD_EXPIRED"
  | "ORDER_NOT_FOUND"
  | "ORDER_LOCKED_BY_PAYMENT"
  | "COUPON_INVALID"
  | "COUPON_EXHAUSTED"
  | "FORBIDDEN";

export class OrderServiceError extends Error {
  readonly code: OrderServiceErrorCode;

  constructor(code: OrderServiceErrorCode, message: string) {
    super(message);
    this.name = "OrderServiceError";
    this.code = code;
  }
}

export interface SuggestedCouponItem {
  id: string;
  code: string;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  percentageValue: number | null;
  fixedAmount: number | null;
  maxDiscountAmount: number | null;
  discountAmount: number;
  remainingUses: number;
}

export interface AppliedCouponSummary {
  id: string;
  code: string;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  percentageValue: number | null;
  fixedAmount: number | null;
  maxDiscountAmount: number | null;
}

export interface CheckoutOrderItemView {
  id: string;
  zoneId: string;
  zoneName: string;
  seatId: string | null;
  seatLabel: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface CheckoutPendingPaymentView {
  id: string;
  txnRef: string;
  provider: "PAYOS" | "MOCK";
  checkoutUrl: string | null;
  amount: number;
  status: "PENDING" | "UNKNOWN";
}

export interface CheckoutOrderView {
  orderId: string;
  orderCode: string;
  status: "PENDING_PAYMENT" | "PAID" | "CANCELLED" | "EXPIRED";
  holdId: string;
  holdExpiresAt: Date;
  eventId: string;
  eventTitle: string;
  eventStartTime: Date;
  eventEndTime: Date;
  venueName: string;
  venueAddress: string;
  organizationId: string;
  organizationName: string;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  totalQuantity: number;
  items: CheckoutOrderItemView[];
  appliedCoupon: AppliedCouponSummary | null;
  pendingPayment: CheckoutPendingPaymentView | null;
  hasPendingPayment: boolean;
  suggestedCoupons: SuggestedCouponItem[];
}

export interface IssuedTicketRecord {
  id: string;
  orderItemId: string;
  seatId: string | null;
  ticketCode: string;
  paidAmount: number;
  status: string;
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}

function assertUuid(value: string, label: string): void {
  if (!uuidSchema.safeParse(value).success) {
    throw new OrderServiceError("VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
}

export function generateOrderCode(): string {
  return `ORD-${randomBytes(6).toString("hex").toUpperCase()}`;
}

export function generateTicketCode(): string {
  return `TC-${randomBytes(6).toString("hex").toUpperCase()}`;
}

/**
 * Lists currently usable coupons for an organization sorted DESC by actual VND discount
 * on `subtotal` (tie-broken by code ASC).
 */
export async function listSuggestedCoupons(
  orgId: string,
  subtotal: number,
): Promise<SuggestedCouponItem[]> {
  assertUuid(orgId, "Mã tổ chức");
  if (subtotal <= 0) {
    return [];
  }

  const now = new Date();
  const activeCoupons = await db
    .select({
      id: coupons.id,
      code: coupons.code,
      discountType: coupons.discountType,
      percentageValue: coupons.percentageValue,
      fixedAmount: coupons.fixedAmount,
      maxDiscountAmount: coupons.maxDiscountAmount,
      maxUses: coupons.maxUses,
    })
    .from(coupons)
    .where(
      and(
        eq(coupons.organizationId, orgId),
        eq(coupons.active, true),
        lte(coupons.validFrom, now),
        gt(coupons.validTo, now),
      ),
    );

  if (activeCoupons.length === 0) {
    return [];
  }

  const couponIds = activeCoupons.map((c) => c.id);
  const usageRows = await db
    .select({
      couponId: couponRedemptions.couponId,
      usedCount: sql<number>`COUNT(*)::int`,
    })
    .from(couponRedemptions)
    .where(
      and(
        inArray(couponRedemptions.couponId, couponIds),
        or(
          eq(couponRedemptions.status, "CONSUMED"),
          and(
            eq(couponRedemptions.status, "RESERVED"),
            gt(couponRedemptions.expiresAt, now),
          ),
        ),
      ),
    )
    .groupBy(couponRedemptions.couponId);

  const usedByCoupon = new Map(usageRows.map((r) => [r.couponId, r.usedCount]));

  const suggestions: SuggestedCouponItem[] = [];
  for (const c of activeCoupons) {
    const used = usedByCoupon.get(c.id) ?? 0;
    const remainingUses = c.maxUses - used;
    if (remainingUses <= 0) continue;

    const pct = c.percentageValue !== null ? Number(c.percentageValue) : null;
    const discountType = c.discountType as "PERCENTAGE" | "FIXED_AMOUNT";
    const discountAmount = calculateCouponDiscount(subtotal, {
      discountType,
      percentageValue: pct,
      fixedAmount: c.fixedAmount,
      maxDiscountAmount: c.maxDiscountAmount,
    });

    if (discountAmount <= 0) continue;

    suggestions.push({
      id: c.id,
      code: c.code,
      discountType,
      percentageValue: pct,
      fixedAmount: c.fixedAmount,
      maxDiscountAmount: c.maxDiscountAmount,
      discountAmount,
      remainingUses,
    });
  }

  suggestions.sort((a, b) => {
    if (b.discountAmount !== a.discountAmount) {
      return b.discountAmount - a.discountAmount;
    }
    return a.code.localeCompare(b.code);
  });

  return suggestions;
}

async function loadCheckoutOrderView(orderId: string): Promise<CheckoutOrderView | null> {
  const [row] = await db
    .select({
      orderId: orders.id,
      orderCode: orders.orderCode,
      status: orders.status,
      holdId: orders.holdId,
      couponId: orders.couponId,
      subtotalAmount: orders.subtotalAmount,
      discountAmount: orders.discountAmount,
      totalAmount: orders.totalAmount,
      holdExpiresAt: ticketHolds.expiresAt,
      eventId: events.id,
      eventTitle: events.title,
      eventStartTime: events.startTime,
      eventEndTime: events.endTime,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      organizationId: organizations.id,
      organizationName: organizations.name,
    })
    .from(orders)
    .innerJoin(ticketHolds, eq(orders.holdId, ticketHolds.id))
    .innerJoin(events, eq(orders.eventId, events.id))
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!row) {
    return null;
  }

  const itemRows = await db
    .select({
      id: orderItems.id,
      zoneId: orderItems.zoneId,
      zoneName: orderItems.zoneNameSnapshot,
      seatId: orderItems.seatId,
      seatLabel: orderItems.seatLabelSnapshot,
      quantity: orderItems.quantity,
      unitPrice: orderItems.unitPrice,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id));

  let appliedCoupon: AppliedCouponSummary | null = null;
  if (row.couponId) {
    const [c] = await db
      .select({
        id: coupons.id,
        code: coupons.code,
        discountType: coupons.discountType,
        percentageValue: coupons.percentageValue,
        fixedAmount: coupons.fixedAmount,
        maxDiscountAmount: coupons.maxDiscountAmount,
      })
      .from(coupons)
      .where(eq(coupons.id, row.couponId))
      .limit(1);

    if (c) {
      appliedCoupon = {
        id: c.id,
        code: c.code,
        discountType: c.discountType as "PERCENTAGE" | "FIXED_AMOUNT",
        percentageValue: c.percentageValue !== null ? Number(c.percentageValue) : null,
        fixedAmount: c.fixedAmount,
        maxDiscountAmount: c.maxDiscountAmount,
      };
    }
  }

  const activePayments = await db
    .select({
      id: payments.id,
      txnRef: payments.txnRef,
      provider: payments.provider,
      checkoutUrl: payments.checkoutUrl,
      amount: payments.amount,
      status: payments.status,
    })
    .from(payments)
    .where(
      and(
        eq(payments.orderId, orderId),
        inArray(payments.status, ["PENDING", "UNKNOWN"]),
      ),
    )
    .orderBy(desc(payments.createdAt))
    .limit(1);

  const activePayment = activePayments[0] ?? null;
  const suggestedCoupons = await listSuggestedCoupons(row.organizationId, row.subtotalAmount);

  const items: CheckoutOrderItemView[] = itemRows.map((item) => ({
    ...item,
    lineTotal: item.unitPrice * item.quantity,
  }));

  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);

  return {
    orderId: row.orderId,
    orderCode: row.orderCode,
    status: row.status as CheckoutOrderView["status"],
    holdId: row.holdId,
    holdExpiresAt: row.holdExpiresAt,
    eventId: row.eventId,
    eventTitle: row.eventTitle,
    eventStartTime: row.eventStartTime,
    eventEndTime: row.eventEndTime,
    venueName: row.venueName,
    venueAddress: row.venueAddress,
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    subtotalAmount: row.subtotalAmount,
    discountAmount: row.discountAmount,
    totalAmount: row.totalAmount,
    totalQuantity,
    items,
    appliedCoupon,
    pendingPayment: activePayment
      ? {
          id: activePayment.id,
          txnRef: activePayment.txnRef,
          provider: activePayment.provider as "PAYOS" | "MOCK",
          checkoutUrl: activePayment.checkoutUrl,
          amount: activePayment.amount,
          status: activePayment.status as "PENDING" | "UNKNOWN",
        }
      : null,
    hasPendingPayment: activePayment !== null,
    suggestedCoupons,
  };
}

/**
 * Ensures an idempotent 1-to-1 PENDING_PAYMENT order exists for the user's current
 * active unexpired hold. Releases expired holds inline beforehand.
 */
export async function ensureOrderForActiveHold(
  userId: string,
): Promise<CheckoutOrderView | null> {
  assertUuid(userId, "Mã người dùng");

  // Always release expired holds in standalone short transactions BEFORE opening checkout tx
  await releaseExpiredHoldsForScopeStandalone({ userId });

  let orderId: string | null = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      orderId = await db.transaction(async (tx) => {
        const now = new Date();
        const [hold] = await tx
          .select({
            id: ticketHolds.id,
            userId: ticketHolds.userId,
            eventId: ticketHolds.eventId,
            status: ticketHolds.status,
            expiresAt: ticketHolds.expiresAt,
          })
          .from(ticketHolds)
          .where(
            and(
              eq(ticketHolds.userId, userId),
              eq(ticketHolds.status, "ACTIVE"),
              gt(ticketHolds.expiresAt, now),
            ),
          )
          .limit(1)
          .for("update");

        if (!hold) {
          return null;
        }

        const [existingOrder] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(eq(orders.holdId, hold.id))
          .limit(1);

        if (existingOrder) {
          return existingOrder.id;
        }

        const holdItems = await tx
          .select({
            id: ticketHoldItems.id,
            zoneId: ticketHoldItems.zoneId,
            zoneName: zones.name,
            seatId: ticketHoldItems.seatId,
            seatLabel: seats.label,
            quantity: ticketHoldItems.quantity,
            unitPrice: ticketHoldItems.unitPrice,
          })
          .from(ticketHoldItems)
          .innerJoin(zones, eq(ticketHoldItems.zoneId, zones.id))
          .leftJoin(seats, eq(ticketHoldItems.seatId, seats.id))
          .where(eq(ticketHoldItems.holdId, hold.id))
          .orderBy(asc(ticketHoldItems.id));

        if (holdItems.length === 0) {
          throw new OrderServiceError(
            "NO_ACTIVE_HOLD",
            "Lượt giữ chỗ không có vé hợp lệ.",
          );
        }

        const subtotalAmount = holdItems.reduce(
          (sum, item) => sum + item.unitPrice * item.quantity,
          0,
        );
        const orderCode = generateOrderCode();

        const [createdOrder] = await tx
          .insert(orders)
          .values({
            userId,
            eventId: hold.eventId,
            holdId: hold.id,
            couponId: null,
            acceptedPaymentId: null,
            orderCode,
            subtotalAmount,
            discountAmount: 0,
            totalAmount: subtotalAmount,
            status: "PENDING_PAYMENT",
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: orders.id });

        if (!createdOrder) {
          throw new OrderServiceError("VALIDATION_ERROR", "Không thể khởi tạo đơn hàng.");
        }

        await tx.insert(orderItems).values(
          holdItems.map((item) => ({
            orderId: createdOrder.id,
            zoneId: item.zoneId,
            seatId: item.seatId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            zoneNameSnapshot: item.zoneName,
            seatLabelSnapshot: item.seatLabel,
          })),
        );

        await appendAuditLog(tx, {
          actorId: userId,
          action: "ORDER_CREATED",
          entityType: "ORDER",
          entityId: createdOrder.id,
          metadata: {
            holdId: hold.id,
            eventId: hold.eventId,
            orderCode,
            subtotalAmount,
          },
        });

        return createdOrder.id;
      });
      break;
    } catch (err) {
      if (isPgUniqueViolation(err) && attempt === 0) {
        continue;
      }
      throw err;
    }
  }

  if (!orderId) {
    return null;
  }

  return loadCheckoutOrderView(orderId);
}

/**
 * Applies a coupon code (or removes the active coupon when `couponCode === null`)
 * to a PENDING_PAYMENT order owned by `userId`.
 * Canonical lock order: ticket_holds -> orders -> coupons.
 */
export async function applyOrRemoveCoupon(
  userId: string,
  orderId: string,
  couponCode: string | null,
): Promise<CheckoutOrderView> {
  assertUuid(userId, "Mã người dùng");
  assertUuid(orderId, "Mã đơn hàng");

  await releaseExpiredHoldsForScopeStandalone({ userId });

  const [orderLookup] = await db
    .select({
      id: orders.id,
      userId: orders.userId,
      holdId: orders.holdId,
      eventId: orders.eventId,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!orderLookup) {
    throw new OrderServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.");
  }
  if (orderLookup.userId !== userId) {
    throw new OrderServiceError("FORBIDDEN", "Bạn không có quyền thao tác trên đơn hàng này.");
  }

  await db.transaction(async (tx) => {
    const now = new Date();

    // Canonical lock order: ticket_holds -> orders -> coupons
    const [hold] = await tx
      .select({
        id: ticketHolds.id,
        status: ticketHolds.status,
        expiresAt: ticketHolds.expiresAt,
      })
      .from(ticketHolds)
      .where(eq(ticketHolds.id, orderLookup.holdId))
      .for("update");

    const [order] = await tx
      .select({
        id: orders.id,
        userId: orders.userId,
        eventId: orders.eventId,
        status: orders.status,
        subtotalAmount: orders.subtotalAmount,
        couponId: orders.couponId,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");

    if (!order) {
      throw new OrderServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.");
    }
    if (order.userId !== userId) {
      throw new OrderServiceError("FORBIDDEN", "Bạn không có quyền thao tác trên đơn hàng này.");
    }
    if (
      order.status !== "PENDING_PAYMENT" ||
      !hold ||
      hold.status !== "ACTIVE" ||
      hold.expiresAt.getTime() <= now.getTime()
    ) {
      throw new OrderServiceError(
        "HOLD_EXPIRED",
        "Lượt giữ chỗ đã hết hạn hoặc đơn hàng không còn ở trạng thái chờ thanh toán.",
      );
    }

    // Lock out coupon changes when a PENDING or UNKNOWN payment exists
    const [activePayment] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(
        and(
          eq(payments.orderId, order.id),
          inArray(payments.status, ["PENDING", "UNKNOWN"]),
        ),
      )
      .limit(1);

    if (activePayment) {
      throw new OrderServiceError(
        "ORDER_LOCKED_BY_PAYMENT",
        "Đơn hàng đang có giao dịch thanh toán chờ xử lý, không thể thay đổi mã giảm giá.",
      );
    }

    if (couponCode === null) {
      await tx
        .update(couponRedemptions)
        .set({
          status: "RELEASED",
          releasedAt: now,
        })
        .where(
          and(
            eq(couponRedemptions.orderId, order.id),
            eq(couponRedemptions.status, "RESERVED"),
          ),
        );

      await tx
        .update(orders)
        .set({
          couponId: null,
          discountAmount: 0,
          totalAmount: order.subtotalAmount,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id));

      return;
    }

    const normalizedCode = couponCode.trim().toUpperCase();
    if (!normalizedCode) {
      throw new OrderServiceError("COUPON_INVALID", "Vui lòng nhập mã giảm giá hợp lệ.");
    }

    const [ev] = await tx
      .select({
        organizationId: events.organizationId,
        status: events.status,
        archivedAt: events.archivedAt,
        organizationStatus: organizations.status,
      })
      .from(events)
      .innerJoin(organizations, eq(events.organizationId, organizations.id))
      .where(eq(events.id, order.eventId))
      .limit(1);

    if (
      !ev ||
      ev.status !== "PUBLISHED" ||
      ev.archivedAt !== null ||
      ev.organizationStatus !== "APPROVED"
    ) {
      throw new OrderServiceError(
        "COUPON_INVALID",
        "Sự kiện hiện không mở bán hoặc không còn khả dụng để áp dụng mã giảm giá.",
      );
    }

    const [coupon] = await tx
      .select({
        id: coupons.id,
        organizationId: coupons.organizationId,
        code: coupons.code,
        discountType: coupons.discountType,
        percentageValue: coupons.percentageValue,
        fixedAmount: coupons.fixedAmount,
        maxDiscountAmount: coupons.maxDiscountAmount,
        maxUses: coupons.maxUses,
        validFrom: coupons.validFrom,
        validTo: coupons.validTo,
        active: coupons.active,
      })
      .from(coupons)
      .where(
        and(
          eq(coupons.organizationId, ev.organizationId),
          sql`UPPER(${coupons.code}) = ${normalizedCode}`,
        ),
      )
      .for("update");

    if (
      !coupon ||
      !coupon.active ||
      now.getTime() < coupon.validFrom.getTime() ||
      now.getTime() >= coupon.validTo.getTime()
    ) {
      throw new OrderServiceError(
        "COUPON_INVALID",
        "Mã giảm giá không tồn tại, đã hết hạn hoặc không áp dụng cho sự kiện này.",
      );
    }

    const [usage] = await tx
      .select({
        usedCount: sql<number>`COUNT(*)::int`,
      })
      .from(couponRedemptions)
      .where(
        and(
          eq(couponRedemptions.couponId, coupon.id),
          ne(couponRedemptions.orderId, order.id),
          or(
            eq(couponRedemptions.status, "CONSUMED"),
            and(
              eq(couponRedemptions.status, "RESERVED"),
              gt(couponRedemptions.expiresAt, now),
            ),
          ),
        ),
      );

    if ((usage?.usedCount ?? 0) >= coupon.maxUses) {
      throw new OrderServiceError("COUPON_EXHAUSTED", "Mã giảm giá đã hết lượt sử dụng.");
    }

    const discount = calculateCouponDiscount(order.subtotalAmount, {
      discountType: coupon.discountType as "PERCENTAGE" | "FIXED_AMOUNT",
      percentageValue: coupon.percentageValue !== null ? Number(coupon.percentageValue) : null,
      fixedAmount: coupon.fixedAmount,
      maxDiscountAmount: coupon.maxDiscountAmount,
    });

    if (discount <= 0) {
      throw new OrderServiceError(
        "COUPON_INVALID",
        "Mã giảm giá không áp dụng được cho tổng giá trị đơn hàng hiện tại.",
      );
    }

    const [existingRedemption] = await tx
      .select({ id: couponRedemptions.id })
      .from(couponRedemptions)
      .where(eq(couponRedemptions.orderId, order.id))
      .limit(1);

    if (existingRedemption) {
      await tx
        .update(couponRedemptions)
        .set({
          couponId: coupon.id,
          status: "RESERVED",
          reservedAt: now,
          expiresAt: hold.expiresAt,
          consumedAt: null,
          releasedAt: null,
        })
        .where(eq(couponRedemptions.id, existingRedemption.id));
    } else {
      await tx.insert(couponRedemptions).values({
        couponId: coupon.id,
        orderId: order.id,
        status: "RESERVED",
        reservedAt: now,
        expiresAt: hold.expiresAt,
      });
    }

    await tx
      .update(orders)
      .set({
        couponId: coupon.id,
        discountAmount: discount,
        totalAmount: order.subtotalAmount - discount,
        updatedAt: now,
      })
      .where(eq(orders.id, order.id));
  });

  const view = await loadCheckoutOrderView(orderId);
  if (!view) {
    throw new OrderServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng sau khi cập nhật.");
  }
  return view;
}

/**
 * Deterministically allocates per-ticket paidAmount using largest-remainder allocation
 * and inserts ACTIVE tickets for a PAID order.
 */
export async function issueTicketsForPaidOrder(
  tx: DbTransaction,
  orderId: string,
): Promise<IssuedTicketRecord[]> {
  const [order] = await tx
    .select({
      id: orders.id,
      subtotalAmount: orders.subtotalAmount,
      discountAmount: orders.discountAmount,
      totalAmount: orders.totalAmount,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!order) {
    throw new OrderServiceError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng để phát hành vé.");
  }

  const items = await tx
    .select({
      id: orderItems.id,
      seatId: orderItems.seatId,
      quantity: orderItems.quantity,
      unitPrice: orderItems.unitPrice,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id));

  const units: TicketPriceUnit[] = [];
  const seatIdByItemId = new Map<string, string | null>();

  for (const item of items) {
    seatIdByItemId.set(item.id, item.seatId);
    for (let ordinal = 0; ordinal < item.quantity; ordinal += 1) {
      units.push({
        orderItemId: item.id,
        ordinal,
        unitPrice: item.unitPrice,
      });
    }
  }

  const allocated = allocateTicketPaidAmounts(units, order.discountAmount);
  const sumPaid = allocated.reduce((sum, u) => sum + u.paidAmount, 0);
  if (sumPaid !== order.totalAmount) {
    throw new Error(
      `Ticket paid_amount invariant failed for order ${orderId}: sum=${sumPaid} !== total=${order.totalAmount}`,
    );
  }

  if (allocated.length === 0) {
    return [];
  }

  const issuedAt = new Date();
  const inserted = await tx
    .insert(tickets)
    .values(
      allocated.map((u) => ({
        orderItemId: u.orderItemId,
        seatId: seatIdByItemId.get(u.orderItemId) ?? null,
        ticketCode: generateTicketCode(),
        paidAmount: u.paidAmount,
        status: "ACTIVE",
        issuedAt,
      })),
    )
    .returning({
      id: tickets.id,
      orderItemId: tickets.orderItemId,
      seatId: tickets.seatId,
      ticketCode: tickets.ticketCode,
      paidAmount: tickets.paidAmount,
      status: tickets.status,
    });

  return inserted;
}
