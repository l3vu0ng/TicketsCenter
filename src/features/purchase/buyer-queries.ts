import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  coupons,
  events,
  orderItems,
  orders,
  organizations,
  payments,
  refunds,
  ticketHolds,
  tickets,
  users,
} from "@/db/schema";
import { releaseExpiredHoldsForScopeStandalone } from "./hold-service";
import { uuidSchema } from "./validators";

export type OrderStatus = "PENDING_PAYMENT" | "PAID" | "CANCELLED" | "EXPIRED";
export type TicketStatus = "ACTIVE" | "USED" | "REFUND_PENDING" | "REFUNDED" | "INVALIDATED";

const ORDER_STATUS_SET = new Set<OrderStatus>([
  "PENDING_PAYMENT",
  "PAID",
  "CANCELLED",
  "EXPIRED",
]);

const TICKET_STATUS_SET = new Set<TicketStatus>([
  "ACTIVE",
  "USED",
  "REFUND_PENDING",
  "REFUNDED",
  "INVALIDATED",
]);

export const DEFAULT_BUYER_PAGE_SIZE = 10;
export const DEFAULT_TICKET_PAGE_SIZE = 9;
export const MAX_BUYER_PAGE_SIZE = 50;
export const MAX_BUYER_PAGE = 10_000;
const PAGE_PARAM_RE = /^\d+$/;

export function parsePageParam(raw?: string | string[]): number {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  if (!value || !PAGE_PARAM_RE.test(value)) {
    return 1;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_BUYER_PAGE) {
    return 1;
  }
  return parsed;
}

export function parseOrderStatusFilter(raw?: string): OrderStatus | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toUpperCase() as OrderStatus;
  return ORDER_STATUS_SET.has(normalized) ? normalized : undefined;
}

export function parseTicketStatusFilter(raw?: string): TicketStatus | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toUpperCase() as TicketStatus;
  return TICKET_STATUS_SET.has(normalized) ? normalized : undefined;
}

export function buildTicketQrLabel(
  eventTitle: string,
  zoneName: string,
  seatLabel: string | null,
): string {
  return `${eventTitle} - ${zoneName}${seatLabel ? ` / ${seatLabel}` : ""}`;
}

function normalizePagination(
  page?: number,
  pageSize?: number,
  defaultPageSize = DEFAULT_BUYER_PAGE_SIZE,
): { page: number; pageSize: number; offset: number } {
  const safePage =
    typeof page === "number" && Number.isSafeInteger(page) && page >= 1
      ? Math.min(page, MAX_BUYER_PAGE)
      : 1;
  const safePageSize =
    typeof pageSize === "number" && Number.isSafeInteger(pageSize) && pageSize >= 1
      ? Math.min(pageSize, MAX_BUYER_PAGE_SIZE)
      : defaultPageSize;
  return {
    page: safePage,
    pageSize: safePageSize,
    offset: (safePage - 1) * safePageSize,
  };
}

export interface BuyerOrderPaymentSummary {
  id: string;
  txnRef: string;
  provider: "PAYOS" | "MOCK";
  amount: number;
  status: "PENDING" | "CAPTURED" | "FAILED" | "UNKNOWN";
  capturedAt: Date | null;
  createdAt: Date;
}

export interface BuyerOrderListItem {
  id: string;
  orderCode: string;
  status: OrderStatus;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAt: Date | null;
  createdAt: Date;
  couponCode: string | null;
  eventId: string;
  eventTitle: string;
  venueName: string;
  startTime: Date;
  itemCount: number;
  holdActive: boolean;
  latestPayment: BuyerOrderPaymentSummary | null;
}

export interface BuyerOrderListResult {
  items: BuyerOrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listBuyerOrders(
  userId: string,
  params: { status?: string; page?: number; pageSize?: number } = {},
): Promise<BuyerOrderListResult> {
  if (!uuidSchema.safeParse(userId).success) {
    return {
      items: [],
      total: 0,
      page: 1,
      pageSize: DEFAULT_BUYER_PAGE_SIZE,
      totalPages: 1,
    };
  }

  // Release any expired holds owned by this user so PENDING_PAYMENT status stays accurate
  await releaseExpiredHoldsForScopeStandalone({ userId });

  const statusFilter = parseOrderStatusFilter(params.status);
  const { page, pageSize, offset } = normalizePagination(
    params.page,
    params.pageSize,
    DEFAULT_BUYER_PAGE_SIZE,
  );

  const conditions = [eq(orders.userId, userId)];
  if (statusFilter) {
    conditions.push(eq(orders.status, statusFilter));
  }
  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(orders)
    .where(whereClause);

  const total = Number(countRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0 || offset >= total) {
    return { items: [], total, page, pageSize, totalPages };
  }

  const now = new Date();
  const rows = await db
    .select({
      id: orders.id,
      orderCode: orders.orderCode,
      status: orders.status,
      subtotalAmount: orders.subtotalAmount,
      discountAmount: orders.discountAmount,
      totalAmount: orders.totalAmount,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
      couponCode: coupons.code,
      eventId: events.id,
      eventTitle: events.title,
      venueName: events.venueName,
      startTime: events.startTime,
      holdStatus: ticketHolds.status,
      holdExpiresAt: ticketHolds.expiresAt,
    })
    .from(orders)
    .innerJoin(events, eq(orders.eventId, events.id))
    .leftJoin(coupons, eq(orders.couponId, coupons.id))
    .leftJoin(ticketHolds, eq(orders.holdId, ticketHolds.id))
    .where(whereClause)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(pageSize)
    .offset(offset);

  if (rows.length === 0) {
    return { items: [], total, page, pageSize, totalPages };
  }

  const orderIds = rows.map((r) => r.id);

  const [itemCountRows, paymentRows] = await Promise.all([
    db
      .select({
        orderId: orderItems.orderId,
        itemCount: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
      })
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds))
      .groupBy(orderItems.orderId),
    db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        txnRef: payments.txnRef,
        provider: payments.provider,
        amount: payments.amount,
        status: payments.status,
        capturedAt: payments.capturedAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(inArray(payments.orderId, orderIds))
      .orderBy(desc(payments.createdAt), desc(payments.id)),
  ]);

  const itemCountByOrder = new Map<string, number>();
  for (const row of itemCountRows) {
    itemCountByOrder.set(row.orderId, Number(row.itemCount));
  }

  const latestPaymentByOrder = new Map<string, BuyerOrderPaymentSummary>();
  for (const p of paymentRows) {
    if (!latestPaymentByOrder.has(p.orderId)) {
      latestPaymentByOrder.set(p.orderId, {
        id: p.id,
        txnRef: p.txnRef,
        provider: p.provider as "PAYOS" | "MOCK",
        amount: Number(p.amount),
        status: p.status as BuyerOrderPaymentSummary["status"],
        capturedAt: p.capturedAt,
        createdAt: p.createdAt,
      });
    }
  }

  return {
    items: rows.map((r) => ({
      id: r.id,
      orderCode: r.orderCode,
      status: r.status as OrderStatus,
      subtotalAmount: Number(r.subtotalAmount),
      discountAmount: Number(r.discountAmount),
      totalAmount: Number(r.totalAmount),
      paidAt: r.paidAt,
      createdAt: r.createdAt,
      couponCode: r.couponCode,
      eventId: r.eventId,
      eventTitle: r.eventTitle,
      venueName: r.venueName,
      startTime: r.startTime,
      itemCount: itemCountByOrder.get(r.id) ?? 0,
      holdActive:
        r.holdStatus === "ACTIVE" &&
        r.holdExpiresAt !== null &&
        r.holdExpiresAt.getTime() > now.getTime(),
      latestPayment: latestPaymentByOrder.get(r.id) ?? null,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export interface BuyerOrderDetailItem {
  id: string;
  zoneId: string;
  zoneName: string;
  seatId: string | null;
  seatLabel: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface BuyerOrderDetailPayment {
  id: string;
  txnRef: string;
  provider: "PAYOS" | "MOCK";
  amount: number;
  currency: string;
  status: "PENDING" | "CAPTURED" | "FAILED" | "UNKNOWN";
  providerReference: string | null;
  capturedAt: Date | null;
  createdAt: Date;
}

export interface BuyerOrderDetailTicket {
  id: string;
  ticketCode: string;
  status: TicketStatus;
  paidAmount: number;
  issuedAt: Date;
  usedAt: Date | null;
  zoneName: string;
  seatLabel: string | null;
}

export interface BuyerOrderDetailRefund {
  id: string;
  purpose: "CUSTOMER_REFUND" | "PAYMENT_COMPENSATION";
  reasonType: "CUSTOMER_REQUEST" | "EVENT_CANCELLATION" | null;
  reason: string | null;
  rejectionReason: string | null;
  amount: number;
  status: string;
  createdAt: Date;
  processedAt: Date | null;
}

export interface BuyerOrderDetail {
  id: string;
  userId: string;
  orderCode: string;
  status: OrderStatus;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAt: Date | null;
  createdAt: Date;
  holdActive: boolean;
  holdExpiresAt: Date | null;
  couponCode: string | null;
  couponDiscountType: "PERCENTAGE" | "FIXED_AMOUNT" | null;
  event: {
    id: string;
    title: string;
    venueName: string;
    venueAddress: string;
    startTime: Date;
    endTime: Date;
    status: string;
  };
  organization: {
    id: string;
    name: string;
  };
  items: BuyerOrderDetailItem[];
  payments: BuyerOrderDetailPayment[];
  tickets: BuyerOrderDetailTicket[];
  refunds: BuyerOrderDetailRefund[];
}

export async function getBuyerOrderDetail(
  userId: string,
  orderId: string,
  isAdmin = false,
): Promise<BuyerOrderDetail | null> {
  if (!uuidSchema.safeParse(orderId).success || !uuidSchema.safeParse(userId).success) {
    return null;
  }

  if (!isAdmin) {
    await releaseExpiredHoldsForScopeStandalone({ userId });
  }

  const [row] = await db
    .select({
      id: orders.id,
      userId: orders.userId,
      orderCode: orders.orderCode,
      status: orders.status,
      subtotalAmount: orders.subtotalAmount,
      discountAmount: orders.discountAmount,
      totalAmount: orders.totalAmount,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
      holdStatus: ticketHolds.status,
      holdExpiresAt: ticketHolds.expiresAt,
      couponCode: coupons.code,
      couponDiscountType: coupons.discountType,
      eventId: events.id,
      eventTitle: events.title,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      startTime: events.startTime,
      endTime: events.endTime,
      eventStatus: events.status,
      organizationId: organizations.id,
      organizationName: organizations.name,
    })
    .from(orders)
    .innerJoin(events, eq(orders.eventId, events.id))
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .leftJoin(coupons, eq(orders.couponId, coupons.id))
    .leftJoin(ticketHolds, eq(orders.holdId, ticketHolds.id))
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!row) {
    return null;
  }

  if (row.userId !== userId && !isAdmin) {
    return null;
  }

  const [itemRows, paymentRows, ticketRows, refundRows] = await Promise.all([
    db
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
      .where(eq(orderItems.orderId, row.id))
      .orderBy(asc(orderItems.zoneNameSnapshot), asc(orderItems.seatLabelSnapshot), asc(orderItems.id)),
    db
      .select({
        id: payments.id,
        txnRef: payments.txnRef,
        provider: payments.provider,
        amount: payments.amount,
        currency: payments.currency,
        status: payments.status,
        providerReference: payments.providerReference,
        capturedAt: payments.capturedAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(eq(payments.orderId, row.id))
      .orderBy(desc(payments.createdAt), desc(payments.id)),
    db
      .select({
        id: tickets.id,
        ticketCode: tickets.ticketCode,
        status: tickets.status,
        paidAmount: tickets.paidAmount,
        issuedAt: tickets.issuedAt,
        usedAt: tickets.usedAt,
        zoneName: orderItems.zoneNameSnapshot,
        seatLabel: orderItems.seatLabelSnapshot,
      })
      .from(tickets)
      .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
      .where(eq(orderItems.orderId, row.id))
      .orderBy(asc(tickets.issuedAt), asc(tickets.ticketCode)),
    db
      .select({
        id: refunds.id,
        purpose: refunds.purpose,
        reasonType: refunds.reasonType,
        reason: refunds.reason,
        rejectionReason: refunds.rejectionReason,
        amount: refunds.amount,
        status: refunds.status,
        createdAt: refunds.createdAt,
        processedAt: refunds.processedAt,
      })
      .from(refunds)
      .where(eq(refunds.orderId, row.id))
      .orderBy(desc(refunds.createdAt), desc(refunds.id)),
  ]);

  const now = new Date();
  return {
    id: row.id,
    userId: row.userId,
    orderCode: row.orderCode,
    status: row.status as OrderStatus,
    subtotalAmount: Number(row.subtotalAmount),
    discountAmount: Number(row.discountAmount),
    totalAmount: Number(row.totalAmount),
    paidAt: row.paidAt,
    createdAt: row.createdAt,
    holdActive:
      row.holdStatus === "ACTIVE" &&
      row.holdExpiresAt !== null &&
      row.holdExpiresAt.getTime() > now.getTime(),
    holdExpiresAt: row.holdExpiresAt,
    couponCode: row.couponCode,
    couponDiscountType: row.couponDiscountType as "PERCENTAGE" | "FIXED_AMOUNT" | null,
    event: {
      id: row.eventId,
      title: row.eventTitle,
      venueName: row.venueName,
      venueAddress: row.venueAddress,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.eventStatus,
    },
    organization: {
      id: row.organizationId,
      name: row.organizationName,
    },
    items: itemRows.map((i) => ({
      id: i.id,
      zoneId: i.zoneId,
      zoneName: i.zoneName,
      seatId: i.seatId,
      seatLabel: i.seatLabel,
      quantity: i.quantity,
      unitPrice: Number(i.unitPrice),
      lineTotal: Number(i.unitPrice) * i.quantity,
    })),
    payments: paymentRows.map((p) => ({
      id: p.id,
      txnRef: p.txnRef,
      provider: p.provider as "PAYOS" | "MOCK",
      amount: Number(p.amount),
      currency: p.currency,
      status: p.status as BuyerOrderDetailPayment["status"],
      providerReference: p.providerReference,
      capturedAt: p.capturedAt,
      createdAt: p.createdAt,
    })),
    tickets: ticketRows.map((t) => ({
      id: t.id,
      ticketCode: t.ticketCode,
      status: t.status as TicketStatus,
      paidAmount: Number(t.paidAmount),
      issuedAt: t.issuedAt,
      usedAt: t.usedAt,
      zoneName: t.zoneName,
      seatLabel: t.seatLabel,
    })),
    refunds: refundRows.map((r) => ({
      id: r.id,
      purpose: r.purpose as "CUSTOMER_REFUND" | "PAYMENT_COMPENSATION",
      reasonType: r.reasonType as "CUSTOMER_REQUEST" | "EVENT_CANCELLATION" | null,
      reason: r.reason,
      rejectionReason: r.rejectionReason,
      amount: Number(r.amount),
      status: r.status,
      createdAt: r.createdAt,
      processedAt: r.processedAt,
    })),
  };
}

export interface BuyerTicketListItem {
  id: string;
  ticketCode: string;
  status: TicketStatus;
  paidAmount: number;
  issuedAt: Date;
  usedAt: Date | null;
  zoneName: string;
  seatLabel: string | null;
  orderId: string;
  orderCode: string;
  eventId: string;
  eventTitle: string;
  venueName: string;
  startTime: Date;
  endTime: Date;
  eventStatus: string;
}

export interface BuyerTicketListResult {
  items: BuyerTicketListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listBuyerTickets(
  userId: string,
  params: { status?: string; page?: number; pageSize?: number } = {},
): Promise<BuyerTicketListResult> {
  if (!uuidSchema.safeParse(userId).success) {
    return {
      items: [],
      total: 0,
      page: 1,
      pageSize: DEFAULT_TICKET_PAGE_SIZE,
      totalPages: 1,
    };
  }

  const statusFilter = parseTicketStatusFilter(params.status);
  const { page, pageSize, offset } = normalizePagination(
    params.page,
    params.pageSize,
    DEFAULT_TICKET_PAGE_SIZE,
  );

  const conditions = [sql`COALESCE(${tickets.ownerUserId}, ${orders.userId}) = ${userId}::uuid`];
  if (statusFilter) {
    conditions.push(eq(tickets.status, statusFilter));
  }
  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(tickets)
    .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(whereClause);

  const total = Number(countRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0 || offset >= total) {
    return { items: [], total, page, pageSize, totalPages };
  }

  const rows = await db
    .select({
      id: tickets.id,
      ticketCode: tickets.ticketCode,
      status: tickets.status,
      paidAmount: tickets.paidAmount,
      issuedAt: tickets.issuedAt,
      usedAt: tickets.usedAt,
      zoneName: orderItems.zoneNameSnapshot,
      seatLabel: orderItems.seatLabelSnapshot,
      orderId: orders.id,
      orderCode: orders.orderCode,
      eventId: events.id,
      eventTitle: events.title,
      venueName: events.venueName,
      startTime: events.startTime,
      endTime: events.endTime,
      eventStatus: events.status,
    })
    .from(tickets)
    .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(events, eq(orders.eventId, events.id))
    .where(whereClause)
    .orderBy(desc(events.startTime), desc(tickets.issuedAt), desc(tickets.id))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows.map((r) => ({
      id: r.id,
      ticketCode: r.ticketCode,
      status: r.status as TicketStatus,
      paidAmount: Number(r.paidAmount),
      issuedAt: r.issuedAt,
      usedAt: r.usedAt,
      zoneName: r.zoneName,
      seatLabel: r.seatLabel,
      orderId: r.orderId,
      orderCode: r.orderCode,
      eventId: r.eventId,
      eventTitle: r.eventTitle,
      venueName: r.venueName,
      startTime: r.startTime,
      endTime: r.endTime,
      eventStatus: r.eventStatus,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export interface BuyerTicketDetail {
  id: string;
  ticketCode: string;
  qrVersion: number;
  paidAmount: number;
  status: TicketStatus;
  issuedAt: Date;
  usedAt: Date | null;
  zoneName: string;
  seatLabel: string | null;
  orderCode: string;
  orderId: string;
  buyerName: string;
  buyerEmail: string;
  isTransferred: boolean;
  isOriginalBuyer: boolean;
  qrLabel: string;
  event: {
    id: string;
    title: string;
    venueName: string;
    venueAddress: string;
    startTime: Date;
    endTime: Date;
    status: string;
    organizationId: string;
    organizationName: string;
  };
}

export async function getBuyerTicketDetail(
  userId: string,
  ticketId: string,
  isAdmin = false,
): Promise<BuyerTicketDetail | null> {
  if (!uuidSchema.safeParse(ticketId).success || !uuidSchema.safeParse(userId).success) {
    return null;
  }

  const [row] = await db
    .select({
      id: tickets.id,
      ticketCode: tickets.ticketCode,
      qrVersion: tickets.qrVersion,
      paidAmount: tickets.paidAmount,
      status: tickets.status,
      issuedAt: tickets.issuedAt,
      usedAt: tickets.usedAt,
      zoneName: orderItems.zoneNameSnapshot,
      seatLabel: orderItems.seatLabelSnapshot,
      orderId: orders.id,
      orderCode: orders.orderCode,
      orderUserId: orders.userId,
      ticketOwnerUserId: tickets.ownerUserId,
      eventId: events.id,
      eventTitle: events.title,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      startTime: events.startTime,
      endTime: events.endTime,
      eventStatus: events.status,
      organizationId: organizations.id,
      organizationName: organizations.name,
    })
    .from(tickets)
    .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(events, eq(orders.eventId, events.id))
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .where(eq(tickets.id, ticketId))
    .limit(1);

  if (!row) {
    return null;
  }

  const effectiveOwnerId = row.ticketOwnerUserId ?? row.orderUserId;
  if (effectiveOwnerId !== userId && !isAdmin) {
    return null;
  }

  const [ownerRow] = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, effectiveOwnerId))
    .limit(1);

  return {
    id: row.id,
    ticketCode: row.ticketCode,
    qrVersion: Number(row.qrVersion ?? 1),
    paidAmount: Number(row.paidAmount),
    status: row.status as TicketStatus,
    issuedAt: row.issuedAt,
    usedAt: row.usedAt,
    zoneName: row.zoneName,
    seatLabel: row.seatLabel,
    orderCode: row.orderCode,
    orderId: row.orderId,
    buyerName: ownerRow?.name ?? "Khách hàng",
    buyerEmail: ownerRow?.email ?? "",
    isTransferred: row.ticketOwnerUserId !== null && row.ticketOwnerUserId !== row.orderUserId,
    isOriginalBuyer: row.orderUserId === userId,
    qrLabel: buildTicketQrLabel(row.eventTitle, row.zoneName, row.seatLabel),
    event: {
      id: row.eventId,
      title: row.eventTitle,
      venueName: row.venueName,
      venueAddress: row.venueAddress,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.eventStatus,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
    },
  };
}

export interface TicketForQrEndpoint {
  ticketId: string;
  ownerUserId: string;
  qrVersion: number;
  eventTitle: string;
  zoneName: string;
  seatLabel: string | null;
  status: TicketStatus;
}

export async function getTicketForQrEndpoint(
  ticketId: string,
): Promise<TicketForQrEndpoint | null> {
  if (!uuidSchema.safeParse(ticketId).success) {
    return null;
  }

  const [row] = await db
    .select({
      ticketId: tickets.id,
      orderUserId: orders.userId,
      ticketOwnerUserId: tickets.ownerUserId,
      qrVersion: tickets.qrVersion,
      eventTitle: events.title,
      zoneName: orderItems.zoneNameSnapshot,
      seatLabel: orderItems.seatLabelSnapshot,
      status: tickets.status,
    })
    .from(tickets)
    .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(events, eq(orders.eventId, events.id))
    .where(eq(tickets.id, ticketId))
    .limit(1);

  if (!row) {
    return null;
  }

  return {
    ticketId: row.ticketId,
    ownerUserId: row.ticketOwnerUserId ?? row.orderUserId,
    qrVersion: Number(row.qrVersion ?? 1),
    eventTitle: row.eventTitle,
    zoneName: row.zoneName,
    seatLabel: row.seatLabel,
    status: row.status as TicketStatus,
  };
}
