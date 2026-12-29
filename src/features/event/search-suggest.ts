import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/db";
import { eventCategories, events, organizations, seats, zones } from "@/db/schema";
import {
  computeEventHotScore,
  rankEventSuggestions,
  type RankedEventSuggestion,
  type SearchableEventCandidate,
} from "@/lib/text-search";
import { classifySaleBadge } from "./catalog-queries";

export type EventSearchSuggestion = RankedEventSuggestion;

async function fetchSearchCandidatesFromDb(): Promise<SearchableEventCandidate[]> {
  const now = new Date();

  const seatAggSq = db
    .select({
      zoneId: seats.zoneId,
      totalSeatRows: sql<number>`count(*)::int`.as("total_seat_rows"),
      soldSeatRows: sql<number>`count(*) FILTER (WHERE ${seats.status} = 'SOLD')::int`.as(
        "sold_seat_rows",
      ),
      availSeatRows: sql<number>`count(*) FILTER (WHERE ${seats.status} = 'AVAILABLE')::int`.as(
        "avail_seat_rows",
      ),
    })
    .from(seats)
    .groupBy(seats.zoneId)
    .as("seat_agg");

  const zoneAggSq = db
    .select({
      eventId: zones.eventId,
      minPrice: sql<string | null>`MIN(${zones.price})`.as("min_price"),
      capacity: sql<number>`COALESCE(SUM(CASE WHEN ${zones.type} = 'STANDING' THEN COALESCE(${zones.capacity}, 0) ELSE COALESCE(${seatAggSq.totalSeatRows}, 0) END), 0)::int`.as(
        "total_capacity",
      ),
      soldCount: sql<number>`COALESCE(SUM(CASE WHEN ${zones.type} = 'STANDING' THEN COALESCE(${zones.soldQuantity}, 0) ELSE COALESCE(${seatAggSq.soldSeatRows}, 0) END), 0)::int`.as(
        "total_sold",
      ),
      availableCount: sql<number>`COALESCE(SUM(CASE WHEN ${zones.type} = 'STANDING' THEN GREATEST(0, COALESCE(${zones.capacity}, 0) - COALESCE(${zones.heldQuantity}, 0) - COALESCE(${zones.soldQuantity}, 0)) ELSE COALESCE(${seatAggSq.availSeatRows}, 0) END), 0)::int`.as(
        "total_available",
      ),
    })
    .from(zones)
    .leftJoin(seatAggSq, eq(zones.id, seatAggSq.zoneId))
    .groupBy(zones.eventId)
    .as("zone_agg");

  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      coverImageUrl: events.coverImageUrl,
      categoryName: eventCategories.name,
      organizationName: organizations.name,
      saleStart: events.saleStart,
      saleEnd: events.saleEnd,
      startTime: events.startTime,
      minPrice: zoneAggSq.minPrice,
      capacity: zoneAggSq.capacity,
      soldCount: zoneAggSq.soldCount,
      availableCount: zoneAggSq.availableCount,
    })
    .from(events)
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
    .leftJoin(zoneAggSq, eq(events.id, zoneAggSq.eventId))
    .where(
      and(
        eq(events.status, "PUBLISHED"),
        isNull(events.archivedAt),
        eq(organizations.status, "APPROVED"),
      ),
    )
    .orderBy(asc(events.startTime), asc(events.id))
    .limit(120);

  return rows.map((row) => {
    const saleBadge = classifySaleBadge(row.saleStart, row.saleEnd, now);
    const daysUntilStart = (row.startTime.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
    const soldCount = row.soldCount ?? 0;
    const capacity = row.capacity ?? 0;
    const availableCount = row.availableCount ?? 0;

    return {
      id: row.id,
      title: row.title,
      venueName: row.venueName,
      venueAddress: row.venueAddress,
      categoryName: row.categoryName,
      organizationName: row.organizationName,
      coverImageUrl: row.coverImageUrl,
      startTimeIso: row.startTime.toISOString(),
      minPrice: row.minPrice === null || row.minPrice === undefined ? null : Number(row.minPrice),
      soldCount,
      capacity,
      availableCount,
      saleBadge,
      hotScore: computeEventHotScore({
        soldCount,
        capacity,
        isOnSale: saleBadge === "ON_SALE",
        isUpcomingSale: saleBadge === "UPCOMING_SALE",
        daysUntilStart,
      }),
    };
  });
}

const getCachedSearchCandidates = unstable_cache(
  fetchSearchCandidatesFromDb,
  ["public-hot-event-search-candidates"],
  { revalidate: 30 },
);

export async function getSearchSuggestions(
  query: string,
  limit = 6,
): Promise<EventSearchSuggestion[]> {
  try {
    const candidates = await getCachedSearchCandidates();
    return rankEventSuggestions(candidates, query, limit);
  } catch {
    return [];
  }
}
