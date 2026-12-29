import { and, asc, desc, eq, gte, isNull, or, type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import { eventCategories, events, organizations, zones } from "@/db/schema";
import type { EventCategoryOption } from "./queries";

export type CatalogSort = "soonest" | "price_asc" | "price_desc" | "newest";
export type CatalogTimeRange = "all" | "this_week" | "this_month";
export type CatalogPriceRange = "all" | "under_500k" | "500k_1500k" | "over_1500k";
export type SaleBadge = "ON_SALE" | "UPCOMING_SALE" | "SALE_ENDED";

export const DEFAULT_CATALOG_PAGE_SIZE = 9;
export const MAX_CATALOG_PAGE_SIZE = 24;
export const MAX_KEYWORD_LENGTH = 100;

const VALID_SORTS = new Set<CatalogSort>(["soonest", "price_asc", "price_desc", "newest"]);
const VALID_TIME_RANGES = new Set<CatalogTimeRange>(["all", "this_week", "this_month"]);
const VALID_PRICE_RANGES = new Set<CatalogPriceRange>([
  "all",
  "under_500k",
  "500k_1500k",
  "over_1500k",
]);

export interface CatalogSearchParams {
  keyword: string;
  category: string;
  sort: CatalogSort;
  timeRange: CatalogTimeRange;
  priceRange: CatalogPriceRange;
  page: number;
  pageSize: number;
}

export type RawCatalogSearchParams = Record<string, string | string[] | undefined>;

export interface PublicEventCard {
  id: string;
  title: string;
  venueName: string;
  venueAddress: string;
  coverImageUrl: string | null;
  categoryName: string;
  categorySlug: string;
  organizationName: string;
  saleStart: Date;
  saleEnd: Date;
  startTime: Date;
  endTime: Date;
  minPrice: number | null;
  saleBadge: SaleBadge;
}

export interface PublicCatalogResult {
  items: PublicEventCard[];
  featured: PublicEventCard[];
  categories: EventCategoryOption[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

/**
 * Escapes PostgreSQL LIKE/ILIKE wildcards (%, _) and the backslash escape character itself.
 */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, "\\$&");
}

/**
 * Sanitizes and normalizes raw URL searchParams for the public event catalog.
 */
export function parseCatalogSearchParams(raw?: RawCatalogSearchParams): CatalogSearchParams {
  const keyword = firstParam(raw?.keyword).trim().slice(0, MAX_KEYWORD_LENGTH);
  const category = firstParam(raw?.category).trim().toLowerCase().slice(0, MAX_KEYWORD_LENGTH);

  const rawSort = firstParam(raw?.sort).trim();
  const sort: CatalogSort = VALID_SORTS.has(rawSort as CatalogSort)
    ? (rawSort as CatalogSort)
    : "soonest";

  const rawTimeRange = firstParam(raw?.timeRange).trim();
  const timeRange: CatalogTimeRange = VALID_TIME_RANGES.has(rawTimeRange as CatalogTimeRange)
    ? (rawTimeRange as CatalogTimeRange)
    : "all";

  const rawPriceRange = firstParam(raw?.priceRange).trim();
  const priceRange: CatalogPriceRange = VALID_PRICE_RANGES.has(rawPriceRange as CatalogPriceRange)
    ? (rawPriceRange as CatalogPriceRange)
    : "all";

  const parsedPage = Number.parseInt(firstParam(raw?.page), 10);
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const parsedPageSize = Number.parseInt(firstParam(raw?.pageSize), 10);
  const pageSize =
    Number.isFinite(parsedPageSize) && parsedPageSize >= 1
      ? Math.min(parsedPageSize, MAX_CATALOG_PAGE_SIZE)
      : DEFAULT_CATALOG_PAGE_SIZE;

  return { keyword, category, sort, timeRange, priceRange, page, pageSize };
}

/**
 * Classifies an event's ticket sale window relative to `now`.
 */
export function classifySaleBadge(
  saleStart: Date | string,
  saleEnd: Date | string,
  now: Date = new Date(),
): SaleBadge {
  const startMs = new Date(saleStart).getTime();
  const endMs = new Date(saleEnd).getTime();
  const nowMs = now.getTime();

  if (nowMs < startMs) return "UPCOMING_SALE";
  if (nowMs > endMs) return "SALE_ENDED";
  return "ON_SALE";
}

function buildOrderBy(sort: CatalogSort, minPriceCol: SQL) {
  switch (sort) {
    case "price_asc":
      return [sql`${minPriceCol} ASC NULLS LAST`, asc(events.startTime), asc(events.id)];
    case "price_desc":
      return [sql`${minPriceCol} DESC NULLS LAST`, asc(events.startTime), asc(events.id)];
    case "newest":
      return [desc(events.createdAt), asc(events.id)];
    case "soonest":
    default:
      return [asc(events.startTime), asc(events.id)];
  }
}

export async function listPublicCatalogEvents(
  rawParams: Partial<CatalogSearchParams> = {},
  now: Date = new Date(),
): Promise<PublicCatalogResult> {
  const keyword = (rawParams.keyword ?? "").trim().slice(0, MAX_KEYWORD_LENGTH);
  const category = (rawParams.category ?? "").trim().toLowerCase().slice(0, MAX_KEYWORD_LENGTH);
  const sort: CatalogSort =
    rawParams.sort && VALID_SORTS.has(rawParams.sort) ? rawParams.sort : "soonest";
  const timeRange: CatalogTimeRange =
    rawParams.timeRange && VALID_TIME_RANGES.has(rawParams.timeRange)
      ? rawParams.timeRange
      : "all";
  const priceRange: CatalogPriceRange =
    rawParams.priceRange && VALID_PRICE_RANGES.has(rawParams.priceRange)
      ? rawParams.priceRange
      : "all";
  const requestedPage =
    typeof rawParams.page === "number" && Number.isFinite(rawParams.page) && rawParams.page >= 1
      ? Math.floor(rawParams.page)
      : 1;
  const pageSize =
    typeof rawParams.pageSize === "number" &&
    Number.isFinite(rawParams.pageSize) &&
    rawParams.pageSize >= 1
      ? Math.min(Math.floor(rawParams.pageSize), MAX_CATALOG_PAGE_SIZE)
      : DEFAULT_CATALOG_PAGE_SIZE;

  const baseVisibility = and(
    eq(events.status, "PUBLISHED"),
    isNull(events.archivedAt),
    eq(organizations.status, "APPROVED"),
  );

  const conditions: SQL[] = [baseVisibility!];

  if (keyword.length > 0) {
    const pattern = `%${escapeLikePattern(keyword)}%`;
    const keywordMatch = or(
      sql`${events.title} ILIKE ${pattern} ESCAPE '\\'`,
      sql`${events.venueName} ILIKE ${pattern} ESCAPE '\\'`,
      sql`${events.venueAddress} ILIKE ${pattern} ESCAPE '\\'`,
      sql`${organizations.name} ILIKE ${pattern} ESCAPE '\\'`,
    );
    if (keywordMatch) {
      conditions.push(keywordMatch);
    }
  }

  if (category.length > 0) {
    conditions.push(eq(eventCategories.slug, category));
  }

  if (timeRange === "this_week") {
    const endOfWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    conditions.push(sql`${events.startTime} >= ${now.toISOString()}::timestamptz AND ${events.startTime} <= ${endOfWeek.toISOString()}::timestamptz`);
  } else if (timeRange === "this_month") {
    const endOfMonth = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);
    conditions.push(sql`${events.startTime} >= ${now.toISOString()}::timestamptz AND ${events.startTime} <= ${endOfMonth.toISOString()}::timestamptz`);
  }

  const minPriceSq = db
    .select({
      eventId: zones.eventId,
      minPrice: sql<string | null>`MIN(${zones.price})`.as("min_price"),
    })
    .from(zones)
    .groupBy(zones.eventId)
    .as("zone_prices");

  if (priceRange === "under_500k") {
    conditions.push(sql`${minPriceSq.minPrice} IS NOT NULL AND ${minPriceSq.minPrice} < 500000`);
  } else if (priceRange === "500k_1500k") {
    conditions.push(
      sql`${minPriceSq.minPrice} IS NOT NULL AND ${minPriceSq.minPrice} >= 500000 AND ${minPriceSq.minPrice} <= 1500000`,
    );
  } else if (priceRange === "over_1500k") {
    conditions.push(sql`${minPriceSq.minPrice} IS NOT NULL AND ${minPriceSq.minPrice} > 1500000`);
  }

  const whereClause = and(...conditions);

  const runItemQuery = (pageOffset: number) =>
    db
      .select({
        id: events.id,
        title: events.title,
        venueName: events.venueName,
        venueAddress: events.venueAddress,
        coverImageUrl: events.coverImageUrl,
        categoryName: eventCategories.name,
        categorySlug: eventCategories.slug,
        organizationName: organizations.name,
        saleStart: events.saleStart,
        saleEnd: events.saleEnd,
        startTime: events.startTime,
        endTime: events.endTime,
        minPrice: minPriceSq.minPrice,
      })
      .from(events)
      .innerJoin(organizations, eq(events.organizationId, organizations.id))
      .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
      .leftJoin(minPriceSq, eq(events.id, minPriceSq.eventId))
      .where(whereClause)
      .orderBy(...buildOrderBy(sort, sql`${minPriceSq.minPrice}`))
      .limit(pageSize)
      .offset(pageOffset);

  const shouldLoadFeatured =
    keyword.length === 0 &&
    category.length === 0 &&
    timeRange === "all" &&
    priceRange === "all" &&
    requestedPage === 1;

  const featuredQuery = shouldLoadFeatured
    ? db
        .select({
          id: events.id,
          title: events.title,
          venueName: events.venueName,
          venueAddress: events.venueAddress,
          coverImageUrl: events.coverImageUrl,
          categoryName: eventCategories.name,
          categorySlug: eventCategories.slug,
          organizationName: organizations.name,
          saleStart: events.saleStart,
          saleEnd: events.saleEnd,
          startTime: events.startTime,
          endTime: events.endTime,
          minPrice: minPriceSq.minPrice,
        })
        .from(events)
        .innerJoin(organizations, eq(events.organizationId, organizations.id))
        .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
        .leftJoin(minPriceSq, eq(events.id, minPriceSq.eventId))
        .where(and(baseVisibility, gte(events.startTime, now)))
        .orderBy(asc(events.startTime), asc(events.id))
        .limit(5)
    : Promise.resolve([]);

  const initialOffset = (requestedPage - 1) * pageSize;

  const [countRows, categoryRows, initialItemRows, featuredRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(events)
      .innerJoin(organizations, eq(events.organizationId, organizations.id))
      .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
      .leftJoin(minPriceSq, eq(events.id, minPriceSq.eventId))
      .where(whereClause),
    db
      .select({
        id: eventCategories.id,
        name: eventCategories.name,
        slug: eventCategories.slug,
      })
      .from(eventCategories)
      .orderBy(asc(eventCategories.name)),
    runItemQuery(initialOffset),
    featuredQuery,
  ]);

  const total = countRows[0]?.total ?? 0;
  const totalPages = total === 0 ? 1 : Math.ceil(total / pageSize);
  const page = Math.min(requestedPage, totalPages);

  // Only re-query items if the requested page exceeded totalPages (rare out-of-range pagination)
  const itemRows = page === requestedPage ? initialItemRows : await runItemQuery((page - 1) * pageSize);

  const mapRow = (row: {
    id: string;
    title: string;
    venueName: string;
    venueAddress: string;
    coverImageUrl: string | null;
    categoryName: string;
    categorySlug: string;
    organizationName: string;
    saleStart: Date;
    saleEnd: Date;
    startTime: Date;
    endTime: Date;
    minPrice: string | number | null;
  }): PublicEventCard => ({
    id: row.id,
    title: row.title,
    venueName: row.venueName,
    venueAddress: row.venueAddress,
    coverImageUrl: row.coverImageUrl,
    categoryName: row.categoryName,
    categorySlug: row.categorySlug,
    organizationName: row.organizationName,
    saleStart: row.saleStart,
    saleEnd: row.saleEnd,
    startTime: row.startTime,
    endTime: row.endTime,
    minPrice: row.minPrice === null || row.minPrice === undefined ? null : Number(row.minPrice),
    saleBadge: classifySaleBadge(row.saleStart, row.saleEnd, now),
  });

  return {
    items: itemRows.map(mapRow),
    featured: featuredRows.map(mapRow),
    categories: categoryRows,
    total,
    page,
    pageSize,
    totalPages,
  };
}
