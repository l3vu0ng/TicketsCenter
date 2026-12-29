import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  eventCategories,
  events,
  orders,
  organizations,
  refunds,
  seats,
  settlements,
  tickets,
  users,
  zones,
} from "@/db/schema";
import { isCheckInWindowOpen } from "@/lib/money";
import { uuidSchema } from "@/features/checkin/validators";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DashboardDailyPoint {
  /** YYYY-MM-DD in Asia/Ho_Chi_Minh */
  dateKey: string;
  /** DD/MM label for chart axis */
  label: string;
  gross: number;
  refunds: number;
  net: number;
}

function getVnDayWindow(count: number, now = new Date()): Array<{
  dateKey: string;
  label: string;
  startUtc: Date;
}> {
  const shifted = new Date(now.getTime() + VN_OFFSET_MS);
  const todayMidnightMs = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  );

  const days: Array<{ dateKey: string; label: string; startUtc: Date }> = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const dayShifted = new Date(todayMidnightMs - i * DAY_MS);
    const y = dayShifted.getUTCFullYear();
    const m = String(dayShifted.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dayShifted.getUTCDate()).padStart(2, "0");
    days.push({
      dateKey: `${y}-${m}-${d}`,
      label: `${d}/${m}`,
      startUtc: new Date(dayShifted.getTime() - VN_OFFSET_MS),
    });
  }
  return days;
}

function buildDailySeries(
  days: Array<{ dateKey: string; label: string }>,
  grossMap: Map<string, number>,
  refundMap: Map<string, number>,
): DashboardDailyPoint[] {
  return days.map((d) => {
    const gross = grossMap.get(d.dateKey) ?? 0;
    const refund = refundMap.get(d.dateKey) ?? 0;
    return {
      dateKey: d.dateKey,
      label: d.label,
      gross,
      refunds: refund,
      net: gross - refund,
    };
  });
}

export interface OrganizerDashboardEventItem {
  id: string;
  title: string;
  categoryName: string;
  venueName: string;
  status: string;
  archivedAt: Date | null;
  startTime: Date;
  endTime: Date;
  totalCapacity: number;
  soldCount: number;
  windowOpen: boolean;
}

export interface OrganizerDashboardData {
  kpis: {
    totalEvents: number;
    pendingEvents: number;
    paidOrdersCount: number;
    grossRevenue: number;
    completedRefunds: number;
    netCashflow: number;
  };
  dailySeries7d: DashboardDailyPoint[];
  recentEvents: OrganizerDashboardEventItem[];
}

export async function getOrganizerDashboardData(
  orgId: string,
  now = new Date(),
): Promise<OrganizerDashboardData> {
  if (!uuidSchema.safeParse(orgId).success) {
    return {
      kpis: {
        totalEvents: 0,
        pendingEvents: 0,
        paidOrdersCount: 0,
        grossRevenue: 0,
        completedRefunds: 0,
        netCashflow: 0,
      },
      dailySeries7d: buildDailySeries(getVnDayWindow(7, now), new Map(), new Map()),
      recentEvents: [],
    };
  }

  const days = getVnDayWindow(7, now);
  const windowStartUtc = days[0]!.startUtc;
  const windowEndUtc = new Date(days[days.length - 1]!.startUtc.getTime() + DAY_MS);

  const orderDayExpr = sql<string>`to_char((${orders.paidAt} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD')`;
  const refundDayExpr = sql<string>`to_char((coalesce(${refunds.processedAt}, ${refunds.updatedAt}) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD')`;

  const [
    eventCountRows,
    orderAggRows,
    refundAggRows,
    dailyOrderRows,
    dailyRefundRows,
    recentEventRows,
  ] = await Promise.all([
    db
      .select({
        totalEvents: sql<number>`count(*)::int`,
        pendingEvents: sql<number>`count(*) filter (where ${events.status} = 'PENDING_APPROVAL')::int`,
      })
      .from(events)
      .where(eq(events.organizationId, orgId)),
    db
      .select({
        paidOrdersCount: sql<number>`count(*)::int`,
        grossRevenue: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
      })
      .from(orders)
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(and(eq(events.organizationId, orgId), eq(orders.status, "PAID"))),
    db
      .select({
        completedRefunds: sql<string>`coalesce(sum(${refunds.amount}), 0)::text`,
      })
      .from(refunds)
      .innerJoin(orders, eq(refunds.orderId, orders.id))
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(
        and(
          eq(events.organizationId, orgId),
          eq(refunds.status, "COMPLETED"),
          eq(refunds.purpose, "CUSTOMER_REFUND"),
        ),
      ),
    db
      .select({
        dayKey: orderDayExpr,
        gross: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
      })
      .from(orders)
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(
        and(
          eq(events.organizationId, orgId),
          eq(orders.status, "PAID"),
          gte(orders.paidAt, windowStartUtc),
          lt(orders.paidAt, windowEndUtc),
        ),
      )
      .groupBy(orderDayExpr),
    db
      .select({
        dayKey: refundDayExpr,
        refundTotal: sql<string>`coalesce(sum(${refunds.amount}), 0)::text`,
      })
      .from(refunds)
      .innerJoin(orders, eq(refunds.orderId, orders.id))
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(
        and(
          eq(events.organizationId, orgId),
          eq(refunds.status, "COMPLETED"),
          eq(refunds.purpose, "CUSTOMER_REFUND"),
          sql`coalesce(${refunds.processedAt}, ${refunds.updatedAt}) >= ${windowStartUtc.toISOString()}::timestamptz`,
          sql`coalesce(${refunds.processedAt}, ${refunds.updatedAt}) < ${windowEndUtc.toISOString()}::timestamptz`,
        ),
      )
      .groupBy(refundDayExpr),
    db
      .select({
        id: events.id,
        title: events.title,
        categoryName: eventCategories.name,
        venueName: events.venueName,
        status: events.status,
        archivedAt: events.archivedAt,
        startTime: events.startTime,
        endTime: events.endTime,
      })
      .from(events)
      .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
      .where(eq(events.organizationId, orgId))
      .orderBy(desc(events.updatedAt), desc(events.createdAt))
      .limit(6),
  ]);

  const grossMap = new Map<string, number>();
  for (const row of dailyOrderRows) {
    grossMap.set(row.dayKey, Number(row.gross));
  }
  const refundMap = new Map<string, number>();
  for (const row of dailyRefundRows) {
    refundMap.set(row.dayKey, Number(row.refundTotal));
  }

  const eventIds = recentEventRows.map((e) => e.id);
  const capByEvent = new Map<string, { totalCapacity: number; soldCount: number }>();

  if (eventIds.length > 0) {
    const zoneRows = await db
      .select({
        id: zones.id,
        eventId: zones.eventId,
        type: zones.type,
        capacity: zones.capacity,
        soldQuantity: zones.soldQuantity,
      })
      .from(zones)
      .where(inArray(zones.eventId, eventIds));

    const seatedZoneIds = zoneRows.filter((z) => z.type === "SEATED").map((z) => z.id);
    const seatCounts = new Map<string, { total: number; sold: number }>();

    if (seatedZoneIds.length > 0) {
      const seatAgg = await db
        .select({
          zoneId: seats.zoneId,
          total: sql<number>`count(*)::int`,
          sold: sql<number>`count(*) filter (where ${seats.status} = 'SOLD')::int`,
        })
        .from(seats)
        .where(inArray(seats.zoneId, seatedZoneIds))
        .groupBy(seats.zoneId);

      for (const s of seatAgg) {
        seatCounts.set(s.zoneId, { total: Number(s.total), sold: Number(s.sold) });
      }
    }

    for (const z of zoneRows) {
      const cur = capByEvent.get(z.eventId) ?? { totalCapacity: 0, soldCount: 0 };
      if (z.type === "STANDING") {
        cur.totalCapacity += z.capacity ?? 0;
        cur.soldCount += z.soldQuantity;
      } else {
        const sc = seatCounts.get(z.id);
        cur.totalCapacity += sc?.total ?? 0;
        cur.soldCount += sc?.sold ?? 0;
      }
      capByEvent.set(z.eventId, cur);
    }
  }

  const grossRevenue = Number(orderAggRows[0]?.grossRevenue ?? "0");
  const completedRefunds = Number(refundAggRows[0]?.completedRefunds ?? "0");

  return {
    kpis: {
      totalEvents: Number(eventCountRows[0]?.totalEvents ?? 0),
      pendingEvents: Number(eventCountRows[0]?.pendingEvents ?? 0),
      paidOrdersCount: Number(orderAggRows[0]?.paidOrdersCount ?? 0),
      grossRevenue,
      completedRefunds,
      netCashflow: grossRevenue - completedRefunds,
    },
    dailySeries7d: buildDailySeries(days, grossMap, refundMap),
    recentEvents: recentEventRows.map((ev) => {
      const stats = capByEvent.get(ev.id) ?? { totalCapacity: 0, soldCount: 0 };
      return {
        ...ev,
        totalCapacity: stats.totalCapacity,
        soldCount: stats.soldCount,
        windowOpen: isCheckInWindowOpen(
          { status: ev.status, startTime: ev.startTime, endTime: ev.endTime },
          now,
        ),
      };
    }),
  };
}

export interface AdminFinanceSummary {
  grossRevenue: number;
  completedRefunds: number;
  netCashflow: number;
  paidOrdersCount: number;
}

export interface AdminDashboardData {
  queues: {
    pendingOrganizations: number;
    pendingEvents: number;
    pendingRefunds: number;
    draftSettlements: number;
  };
  scale: {
    totalUsers: number;
    approvedOrganizations: number;
    publishedEvents: number;
    activeTickets: number;
    usedTickets: number;
  };
  cumulative: AdminFinanceSummary;
  today: AdminFinanceSummary & { vnDateLabel: string };
  dailySeries7d: DashboardDailyPoint[];
}

export async function getAdminDashboardData(now = new Date()): Promise<AdminDashboardData> {
  const days = getVnDayWindow(7, now);
  const windowStartUtc = days[0]!.startUtc;
  const todayDay = days[days.length - 1]!;
  const todayStartUtc = todayDay.startUtc;
  const windowEndUtc = new Date(todayStartUtc.getTime() + DAY_MS);

  const orderDayExpr = sql<string>`to_char((${orders.paidAt} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD')`;
  const refundDayExpr = sql<string>`to_char((coalesce(${refunds.processedAt}, ${refunds.updatedAt}) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD')`;

  const [
    pendingOrgRows,
    pendingEventRows,
    pendingRefundRows,
    draftSettlementRows,
    userCountRows,
    approvedOrgRows,
    publishedEventRows,
    ticketCountRows,
    cumOrderRows,
    cumRefundRows,
    todayOrderRows,
    todayRefundRows,
    dailyOrderRows,
    dailyRefundRows,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(organizations)
      .where(eq(organizations.status, "PENDING_APPROVAL")),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(events)
      .where(eq(events.status, "PENDING_APPROVAL")),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(refunds)
      .where(
        and(
          eq(refunds.purpose, "CUSTOMER_REFUND"),
          inArray(refunds.status, [
            "REQUESTED",
            "APPROVED",
            "PROCESSING",
            "RETRYABLE",
            "NEEDS_RECONCILIATION",
          ]),
        ),
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(settlements)
      .where(eq(settlements.status, "DRAFT")),
    db.select({ count: sql<number>`count(*)::int` }).from(users),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(organizations)
      .where(eq(organizations.status, "APPROVED")),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(events)
      .where(eq(events.status, "PUBLISHED")),
    db
      .select({
        activeTickets: sql<number>`count(*) filter (where ${tickets.status} = 'ACTIVE')::int`,
        usedTickets: sql<number>`count(*) filter (where ${tickets.status} = 'USED')::int`,
      })
      .from(tickets),
    db
      .select({
        paidOrdersCount: sql<number>`count(*)::int`,
        grossRevenue: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
      })
      .from(orders)
      .where(eq(orders.status, "PAID")),
    db
      .select({
        completedRefunds: sql<string>`coalesce(sum(${refunds.amount}), 0)::text`,
      })
      .from(refunds)
      .where(and(eq(refunds.status, "COMPLETED"), eq(refunds.purpose, "CUSTOMER_REFUND"))),
    db
      .select({
        paidOrdersCount: sql<number>`count(*)::int`,
        grossRevenue: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
      })
      .from(orders)
      .where(
        and(
          eq(orders.status, "PAID"),
          gte(orders.paidAt, todayStartUtc),
          lt(orders.paidAt, windowEndUtc),
        ),
      ),
    db
      .select({
        completedRefunds: sql<string>`coalesce(sum(${refunds.amount}), 0)::text`,
      })
      .from(refunds)
      .where(
        and(
          eq(refunds.status, "COMPLETED"),
          eq(refunds.purpose, "CUSTOMER_REFUND"),
          sql`coalesce(${refunds.processedAt}, ${refunds.updatedAt}) >= ${todayStartUtc.toISOString()}::timestamptz`,
          sql`coalesce(${refunds.processedAt}, ${refunds.updatedAt}) < ${windowEndUtc.toISOString()}::timestamptz`,
        ),
      ),
    db
      .select({
        dayKey: orderDayExpr,
        gross: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
      })
      .from(orders)
      .where(
        and(
          eq(orders.status, "PAID"),
          gte(orders.paidAt, windowStartUtc),
          lt(orders.paidAt, windowEndUtc),
        ),
      )
      .groupBy(orderDayExpr),
    db
      .select({
        dayKey: refundDayExpr,
        refundTotal: sql<string>`coalesce(sum(${refunds.amount}), 0)::text`,
      })
      .from(refunds)
      .where(
        and(
          eq(refunds.status, "COMPLETED"),
          eq(refunds.purpose, "CUSTOMER_REFUND"),
          sql`coalesce(${refunds.processedAt}, ${refunds.updatedAt}) >= ${windowStartUtc.toISOString()}::timestamptz`,
          sql`coalesce(${refunds.processedAt}, ${refunds.updatedAt}) < ${windowEndUtc.toISOString()}::timestamptz`,
        ),
      )
      .groupBy(refundDayExpr),
  ]);

  const grossMap = new Map<string, number>();
  for (const row of dailyOrderRows) {
    grossMap.set(row.dayKey, Number(row.gross));
  }
  const refundMap = new Map<string, number>();
  for (const row of dailyRefundRows) {
    refundMap.set(row.dayKey, Number(row.refundTotal));
  }

  const cumGross = Number(cumOrderRows[0]?.grossRevenue ?? "0");
  const cumRefund = Number(cumRefundRows[0]?.completedRefunds ?? "0");
  const todayGross = Number(todayOrderRows[0]?.grossRevenue ?? "0");
  const todayRefund = Number(todayRefundRows[0]?.completedRefunds ?? "0");

  return {
    queues: {
      pendingOrganizations: Number(pendingOrgRows[0]?.count ?? 0),
      pendingEvents: Number(pendingEventRows[0]?.count ?? 0),
      pendingRefunds: Number(pendingRefundRows[0]?.count ?? 0),
      draftSettlements: Number(draftSettlementRows[0]?.count ?? 0),
    },
    scale: {
      totalUsers: Number(userCountRows[0]?.count ?? 0),
      approvedOrganizations: Number(approvedOrgRows[0]?.count ?? 0),
      publishedEvents: Number(publishedEventRows[0]?.count ?? 0),
      activeTickets: Number(ticketCountRows[0]?.activeTickets ?? 0),
      usedTickets: Number(ticketCountRows[0]?.usedTickets ?? 0),
    },
    cumulative: {
      grossRevenue: cumGross,
      completedRefunds: cumRefund,
      netCashflow: cumGross - cumRefund,
      paidOrdersCount: Number(cumOrderRows[0]?.paidOrdersCount ?? 0),
    },
    today: {
      vnDateLabel: todayDay.label,
      grossRevenue: todayGross,
      completedRefunds: todayRefund,
      netCashflow: todayGross - todayRefund,
      paidOrdersCount: Number(todayOrderRows[0]?.paidOrdersCount ?? 0),
    },
    dailySeries7d: buildDailySeries(days, grossMap, refundMap),
  };
}
