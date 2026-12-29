import { and, asc, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  events,
  orderItems,
  orders,
  organizations,
  payments,
  refunds,
  refundTickets,
  refundTransfers,
  tickets,
  users,
} from "@/db/schema";
import {
  DEFAULT_BUYER_PAGE_SIZE,
  MAX_BUYER_PAGE,
  MAX_BUYER_PAGE_SIZE,
} from "@/features/purchase/buyer-queries";
import { uuidSchema } from "@/features/purchase/validators";
import {
  type AdminRefundPageSize,
  normalizeAdminRefundPageSize,
  parseRefundPurposeFilter,
  parseRefundStatusFilter,
  type RefundPurpose,
  type RefundStatus,
} from "./validators";

export interface BuyerRefundTicketSummary {
  id: string;
  ticketCode: string;
  zoneName: string;
  seatLabel: string | null;
  paidAmount: number;
  status: string;
}

export interface BuyerRefundListItem {
  id: string;
  orderId: string;
  orderCode: string;
  eventId: string;
  eventTitle: string;
  eventStatus: string;
  eventArchivedAt: Date | null;
  venueName: string;
  eventStartTime: Date;
  purpose: RefundPurpose;
  reasonType: string | null;
  reason: string | null;
  rejectionReason: string | null;
  amount: number;
  status: RefundStatus;
  providerReference: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  processedAt: Date | null;
  ticketCount: number;
  tickets: BuyerRefundTicketSummary[];
}

export interface BuyerRefundListResult {
  items: BuyerRefundListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function normalizePage(page?: number): number {
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1) {
    return 1;
  }
  return Math.min(page, MAX_BUYER_PAGE);
}

export async function listBuyerRefunds(
  userId: string,
  params: { status?: string; page?: number; pageSize?: number } = {},
): Promise<BuyerRefundListResult> {
  if (!uuidSchema.safeParse(userId).success) {
    return {
      items: [],
      total: 0,
      page: 1,
      pageSize: DEFAULT_BUYER_PAGE_SIZE,
      totalPages: 1,
    };
  }

  const statusFilter = parseRefundStatusFilter(params.status);
  const page = normalizePage(params.page);
  const pageSize =
    typeof params.pageSize === "number" &&
    Number.isSafeInteger(params.pageSize) &&
    params.pageSize >= 1
      ? Math.min(params.pageSize, MAX_BUYER_PAGE_SIZE)
      : DEFAULT_BUYER_PAGE_SIZE;
  const offset = (page - 1) * pageSize;

  const conditions = [eq(orders.userId, userId)];
  if (statusFilter) {
    conditions.push(eq(refunds.status, statusFilter));
  }
  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(refunds)
    .innerJoin(orders, eq(refunds.orderId, orders.id))
    .where(whereClause);

  const total = Number(countRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0 || offset >= total) {
    return { items: [], total, page, pageSize, totalPages };
  }

  const rows = await db
    .select({
      id: refunds.id,
      orderId: orders.id,
      orderCode: orders.orderCode,
      eventId: events.id,
      eventTitle: events.title,
      eventStatus: events.status,
      eventArchivedAt: events.archivedAt,
      venueName: events.venueName,
      eventStartTime: events.startTime,
      purpose: refunds.purpose,
      reasonType: refunds.reasonType,
      reason: refunds.reason,
      rejectionReason: refunds.rejectionReason,
      amount: refunds.amount,
      status: refunds.status,
      providerReference: refunds.providerReference,
      createdAt: refunds.createdAt,
      decidedAt: refunds.decidedAt,
      processedAt: refunds.processedAt,
    })
    .from(refunds)
    .innerJoin(orders, eq(refunds.orderId, orders.id))
    .innerJoin(events, eq(orders.eventId, events.id))
    .where(whereClause)
    .orderBy(desc(refunds.createdAt), desc(refunds.id))
    .limit(pageSize)
    .offset(offset);

  const refundIds = rows.map((r) => r.id);
  const ticketRows =
    refundIds.length > 0
      ? await db
          .select({
            refundId: refundTickets.refundId,
            id: tickets.id,
            ticketCode: tickets.ticketCode,
            zoneName: orderItems.zoneNameSnapshot,
            seatLabel: orderItems.seatLabelSnapshot,
            paidAmount: tickets.paidAmount,
            status: tickets.status,
          })
          .from(refundTickets)
          .innerJoin(tickets, eq(refundTickets.ticketId, tickets.id))
          .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
          .where(inArray(refundTickets.refundId, refundIds))
          .orderBy(asc(orderItems.zoneNameSnapshot), asc(orderItems.seatLabelSnapshot), asc(tickets.ticketCode))
      : [];

  const ticketsByRefund = new Map<string, BuyerRefundTicketSummary[]>();
  for (const t of ticketRows) {
    const existing = ticketsByRefund.get(t.refundId) ?? [];
    existing.push({
      id: t.id,
      ticketCode: t.ticketCode,
      zoneName: t.zoneName,
      seatLabel: t.seatLabel,
      paidAmount: Number(t.paidAmount),
      status: t.status,
    });
    ticketsByRefund.set(t.refundId, existing);
  }

  return {
    items: rows.map((r) => {
      const linked = ticketsByRefund.get(r.id) ?? [];
      return {
        id: r.id,
        orderId: r.orderId,
        orderCode: r.orderCode,
        eventId: r.eventId,
        eventTitle: r.eventTitle,
        eventStatus: r.eventStatus,
        eventArchivedAt: r.eventArchivedAt,
        venueName: r.venueName,
        eventStartTime: r.eventStartTime,
        purpose: r.purpose as RefundPurpose,
        reasonType: r.reasonType,
        reason: r.reason,
        rejectionReason: r.rejectionReason,
        amount: Number(r.amount),
        status: r.status as RefundStatus,
        providerReference: r.providerReference,
        createdAt: r.createdAt,
        decidedAt: r.decidedAt,
        processedAt: r.processedAt,
        ticketCount: linked.length,
        tickets: linked,
      };
    }),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export interface RefundEligibleTicket {
  id: string;
  ticketCode: string;
  zoneName: string;
  seatLabel: string | null;
  paidAmount: number;
}

export interface RefundEligibleOrder {
  orderId: string;
  orderCode: string;
  paidAt: Date | null;
  totalAmount: number;
  eventId: string;
  eventTitle: string;
  venueName: string;
  eventStartTime: Date;
  tickets: RefundEligibleTicket[];
}

export async function listRefundEligibleOrdersForBuyer(
  userId: string,
  preselectedOrderId?: string,
): Promise<{ orders: RefundEligibleOrder[]; selectedOrderId: string | null }> {
  if (!uuidSchema.safeParse(userId).success) {
    return { orders: [], selectedOrderId: null };
  }

  const now = new Date();
  const orderRows = await db
    .select({
      orderId: orders.id,
      orderCode: orders.orderCode,
      paidAt: orders.paidAt,
      totalAmount: orders.totalAmount,
      eventId: events.id,
      eventTitle: events.title,
      venueName: events.venueName,
      eventStartTime: events.startTime,
    })
    .from(orders)
    .innerJoin(events, eq(orders.eventId, events.id))
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.status, "PAID"),
        eq(events.status, "PUBLISHED"),
        gt(events.startTime, now),
      ),
    )
    .orderBy(asc(events.startTime), desc(orders.createdAt));

  if (orderRows.length === 0) {
    return { orders: [], selectedOrderId: null };
  }

  const orderIds = orderRows.map((o) => o.orderId);
  const activeTicketRows = await db
    .select({
      orderId: orderItems.orderId,
      id: tickets.id,
      ticketCode: tickets.ticketCode,
      zoneName: orderItems.zoneNameSnapshot,
      seatLabel: orderItems.seatLabelSnapshot,
      paidAmount: tickets.paidAmount,
    })
    .from(tickets)
    .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .where(
      and(
        inArray(orderItems.orderId, orderIds),
        eq(tickets.status, "ACTIVE"),
      ),
    )
    .orderBy(asc(orderItems.zoneNameSnapshot), asc(orderItems.seatLabelSnapshot), asc(tickets.ticketCode));

  const ticketsByOrder = new Map<string, RefundEligibleTicket[]>();
  for (const t of activeTicketRows) {
    const list = ticketsByOrder.get(t.orderId) ?? [];
    list.push({
      id: t.id,
      ticketCode: t.ticketCode,
      zoneName: t.zoneName,
      seatLabel: t.seatLabel,
      paidAmount: Number(t.paidAmount),
    });
    ticketsByOrder.set(t.orderId, list);
  }

  const eligibleOrders: RefundEligibleOrder[] = [];
  for (const o of orderRows) {
    const eligibleTickets = ticketsByOrder.get(o.orderId);
    if (!eligibleTickets || eligibleTickets.length === 0) continue;
    eligibleOrders.push({
      orderId: o.orderId,
      orderCode: o.orderCode,
      paidAt: o.paidAt,
      totalAmount: Number(o.totalAmount),
      eventId: o.eventId,
      eventTitle: o.eventTitle,
      venueName: o.venueName,
      eventStartTime: o.eventStartTime,
      tickets: eligibleTickets,
    });
  }

  const validPreselect =
    preselectedOrderId &&
    uuidSchema.safeParse(preselectedOrderId).success &&
    eligibleOrders.some((o) => o.orderId === preselectedOrderId)
      ? preselectedOrderId
      : null;

  return {
    orders: eligibleOrders,
    selectedOrderId: validPreselect,
  };
}

export interface AdminRefundListItem {
  id: string;
  orderId: string;
  orderCode: string;
  purpose: RefundPurpose;
  reasonType: string | null;
  amount: number;
  status: RefundStatus;
  createdAt: Date;
  processedAt: Date | null;
  buyerName: string;
  buyerEmail: string;
  requesterName: string | null;
  requesterEmail: string | null;
  eventId: string;
  eventTitle: string;
  ticketCount: number;
  attemptCount: number;
}

export interface AdminRefundListResult {
  items: AdminRefundListItem[];
  total: number;
  page: number;
  pageSize: AdminRefundPageSize;
  totalPages: number;
}

export async function listAdminRefunds(
  params: {
    status?: string;
    purpose?: string;
    page?: number;
    pageSize?: string | number | string[];
  } = {},
): Promise<AdminRefundListResult> {
  const statusFilter = parseRefundStatusFilter(params.status);
  const purposeFilter = parseRefundPurposeFilter(params.purpose);
  const page = normalizePage(params.page);
  const pageSize = normalizeAdminRefundPageSize(params.pageSize);
  const offset = (page - 1) * pageSize;

  const conditions = [];
  if (statusFilter) conditions.push(eq(refunds.status, statusFilter));
  if (purposeFilter) conditions.push(eq(refunds.purpose, purposeFilter));
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(refunds)
    .where(whereClause);

  const total = Number(countRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0 || offset >= total) {
    return { items: [], total, page, pageSize, totalPages };
  }

  const buyers = alias(users, "refund_buyers");
  const requesters = alias(users, "refund_requesters");

  const rows = await db
    .select({
      id: refunds.id,
      orderId: orders.id,
      orderCode: orders.orderCode,
      purpose: refunds.purpose,
      reasonType: refunds.reasonType,
      amount: refunds.amount,
      status: refunds.status,
      createdAt: refunds.createdAt,
      processedAt: refunds.processedAt,
      buyerName: buyers.name,
      buyerEmail: buyers.email,
      requesterName: requesters.name,
      requesterEmail: requesters.email,
      eventId: events.id,
      eventTitle: events.title,
    })
    .from(refunds)
    .innerJoin(orders, eq(refunds.orderId, orders.id))
    .innerJoin(buyers, eq(orders.userId, buyers.id))
    .leftJoin(requesters, eq(refunds.requesterId, requesters.id))
    .innerJoin(events, eq(orders.eventId, events.id))
    .where(whereClause)
    .orderBy(desc(refunds.createdAt), desc(refunds.id))
    .limit(pageSize)
    .offset(offset);

  const refundIds = rows.map((r) => r.id);
  const [ticketCounts, attemptCounts] = await Promise.all([
    db
      .select({
        refundId: refundTickets.refundId,
        count: sql<number>`count(*)::int`,
      })
      .from(refundTickets)
      .where(inArray(refundTickets.refundId, refundIds))
      .groupBy(refundTickets.refundId),
    db
      .select({
        refundId: refundTransfers.refundId,
        count: sql<number>`count(*)::int`,
      })
      .from(refundTransfers)
      .where(inArray(refundTransfers.refundId, refundIds))
      .groupBy(refundTransfers.refundId),
  ]);

  const ticketCountMap = new Map<string, number>();
  for (const tc of ticketCounts) {
    ticketCountMap.set(tc.refundId, Number(tc.count));
  }

  const attemptCountMap = new Map<string, number>();
  for (const ac of attemptCounts) {
    attemptCountMap.set(ac.refundId, Number(ac.count));
  }

  return {
    items: rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      orderCode: r.orderCode,
      purpose: r.purpose as RefundPurpose,
      reasonType: r.reasonType,
      amount: Number(r.amount),
      status: r.status as RefundStatus,
      createdAt: r.createdAt,
      processedAt: r.processedAt,
      buyerName: r.buyerName,
      buyerEmail: r.buyerEmail,
      requesterName: r.requesterName,
      requesterEmail: r.requesterEmail,
      eventId: r.eventId,
      eventTitle: r.eventTitle,
      ticketCount: ticketCountMap.get(r.id) ?? 0,
      attemptCount: attemptCountMap.get(r.id) ?? 0,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export interface AdminRefundDetail {
  id: string;
  purpose: RefundPurpose;
  reasonType: string | null;
  reason: string | null;
  adminNote: string | null;
  rejectionReason: string | null;
  amount: number;
  status: RefundStatus;
  providerReference: string | null;
  createdAt: Date;
  updatedAt: Date;
  decidedAt: Date | null;
  processedAt: Date | null;
  otherAllocatedOnPayment: number;
  order: {
    id: string;
    orderCode: string;
    status: string;
    subtotalAmount: number;
    discountAmount: number;
    totalAmount: number;
    paidAt: Date | null;
    createdAt: Date;
  };
  payment: {
    id: string;
    txnRef: string;
    provider: string;
    amount: number;
    status: string;
    providerReference: string | null;
    capturedAt: Date | null;
  } | null;
  event: {
    id: string;
    title: string;
    venueName: string;
    venueAddress: string;
    startTime: Date;
    endTime: Date;
    status: string;
    archivedAt: Date | null;
    organizationName: string;
  };
  buyer: {
    id: string;
    name: string;
    email: string;
  };
  requester: {
    id: string;
    name: string;
    email: string;
  } | null;
  reviewer: {
    id: string;
    name: string;
    email: string;
  } | null;
  tickets: Array<{
    id: string;
    ticketCode: string;
    zoneName: string;
    seatLabel: string | null;
    paidAmount: number;
    status: string;
    isOpen: boolean;
  }>;
  transfers: Array<{
    id: string;
    attemptNo: number;
    status: string;
    providerReference: string | null;
    failureReason: string | null;
    createdAt: Date;
    processedAt: Date | null;
  }>;
}

export async function getAdminRefundDetail(
  refundId: string,
): Promise<AdminRefundDetail | null> {
  if (!uuidSchema.safeParse(refundId).success) {
    return null;
  }

  const buyers = alias(users, "detail_buyers");
  const requesters = alias(users, "detail_requesters");
  const reviewers = alias(users, "detail_reviewers");

  const [row] = await db
    .select({
      id: refunds.id,
      purpose: refunds.purpose,
      reasonType: refunds.reasonType,
      reason: refunds.reason,
      adminNote: refunds.adminNote,
      rejectionReason: refunds.rejectionReason,
      amount: refunds.amount,
      status: refunds.status,
      providerReference: refunds.providerReference,
      createdAt: refunds.createdAt,
      updatedAt: refunds.updatedAt,
      decidedAt: refunds.decidedAt,
      processedAt: refunds.processedAt,
      paymentId: refunds.paymentId,
      orderId: orders.id,
      orderCode: orders.orderCode,
      orderStatus: orders.status,
      orderSubtotal: orders.subtotalAmount,
      orderDiscount: orders.discountAmount,
      orderTotal: orders.totalAmount,
      orderPaidAt: orders.paidAt,
      orderCreatedAt: orders.createdAt,
      eventId: events.id,
      eventTitle: events.title,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      startTime: events.startTime,
      endTime: events.endTime,
      eventStatus: events.status,
      eventArchivedAt: events.archivedAt,
      organizationName: organizations.name,
      buyerId: buyers.id,
      buyerName: buyers.name,
      buyerEmail: buyers.email,
      requesterId: requesters.id,
      requesterName: requesters.name,
      requesterEmail: requesters.email,
      reviewerId: reviewers.id,
      reviewerName: reviewers.name,
      reviewerEmail: reviewers.email,
    })
    .from(refunds)
    .innerJoin(orders, eq(refunds.orderId, orders.id))
    .innerJoin(events, eq(orders.eventId, events.id))
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .innerJoin(buyers, eq(orders.userId, buyers.id))
    .leftJoin(requesters, eq(refunds.requesterId, requesters.id))
    .leftJoin(reviewers, eq(refunds.reviewerId, reviewers.id))
    .where(eq(refunds.id, refundId))
    .limit(1);

  if (!row) {
    return null;
  }

  const [paymentRows, ticketRows, transferRows, otherAllocatedRow] = await Promise.all([
    row.paymentId
      ? db
          .select({
            id: payments.id,
            txnRef: payments.txnRef,
            provider: payments.provider,
            amount: payments.amount,
            status: payments.status,
            providerReference: payments.providerReference,
            capturedAt: payments.capturedAt,
          })
          .from(payments)
          .where(eq(payments.id, row.paymentId))
          .limit(1)
      : Promise.resolve([]),
    db
      .select({
        id: tickets.id,
        ticketCode: tickets.ticketCode,
        zoneName: orderItems.zoneNameSnapshot,
        seatLabel: orderItems.seatLabelSnapshot,
        paidAmount: tickets.paidAmount,
        status: tickets.status,
        isOpen: refundTickets.isOpen,
      })
      .from(refundTickets)
      .innerJoin(tickets, eq(refundTickets.ticketId, tickets.id))
      .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
      .where(eq(refundTickets.refundId, row.id))
      .orderBy(asc(orderItems.zoneNameSnapshot), asc(orderItems.seatLabelSnapshot), asc(tickets.ticketCode)),
    db
      .select({
        id: refundTransfers.id,
        attemptNo: refundTransfers.attemptNo,
        status: refundTransfers.status,
        providerReference: refundTransfers.providerReference,
        failureReason: refundTransfers.failureReason,
        createdAt: refundTransfers.createdAt,
        processedAt: refundTransfers.processedAt,
      })
      .from(refundTransfers)
      .where(eq(refundTransfers.refundId, row.id))
      .orderBy(asc(refundTransfers.attemptNo)),
    row.paymentId
      ? db
          .select({
            allocated: sql<number>`coalesce(sum(${refunds.amount}), 0)::bigint`,
          })
          .from(refunds)
          .where(
            and(
              eq(refunds.paymentId, row.paymentId),
              ne(refunds.id, row.id),
              inArray(refunds.status, [
                "COMPLETED",
                "PROCESSING",
                "APPROVED",
                "RETRYABLE",
                "NEEDS_RECONCILIATION",
              ]),
            ),
          )
      : Promise.resolve([{ allocated: 0 }]),
  ]);

  const paymentRow = paymentRows[0] ?? null;

  return {
    id: row.id,
    purpose: row.purpose as RefundPurpose,
    reasonType: row.reasonType,
    reason: row.reason,
    adminNote: row.adminNote,
    rejectionReason: row.rejectionReason,
    amount: Number(row.amount),
    status: row.status as RefundStatus,
    providerReference: row.providerReference,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    decidedAt: row.decidedAt,
    processedAt: row.processedAt,
    otherAllocatedOnPayment: Number(otherAllocatedRow[0]?.allocated ?? 0),
    order: {
      id: row.orderId,
      orderCode: row.orderCode,
      status: row.orderStatus,
      subtotalAmount: Number(row.orderSubtotal),
      discountAmount: Number(row.orderDiscount),
      totalAmount: Number(row.orderTotal),
      paidAt: row.orderPaidAt,
      createdAt: row.orderCreatedAt,
    },
    payment: paymentRow
      ? {
          id: paymentRow.id,
          txnRef: paymentRow.txnRef,
          provider: paymentRow.provider,
          amount: Number(paymentRow.amount),
          status: paymentRow.status,
          providerReference: paymentRow.providerReference,
          capturedAt: paymentRow.capturedAt,
        }
      : null,
    event: {
      id: row.eventId,
      title: row.eventTitle,
      venueName: row.venueName,
      venueAddress: row.venueAddress,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.eventStatus,
      archivedAt: row.eventArchivedAt,
      organizationName: row.organizationName,
    },
    buyer: {
      id: row.buyerId,
      name: row.buyerName,
      email: row.buyerEmail,
    },
    requester: row.requesterId
      ? {
          id: row.requesterId,
          name: row.requesterName ?? "",
          email: row.requesterEmail ?? "",
        }
      : null,
    reviewer: row.reviewerId
      ? {
          id: row.reviewerId,
          name: row.reviewerName ?? "",
          email: row.reviewerEmail ?? "",
        }
      : null,
    tickets: ticketRows.map((t) => ({
      id: t.id,
      ticketCode: t.ticketCode,
      zoneName: t.zoneName,
      seatLabel: t.seatLabel,
      paidAmount: Number(t.paidAmount),
      status: t.status,
      isOpen: t.isOpen,
    })),
    transfers: transferRows,
  };
}
