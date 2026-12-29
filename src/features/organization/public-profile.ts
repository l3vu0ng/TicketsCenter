import { and, asc, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  eventCategories,
  events,
  organizationFollows,
  organizations,
  zones,
} from "@/db/schema";
import { classifySaleBadge, type PublicEventCard } from "@/features/event/catalog-queries";
import { uuidSchema } from "@/features/purchase/validators";

export interface PublicOrganizerProfile {
  id: string;
  name: string;
  description: string | null;
  contactEmail: string;
  contactPhone: string | null;
  followerCount: number;
  isFollowing: boolean;
  upcomingEvents: PublicEventCard[];
  pastEvents: PublicEventCard[];
}

export async function getPublicOrganizerProfile(
  orgId: string,
  currentUserId?: string | null,
): Promise<PublicOrganizerProfile | null> {
  if (!uuidSchema.safeParse(orgId).success) return null;

  const [org] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      description: organizations.description,
      contactEmail: organizations.contactEmail,
      contactPhone: organizations.contactPhone,
    })
    .from(organizations)
    .where(and(eq(organizations.id, orgId), eq(organizations.status, "APPROVED")))
    .limit(1);

  if (!org) return null;

  const now = new Date();
  const minPriceSq = db
    .select({
      eventId: zones.eventId,
      minPrice: sql<string | null>`MIN(${zones.price})`.as("min_price"),
    })
    .from(zones)
    .groupBy(zones.eventId)
    .as("zone_prices");

  const validUserId =
    currentUserId && uuidSchema.safeParse(currentUserId).success ? currentUserId : null;

  const [followerCountRows, followRow, upcomingRows, pastRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(organizationFollows)
      .where(eq(organizationFollows.organizationId, org.id)),
    validUserId
      ? db
          .select({ id: organizationFollows.id })
          .from(organizationFollows)
          .where(
            and(
              eq(organizationFollows.organizationId, org.id),
              eq(organizationFollows.userId, validUserId),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
    db
      .select({
        id: events.id,
        title: events.title,
        venueName: events.venueName,
        venueAddress: events.venueAddress,
        coverImageUrl: events.coverImageUrl,
        categoryName: eventCategories.name,
        categorySlug: eventCategories.slug,
        saleStart: events.saleStart,
        saleEnd: events.saleEnd,
        startTime: events.startTime,
        endTime: events.endTime,
        minPrice: minPriceSq.minPrice,
      })
      .from(events)
      .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
      .leftJoin(minPriceSq, eq(events.id, minPriceSq.eventId))
      .where(
        and(
          eq(events.organizationId, org.id),
          eq(events.status, "PUBLISHED"),
          isNull(events.archivedAt),
          gte(events.startTime, now),
        ),
      )
      .orderBy(asc(events.startTime))
      .limit(24),
    db
      .select({
        id: events.id,
        title: events.title,
        venueName: events.venueName,
        venueAddress: events.venueAddress,
        coverImageUrl: events.coverImageUrl,
        categoryName: eventCategories.name,
        categorySlug: eventCategories.slug,
        saleStart: events.saleStart,
        saleEnd: events.saleEnd,
        startTime: events.startTime,
        endTime: events.endTime,
        minPrice: minPriceSq.minPrice,
      })
      .from(events)
      .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
      .leftJoin(minPriceSq, eq(events.id, minPriceSq.eventId))
      .where(
        and(
          eq(events.organizationId, org.id),
          eq(events.status, "PUBLISHED"),
          isNull(events.archivedAt),
          lt(events.startTime, now),
        ),
      )
      .orderBy(desc(events.startTime))
      .limit(12),
  ]);

  const mapCard = (row: (typeof upcomingRows)[number]): PublicEventCard => ({
    id: row.id,
    title: row.title,
    venueName: row.venueName,
    venueAddress: row.venueAddress,
    coverImageUrl: row.coverImageUrl,
    categoryName: row.categoryName,
    categorySlug: row.categorySlug,
    organizationName: org.name,
    saleStart: row.saleStart,
    saleEnd: row.saleEnd,
    startTime: row.startTime,
    endTime: row.endTime,
    minPrice: row.minPrice === null || row.minPrice === undefined ? null : Number(row.minPrice),
    saleBadge: classifySaleBadge(row.saleStart, row.saleEnd, now),
  });

  return {
    id: org.id,
    name: org.name,
    description: org.description,
    contactEmail: org.contactEmail,
    contactPhone: org.contactPhone,
    followerCount: followerCountRows[0]?.total ?? 0,
    isFollowing: followRow.length > 0,
    upcomingEvents: upcomingRows.map(mapCard),
    pastEvents: pastRows.map(mapCard),
  };
}
