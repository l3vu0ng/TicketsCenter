import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { coupons, eventWaitlist, events, orders, ticketHolds } from "@/db/schema";

export interface CouponRoiItem {
  code: string;
  paidOrderCount: number;
  totalDiscount: number;
  grossRevenue: number;
}

export interface OrganizerFunnelMetrics {
  totalHolds: number;
  consumedHolds: number;
  releasedHolds: number;
  activeHolds: number;
  paidOrders: number;
  expiredOrCancelledOrders: number;
  holdToPaidRate: number;
  waitingSubscribers: number;
  couponRoi: CouponRoiItem[];
}

export async function getOrganizerFunnelMetrics(
  organizationId: string,
  fromUtc: Date,
  toUtc: Date,
): Promise<OrganizerFunnelMetrics> {
  const fromIso = fromUtc.toISOString();
  const toIso = toUtc.toISOString();

  const [holdRows, orderRows, waitlistRows, couponRows] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        consumed: sql<number>`count(*) FILTER (WHERE ${ticketHolds.status} = 'CONSUMED')::int`,
        released: sql<number>`count(*) FILTER (WHERE ${ticketHolds.status} = 'RELEASED')::int`,
        active: sql<number>`count(*) FILTER (WHERE ${ticketHolds.status} = 'ACTIVE')::int`,
      })
      .from(ticketHolds)
      .innerJoin(events, eq(ticketHolds.eventId, events.id))
      .where(
        and(
          eq(events.organizationId, organizationId),
          sql`${ticketHolds.createdAt} >= ${fromIso}::timestamptz AND ${ticketHolds.createdAt} < ${toIso}::timestamptz`,
        ),
      ),
    db
      .select({
        paid: sql<number>`count(*) FILTER (WHERE ${orders.status} = 'PAID')::int`,
        dropped: sql<number>`count(*) FILTER (WHERE ${orders.status} IN ('EXPIRED', 'CANCELLED'))::int`,
      })
      .from(orders)
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(
        and(
          eq(events.organizationId, organizationId),
          sql`${orders.createdAt} >= ${fromIso}::timestamptz AND ${orders.createdAt} < ${toIso}::timestamptz`,
        ),
      ),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(eventWaitlist)
      .innerJoin(events, eq(eventWaitlist.eventId, events.id))
      .where(
        and(eq(events.organizationId, organizationId), eq(eventWaitlist.status, "WAITING")),
      ),
    db
      .select({
        code: coupons.code,
        paidOrderCount: sql<number>`count(${orders.id})::int`,
        totalDiscount: sql<string>`COALESCE(SUM(${orders.discountAmount}), 0)`,
        grossRevenue: sql<string>`COALESCE(SUM(${orders.totalAmount}), 0)`,
      })
      .from(orders)
      .innerJoin(events, eq(orders.eventId, events.id))
      .innerJoin(coupons, eq(orders.couponId, coupons.id))
      .where(
        and(
          eq(events.organizationId, organizationId),
          eq(orders.status, "PAID"),
          sql`${orders.paidAt} >= ${fromIso}::timestamptz AND ${orders.paidAt} < ${toIso}::timestamptz`,
        ),
      )
      .groupBy(coupons.code),
  ]);

  const totalHolds = holdRows[0]?.total ?? 0;
  const consumedHolds = holdRows[0]?.consumed ?? 0;
  const releasedHolds = holdRows[0]?.released ?? 0;
  const activeHolds = holdRows[0]?.active ?? 0;
  const paidOrders = orderRows[0]?.paid ?? 0;
  const expiredOrCancelledOrders = orderRows[0]?.dropped ?? 0;
  const holdToPaidRate = totalHolds > 0 ? Math.round((paidOrders / totalHolds) * 1000) / 10 : 0;

  return {
    totalHolds,
    consumedHolds,
    releasedHolds,
    activeHolds,
    paidOrders,
    expiredOrCancelledOrders,
    holdToPaidRate,
    waitingSubscribers: waitlistRows[0]?.total ?? 0,
    couponRoi: couponRows
      .map((r) => ({
        code: r.code,
        paidOrderCount: r.paidOrderCount,
        totalDiscount: Number(r.totalDiscount),
        grossRevenue: Number(r.grossRevenue),
      }))
      .sort((a, b) => b.grossRevenue - a.grossRevenue),
  };
}
