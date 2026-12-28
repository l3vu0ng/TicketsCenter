import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  eventCancellationRequests,
  events,
  orderItems,
  orders,
  organizations,
  tickets,
  users,
} from "@/db/schema";
import type { CancellationRequestStatus, CancellationStatusFilter } from "./validators";

export interface EventCancellationStats {
  activeTicketCount: number;
  usedTicketCount: number;
  refundPendingTicketCount: number;
  soldTicketCount: number;
  totalPaidRevenue: number;
}

const EMPTY_STATS: EventCancellationStats = {
  activeTicketCount: 0,
  usedTicketCount: 0,
  refundPendingTicketCount: 0,
  soldTicketCount: 0,
  totalPaidRevenue: 0,
};

async function loadEventStatsMap(
  eventIds: string[],
): Promise<Map<string, EventCancellationStats>> {
  const statsMap = new Map<string, EventCancellationStats>();
  if (eventIds.length === 0) return statsMap;

  for (const id of eventIds) {
    statsMap.set(id, { ...EMPTY_STATS });
  }

  const revenueRows = await db
    .select({
      eventId: orders.eventId,
      totalPaidRevenue: sql<number>`coalesce(sum(${orders.totalAmount}), 0)::bigint`,
    })
    .from(orders)
    .where(and(inArray(orders.eventId, eventIds), eq(orders.status, "PAID")))
    .groupBy(orders.eventId);

  for (const row of revenueRows) {
    const entry = statsMap.get(row.eventId);
    if (entry) {
      entry.totalPaidRevenue = Number(row.totalPaidRevenue);
    }
  }

  const ticketRows = await db
    .select({
      eventId: orders.eventId,
      status: tickets.status,
      cnt: sql<number>`count(${tickets.id})::int`,
    })
    .from(tickets)
    .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(and(inArray(orders.eventId, eventIds), eq(orders.status, "PAID")))
    .groupBy(orders.eventId, tickets.status);

  for (const row of ticketRows) {
    const entry = statsMap.get(row.eventId);
    if (!entry) continue;
    const count = Number(row.cnt);
    if (row.status === "ACTIVE") {
      entry.activeTicketCount += count;
      entry.soldTicketCount += count;
    } else if (row.status === "USED") {
      entry.usedTicketCount += count;
      entry.soldTicketCount += count;
    } else if (row.status === "REFUND_PENDING") {
      entry.refundPendingTicketCount += count;
      entry.soldTicketCount += count;
    }
  }

  return statsMap;
}

export interface OrganizerEligibleEvent {
  id: string;
  title: string;
  venueName: string;
  startTime: Date;
  archivedAt: Date | null;
  soldTicketCount: number;
  activeTicketCount: number;
  usedTicketCount: number;
  requestStatus: CancellationRequestStatus | null;
  rejectionReason: string | null;
}

export interface OrganizerCancellationRequestRow {
  eventId: string;
  eventTitle: string;
  eventStatus: string;
  startTime: Date;
  reason: string;
  status: CancellationRequestStatus;
  rejectionReason: string | null;
  requestedByName: string;
  reviewerName: string | null;
  requestedAt: Date;
  decidedAt: Date | null;
  soldTicketCount: number;
}

export interface OrganizerCancelledEventRow {
  id: string;
  title: string;
  venueName: string;
  startTime: Date;
  updatedAt: Date;
  hadRequest: boolean;
}

export interface OrganizerCancellationData {
  eligibleEvents: OrganizerEligibleEvent[];
  requests: OrganizerCancellationRequestRow[];
  cancelledEvents: OrganizerCancelledEventRow[];
}

export async function getOrganizerCancellationData(
  orgId: string,
): Promise<OrganizerCancellationData> {
  const now = new Date();

  const eligibleRows = await db
    .select({
      id: events.id,
      title: events.title,
      venueName: events.venueName,
      startTime: events.startTime,
      archivedAt: events.archivedAt,
      requestStatus: eventCancellationRequests.status,
      rejectionReason: eventCancellationRequests.rejectionReason,
    })
    .from(events)
    .leftJoin(eventCancellationRequests, eq(eventCancellationRequests.eventId, events.id))
    .where(
      and(
        eq(events.organizationId, orgId),
        eq(events.status, "PUBLISHED"),
        gt(events.startTime, now),
      ),
    )
    .orderBy(asc(events.startTime));

  const requestRows = await db
    .select({
      eventId: eventCancellationRequests.eventId,
      eventTitle: events.title,
      eventStatus: events.status,
      startTime: events.startTime,
      reason: eventCancellationRequests.reason,
      status: eventCancellationRequests.status,
      rejectionReason: eventCancellationRequests.rejectionReason,
      requestedBy: eventCancellationRequests.requestedBy,
      reviewerId: eventCancellationRequests.reviewerId,
      requestedAt: eventCancellationRequests.requestedAt,
      decidedAt: eventCancellationRequests.decidedAt,
    })
    .from(eventCancellationRequests)
    .innerJoin(events, eq(eventCancellationRequests.eventId, events.id))
    .where(eq(events.organizationId, orgId))
    .orderBy(desc(eventCancellationRequests.requestedAt));

  const cancelledRows = await db
    .select({
      id: events.id,
      title: events.title,
      venueName: events.venueName,
      startTime: events.startTime,
      updatedAt: events.updatedAt,
      requestStatus: eventCancellationRequests.status,
    })
    .from(events)
    .leftJoin(eventCancellationRequests, eq(eventCancellationRequests.eventId, events.id))
    .where(and(eq(events.organizationId, orgId), eq(events.status, "CANCELLED")))
    .orderBy(desc(events.updatedAt));

  const allEventIds = [
    ...new Set([
      ...eligibleRows.map((e) => e.id),
      ...requestRows.map((r) => r.eventId),
    ]),
  ];
  const statsMap = await loadEventStatsMap(allEventIds);

  const userIds = [
    ...new Set(
      requestRows.flatMap((r) => (r.reviewerId ? [r.requestedBy, r.reviewerId] : [r.requestedBy])),
    ),
  ];
  const userRows =
    userIds.length > 0
      ? await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const userNameMap = new Map(userRows.map((u) => [u.id, u.name]));

  return {
    eligibleEvents: eligibleRows.map((e) => {
      const stats = statsMap.get(e.id) ?? EMPTY_STATS;
      return {
        id: e.id,
        title: e.title,
        venueName: e.venueName,
        startTime: e.startTime,
        archivedAt: e.archivedAt,
        soldTicketCount: stats.soldTicketCount,
        activeTicketCount: stats.activeTicketCount,
        usedTicketCount: stats.usedTicketCount,
        requestStatus: (e.requestStatus as CancellationRequestStatus | null) ?? null,
        rejectionReason: e.rejectionReason,
      };
    }),
    requests: requestRows.map((r) => {
      const stats = statsMap.get(r.eventId) ?? EMPTY_STATS;
      return {
        eventId: r.eventId,
        eventTitle: r.eventTitle,
        eventStatus: r.eventStatus,
        startTime: r.startTime,
        reason: r.reason,
        status: r.status as CancellationRequestStatus,
        rejectionReason: r.rejectionReason,
        requestedByName: userNameMap.get(r.requestedBy) ?? "Thành viên BTC",
        reviewerName: r.reviewerId ? (userNameMap.get(r.reviewerId) ?? null) : null,
        requestedAt: r.requestedAt,
        decidedAt: r.decidedAt,
        soldTicketCount: stats.soldTicketCount,
      };
    }),
    cancelledEvents: cancelledRows.map((e) => ({
      id: e.id,
      title: e.title,
      venueName: e.venueName,
      startTime: e.startTime,
      updatedAt: e.updatedAt,
      hadRequest: e.requestStatus === "APPROVED",
    })),
  };
}

export interface AdminCancellationRequestRow {
  eventId: string;
  eventTitle: string;
  eventStatus: string;
  eventArchivedAt: Date | null;
  organizationId: string;
  organizationName: string;
  startTime: Date;
  reason: string;
  status: CancellationRequestStatus;
  rejectionReason: string | null;
  requestedByName: string;
  requestedByEmail: string;
  reviewerName: string | null;
  requestedAt: Date;
  decidedAt: Date | null;
  activeTicketCount: number;
  usedTicketCount: number;
  refundPendingTicketCount: number;
  totalPaidRevenue: number;
  canApprove: boolean;
}

export interface AdminDirectCancelCandidate {
  id: string;
  title: string;
  organizationName: string;
  venueName: string;
  startTime: Date;
  archivedAt: Date | null;
  activeTicketCount: number;
  usedTicketCount: number;
  refundPendingTicketCount: number;
  totalPaidRevenue: number;
  requestStatus: CancellationRequestStatus | null;
}

export interface AdminCancellationData {
  requests: AdminCancellationRequestRow[];
  counts: {
    all: number;
    pending: number;
    approved: number;
    rejected: number;
  };
  directCancelCandidates: AdminDirectCancelCandidate[];
}

export async function getAdminCancellationData(
  statusFilter: CancellationStatusFilter = "ALL",
): Promise<AdminCancellationData> {
  const now = new Date();

  const allRequestRows = await db
    .select({
      eventId: eventCancellationRequests.eventId,
      eventTitle: events.title,
      eventStatus: events.status,
      eventArchivedAt: events.archivedAt,
      organizationId: organizations.id,
      organizationName: organizations.name,
      startTime: events.startTime,
      reason: eventCancellationRequests.reason,
      status: eventCancellationRequests.status,
      rejectionReason: eventCancellationRequests.rejectionReason,
      requestedBy: eventCancellationRequests.requestedBy,
      reviewerId: eventCancellationRequests.reviewerId,
      requestedAt: eventCancellationRequests.requestedAt,
      decidedAt: eventCancellationRequests.decidedAt,
    })
    .from(eventCancellationRequests)
    .innerJoin(events, eq(eventCancellationRequests.eventId, events.id))
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .orderBy(desc(eventCancellationRequests.requestedAt));

  const candidateRows = await db
    .select({
      id: events.id,
      title: events.title,
      organizationName: organizations.name,
      venueName: events.venueName,
      startTime: events.startTime,
      archivedAt: events.archivedAt,
      requestStatus: eventCancellationRequests.status,
    })
    .from(events)
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .leftJoin(eventCancellationRequests, eq(eventCancellationRequests.eventId, events.id))
    .where(and(eq(events.status, "PUBLISHED"), gt(events.startTime, now)))
    .orderBy(asc(events.startTime));

  let pending = 0;
  let approved = 0;
  let rejected = 0;
  for (const row of allRequestRows) {
    if (row.status === "PENDING") pending += 1;
    else if (row.status === "APPROVED") approved += 1;
    else if (row.status === "REJECTED") rejected += 1;
  }

  const filteredRequests =
    statusFilter === "ALL"
      ? allRequestRows
      : allRequestRows.filter((row) => row.status === statusFilter);

  const allEventIds = [
    ...new Set([
      ...filteredRequests.map((r) => r.eventId),
      ...candidateRows.map((c) => c.id),
    ]),
  ];
  const statsMap = await loadEventStatsMap(allEventIds);

  const userIds = [
    ...new Set(
      filteredRequests.flatMap((r) =>
        r.reviewerId ? [r.requestedBy, r.reviewerId] : [r.requestedBy],
      ),
    ),
  ];
  const userRows =
    userIds.length > 0
      ? await db
          .select({ id: users.id, name: users.name, email: users.email })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  return {
    requests: filteredRequests.map((r) => {
      const stats = statsMap.get(r.eventId) ?? EMPTY_STATS;
      const requester = userMap.get(r.requestedBy);
      const reviewer = r.reviewerId ? userMap.get(r.reviewerId) : undefined;
      return {
        eventId: r.eventId,
        eventTitle: r.eventTitle,
        eventStatus: r.eventStatus,
        eventArchivedAt: r.eventArchivedAt,
        organizationId: r.organizationId,
        organizationName: r.organizationName,
        startTime: r.startTime,
        reason: r.reason,
        status: r.status as CancellationRequestStatus,
        rejectionReason: r.rejectionReason,
        requestedByName: requester?.name ?? "Không rõ",
        requestedByEmail: requester?.email ?? "",
        reviewerName: reviewer?.name ?? null,
        requestedAt: r.requestedAt,
        decidedAt: r.decidedAt,
        activeTicketCount: stats.activeTicketCount,
        usedTicketCount: stats.usedTicketCount,
        refundPendingTicketCount: stats.refundPendingTicketCount,
        totalPaidRevenue: stats.totalPaidRevenue,
        canApprove:
          r.status === "PENDING" &&
          r.eventStatus === "PUBLISHED" &&
          now.getTime() < r.startTime.getTime(),
      };
    }),
    counts: {
      all: allRequestRows.length,
      pending,
      approved,
      rejected,
    },
    directCancelCandidates: candidateRows.map((c) => {
      const stats = statsMap.get(c.id) ?? EMPTY_STATS;
      return {
        id: c.id,
        title: c.title,
        organizationName: c.organizationName,
        venueName: c.venueName,
        startTime: c.startTime,
        archivedAt: c.archivedAt,
        activeTicketCount: stats.activeTicketCount,
        usedTicketCount: stats.usedTicketCount,
        refundPendingTicketCount: stats.refundPendingTicketCount,
        totalPaidRevenue: stats.totalPaidRevenue,
        requestStatus: (c.requestStatus as CancellationRequestStatus | null) ?? null,
      };
    }),
  };
}
