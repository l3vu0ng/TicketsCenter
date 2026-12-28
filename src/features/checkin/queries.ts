import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  checkInLogs,
  eventCategories,
  events,
  orderItems,
  orders,
  organizationMembers,
  organizations,
  tickets,
  users,
  zones,
} from "@/db/schema";
import { CHECK_IN_OPEN_BEFORE_MS, isCheckInWindowOpen } from "@/lib/money";
import type { OrgMemberRole } from "@/lib/session";
import {
  type CheckInDbResult,
  type CheckInDetailCode,
  CheckInServiceError,
  type CheckInWindowState,
  getCheckInWindowState,
  uuidSchema,
} from "./validators";

export interface CheckInEligibleEventItem {
  id: string;
  title: string;
  venueName: string;
  venueAddress: string;
  categoryName: string;
  organizationId: string;
  organizationName: string;
  startTime: Date;
  endTime: Date;
  checkInOpenAt: Date;
  archivedAt: Date | null;
  status: string;
  windowOpen: boolean;
  windowState: CheckInWindowState;
  issuedCount: number;
  checkedInCount: number;
  memberRole: OrgMemberRole;
}

export async function listCheckInEligibleEvents(
  userId: string,
  now = new Date(),
): Promise<CheckInEligibleEventItem[]> {
  if (!uuidSchema.safeParse(userId).success) {
    return [];
  }

  // Intentionally DO NOT filter events.archivedAt IS NULL:
  // Archived PUBLISHED events remain eligible for valid ticket check-in.
  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      categoryName: eventCategories.name,
      organizationId: organizations.id,
      organizationName: organizations.name,
      startTime: events.startTime,
      endTime: events.endTime,
      archivedAt: events.archivedAt,
      status: events.status,
      memberRole: organizationMembers.role,
    })
    .from(events)
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .innerJoin(
      organizationMembers,
      and(
        eq(organizationMembers.organizationId, organizations.id),
        eq(organizationMembers.userId, userId),
        eq(organizationMembers.active, true),
        inArray(organizationMembers.role, ["MANAGER", "CHECK_IN_STAFF"]),
      ),
    )
    .innerJoin(users, and(eq(users.id, userId), eq(users.status, "ACTIVE")))
    .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
    .where(and(eq(organizations.status, "APPROVED"), eq(events.status, "PUBLISHED")));

  if (rows.length === 0) {
    return [];
  }

  const eventIds = rows.map((r) => r.id);
  const ticketAgg = await db
    .select({
      eventId: orders.eventId,
      issuedCount: sql<number>`count(*) filter (where ${tickets.status} in ('ACTIVE', 'USED'))::int`,
      checkedInCount: sql<number>`count(*) filter (where ${tickets.status} = 'USED')::int`,
    })
    .from(tickets)
    .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(inArray(orders.eventId, eventIds))
    .groupBy(orders.eventId);

  const statsByEvent = new Map<string, { issuedCount: number; checkedInCount: number }>();
  for (const agg of ticketAgg) {
    statsByEvent.set(agg.eventId, {
      issuedCount: Number(agg.issuedCount),
      checkedInCount: Number(agg.checkedInCount),
    });
  }

  const mapped: CheckInEligibleEventItem[] = rows.map((r) => {
    const stats = statsByEvent.get(r.id) ?? { issuedCount: 0, checkedInCount: 0 };
    const eventWindow = { status: r.status, startTime: r.startTime, endTime: r.endTime };
    return {
      id: r.id,
      title: r.title,
      venueName: r.venueName,
      venueAddress: r.venueAddress,
      categoryName: r.categoryName,
      organizationId: r.organizationId,
      organizationName: r.organizationName,
      startTime: r.startTime,
      endTime: r.endTime,
      checkInOpenAt: new Date(r.startTime.getTime() - CHECK_IN_OPEN_BEFORE_MS),
      archivedAt: r.archivedAt,
      status: r.status,
      windowOpen: isCheckInWindowOpen(eventWindow, now),
      windowState: getCheckInWindowState(eventWindow, now),
      issuedCount: stats.issuedCount,
      checkedInCount: stats.checkedInCount,
      memberRole: r.memberRole as OrgMemberRole,
    };
  });

  const stateRank: Record<CheckInWindowState, number> = {
    OPEN: 0,
    NOT_YET_OPEN: 1,
    ENDED: 2,
    CANCELLED: 3,
    UNAVAILABLE: 4,
  };

  mapped.sort((a, b) => {
    const rankDiff = stateRank[a.windowState] - stateRank[b.windowState];
    if (rankDiff !== 0) return rankDiff;
    if (a.windowState === "ENDED") {
      return b.startTime.getTime() - a.startTime.getTime();
    }
    return a.startTime.getTime() - b.startTime.getTime();
  });

  return mapped;
}

export interface ZoneCheckInStat {
  zoneId: string;
  zoneName: string;
  zoneType: string;
  issued: number;
  used: number;
}

export interface ScannerEventStats {
  totalIssued: number;
  totalUsed: number;
  zones: ZoneCheckInStat[];
}

export interface RecentCheckInLogItem {
  id: string;
  scannedAt: Date;
  result: CheckInDbResult;
  detailCode: CheckInDetailCode;
  zoneName: string | null;
  seatLabel: string | null;
  staffName: string;
}

export interface ScannerEventContext {
  event: {
    id: string;
    title: string;
    venueName: string;
    venueAddress: string;
    categoryName: string;
    organizationId: string;
    organizationName: string;
    status: string;
    archivedAt: Date | null;
    startTime: Date;
    endTime: Date;
    checkInOpenAt: Date;
  };
  memberRole: OrgMemberRole;
  windowOpen: boolean;
  windowState: CheckInWindowState;
  stats: ScannerEventStats;
  recentLogs: RecentCheckInLogItem[];
}

export async function getScannerStats(eventId: string): Promise<ScannerEventStats> {
  if (!uuidSchema.safeParse(eventId).success) {
    return { totalIssued: 0, totalUsed: 0, zones: [] };
  }

  const zoneRows = await db
    .select({
      id: zones.id,
      name: zones.name,
      type: zones.type,
    })
    .from(zones)
    .where(eq(zones.eventId, eventId))
    .orderBy(zones.name);

  const aggRows = await db
    .select({
      zoneId: orderItems.zoneId,
      issued: sql<number>`count(*) filter (where ${tickets.status} in ('ACTIVE', 'USED'))::int`,
      used: sql<number>`count(*) filter (where ${tickets.status} = 'USED')::int`,
    })
    .from(tickets)
    .innerJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(eq(orders.eventId, eventId))
    .groupBy(orderItems.zoneId);

  const aggByZone = new Map<string, { issued: number; used: number }>();
  for (const row of aggRows) {
    aggByZone.set(row.zoneId, {
      issued: Number(row.issued),
      used: Number(row.used),
    });
  }

  let totalIssued = 0;
  let totalUsed = 0;
  const zoneStats: ZoneCheckInStat[] = zoneRows.map((z) => {
    const agg = aggByZone.get(z.id) ?? { issued: 0, used: 0 };
    totalIssued += agg.issued;
    totalUsed += agg.used;
    return {
      zoneId: z.id,
      zoneName: z.name,
      zoneType: z.type,
      issued: agg.issued,
      used: agg.used,
    };
  });

  return {
    totalIssued,
    totalUsed,
    zones: zoneStats,
  };
}

/**
 * Returns recent check-in logs with strict projection:
 * NEVER exposes raw QR content, ticketCode, ticketId, or WRONG_EVENT buyer details.
 */
export async function listRecentCheckInLogs(
  eventId: string,
  limit = 25,
): Promise<RecentCheckInLogItem[]> {
  if (!uuidSchema.safeParse(eventId).success) {
    return [];
  }

  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = await db
    .select({
      id: checkInLogs.id,
      scannedAt: checkInLogs.scannedAt,
      result: checkInLogs.result,
      detailCode: checkInLogs.detailCode,
      zoneName: orderItems.zoneNameSnapshot,
      seatLabel: orderItems.seatLabelSnapshot,
      staffName: users.name,
    })
    .from(checkInLogs)
    .innerJoin(users, eq(checkInLogs.actorId, users.id))
    .leftJoin(
      tickets,
      and(eq(checkInLogs.ticketId, tickets.id), sql`${checkInLogs.result} <> 'WRONG_EVENT'`),
    )
    .leftJoin(orderItems, eq(tickets.orderItemId, orderItems.id))
    .where(eq(checkInLogs.eventId, eventId))
    .orderBy(desc(checkInLogs.scannedAt), desc(checkInLogs.id))
    .limit(safeLimit);

  return rows.map((r) => ({
    id: r.id,
    scannedAt: r.scannedAt,
    result: r.result as CheckInDbResult,
    detailCode: r.detailCode as CheckInDetailCode,
    zoneName: r.result === "WRONG_EVENT" ? null : r.zoneName,
    seatLabel: r.result === "WRONG_EVENT" ? null : r.seatLabel,
    staffName: r.staffName,
  }));
}

export async function getScannerEventContext(
  userId: string,
  eventId: string,
  now = new Date(),
): Promise<ScannerEventContext | null> {
  if (!uuidSchema.safeParse(userId).success || !uuidSchema.safeParse(eventId).success) {
    return null;
  }

  const [ev] = await db
    .select({
      id: events.id,
      title: events.title,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      categoryName: eventCategories.name,
      organizationId: organizations.id,
      organizationName: organizations.name,
      organizationStatus: organizations.status,
      status: events.status,
      archivedAt: events.archivedAt,
      startTime: events.startTime,
      endTime: events.endTime,
    })
    .from(events)
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
    .where(eq(events.id, eventId))
    .limit(1);

  if (!ev) {
    return null;
  }

  // Strictly enforce active org membership even for platform ADMIN accounts.
  const [membership] = await db
    .select({ role: organizationMembers.role })
    .from(organizationMembers)
    .innerJoin(users, and(eq(users.id, userId), eq(users.status, "ACTIVE")))
    .where(
      and(
        eq(organizationMembers.organizationId, ev.organizationId),
        eq(organizationMembers.userId, userId),
        eq(organizationMembers.active, true),
        inArray(organizationMembers.role, ["MANAGER", "CHECK_IN_STAFF"]),
      ),
    )
    .limit(1);

  if (!membership || ev.organizationStatus !== "APPROVED") {
    throw new CheckInServiceError(
      "FORBIDDEN",
      "Bạn cần là Quản lý hoặc Nhân viên soát vé đang hoạt động của tổ chức để truy cập cổng soát vé sự kiện này.",
    );
  }

  const [stats, recentLogs] = await Promise.all([
    getScannerStats(ev.id),
    listRecentCheckInLogs(ev.id, 25),
  ]);

  const eventWindow = { status: ev.status, startTime: ev.startTime, endTime: ev.endTime };
  return {
    event: {
      id: ev.id,
      title: ev.title,
      venueName: ev.venueName,
      venueAddress: ev.venueAddress,
      categoryName: ev.categoryName,
      organizationId: ev.organizationId,
      organizationName: ev.organizationName,
      status: ev.status,
      archivedAt: ev.archivedAt,
      startTime: ev.startTime,
      endTime: ev.endTime,
      checkInOpenAt: new Date(ev.startTime.getTime() - CHECK_IN_OPEN_BEFORE_MS),
    },
    memberRole: membership.role as OrgMemberRole,
    windowOpen: isCheckInWindowOpen(eventWindow, now),
    windowState: getCheckInWindowState(eventWindow, now),
    stats,
    recentLogs,
  };
}
