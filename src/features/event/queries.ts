import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  commissionRules,
  eventCategories,
  events,
  organizations,
  seats,
  zones,
} from "@/db/schema";
import { type EventStatus, uuidSchema, type ZoneType } from "./validators";

export const SEAT_PREVIEW_LIMIT = 120;

export interface EventCategoryOption {
  id: string;
  name: string;
  slug: string;
}

export async function listEventCategories(): Promise<EventCategoryOption[]> {
  return db
    .select({
      id: eventCategories.id,
      name: eventCategories.name,
      slug: eventCategories.slug,
    })
    .from(eventCategories)
    .orderBy(asc(eventCategories.name));
}

export interface OrganizerEventListItem {
  id: string;
  organizationId: string;
  title: string;
  categoryName: string;
  venueName: string;
  coverImageUrl: string | null;
  status: EventStatus;
  rejectionReason: string | null;
  archivedAt: Date | null;
  archiveReason: string | null;
  saleStart: Date;
  saleEnd: Date;
  startTime: Date;
  endTime: Date;
  zoneCount: number;
  totalCapacity: number;
  soldCount: number;
  updatedAt: Date;
}

export interface OrganizerEventListResult {
  items: OrganizerEventListItem[];
  counts: {
    all: number;
    draft: number;
    pending: number;
    rejected: number;
    published: number;
    cancelled: number;
  };
}

export async function listOrganizerEvents(
  orgId: string,
  statusFilter: "ALL" | EventStatus = "ALL",
): Promise<OrganizerEventListResult> {
  const eventRows = await db
    .select({
      id: events.id,
      organizationId: events.organizationId,
      title: events.title,
      categoryName: eventCategories.name,
      venueName: events.venueName,
      coverImageUrl: events.coverImageUrl,
      status: events.status,
      rejectionReason: events.rejectionReason,
      archivedAt: events.archivedAt,
      archiveReason: events.archiveReason,
      saleStart: events.saleStart,
      saleEnd: events.saleEnd,
      startTime: events.startTime,
      endTime: events.endTime,
      updatedAt: events.updatedAt,
    })
    .from(events)
    .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
    .where(eq(events.organizationId, orgId))
    .orderBy(desc(events.updatedAt));

  const eventIds = eventRows.map((e) => e.id);
  const zoneStats = new Map<string, { zoneCount: number; totalCapacity: number; soldCount: number }>();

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
    const seatCountsByZone = new Map<string, { total: number; sold: number }>();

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

      for (const row of seatAgg) {
        seatCountsByZone.set(row.zoneId, { total: row.total, sold: row.sold });
      }
    }

    for (const z of zoneRows) {
      const entry = zoneStats.get(z.eventId) ?? { zoneCount: 0, totalCapacity: 0, soldCount: 0 };
      entry.zoneCount += 1;
      if (z.type === "STANDING") {
        entry.totalCapacity += z.capacity ?? 0;
        entry.soldCount += z.soldQuantity;
      } else {
        const sc = seatCountsByZone.get(z.id);
        entry.totalCapacity += sc?.total ?? 0;
        entry.soldCount += sc?.sold ?? 0;
      }
      zoneStats.set(z.eventId, entry);
    }
  }

  let draft = 0;
  let pending = 0;
  let rejected = 0;
  let published = 0;
  let cancelled = 0;

  const mapped: OrganizerEventListItem[] = eventRows.map((row) => {
    const status = row.status as EventStatus;
    if (status === "DRAFT") draft += 1;
    else if (status === "PENDING_APPROVAL") pending += 1;
    else if (status === "REJECTED") rejected += 1;
    else if (status === "PUBLISHED") published += 1;
    else if (status === "CANCELLED") cancelled += 1;

    const stats = zoneStats.get(row.id) ?? { zoneCount: 0, totalCapacity: 0, soldCount: 0 };
    return {
      ...row,
      status,
      zoneCount: stats.zoneCount,
      totalCapacity: stats.totalCapacity,
      soldCount: stats.soldCount,
    };
  });

  const items =
    statusFilter === "ALL" ? mapped : mapped.filter((item) => item.status === statusFilter);

  return {
    items,
    counts: {
      all: mapped.length,
      draft,
      pending,
      rejected,
      published,
      cancelled,
    },
  };
}

export interface EventSeatItem {
  id: string;
  rowName: string;
  seatNumber: number;
  label: string;
  status: string;
}

export interface EventZoneDetail {
  id: string;
  eventId: string;
  name: string;
  type: ZoneType;
  price: number;
  capacity: number | null;
  heldQuantity: number;
  soldQuantity: number;
  seatCount: number;
  seats: EventSeatItem[];
}

export interface OrganizerEventDetail {
  id: string;
  organizationId: string;
  categoryId: string;
  commissionRuleId: string | null;
  title: string;
  description: string;
  venueName: string;
  venueAddress: string;
  coverImageUrl: string | null;
  coverStoragePath: string | null;
  saleStart: Date;
  saleEnd: Date;
  startTime: Date;
  endTime: Date;
  status: EventStatus;
  rejectionReason: string | null;
  archivedAt: Date | null;
  archiveReason: string | null;
  version: number;
  zones: EventZoneDetail[];
}

export async function getOrganizerEventDetail(
  orgId: string,
  eventId: string,
): Promise<OrganizerEventDetail | null> {
  if (!uuidSchema.safeParse(orgId).success || !uuidSchema.safeParse(eventId).success) {
    return null;
  }

  const [ev] = await db
    .select()
    .from(events)
    .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
    .limit(1);

  if (!ev) return null;

  const zoneRows = await db
    .select()
    .from(zones)
    .where(eq(zones.eventId, ev.id))
    .orderBy(asc(zones.createdAt), asc(zones.name));

  const seatedZoneIds = zoneRows.filter((z) => z.type === "SEATED").map((z) => z.id);
  const seatCountByZone = new Map<string, number>();
  const seatsByZone = new Map<string, EventSeatItem[]>();

  if (seatedZoneIds.length > 0) {
    const countRows = await db
      .select({
        zoneId: seats.zoneId,
        total: sql<number>`count(*)::int`,
      })
      .from(seats)
      .where(inArray(seats.zoneId, seatedZoneIds))
      .groupBy(seats.zoneId);

    for (const c of countRows) {
      seatCountByZone.set(c.zoneId, c.total);
    }

    const previewResult = await db.execute(sql`
      SELECT id, zone_id, row_name, seat_number, label, status
      FROM (
        SELECT
          id,
          zone_id,
          row_name,
          seat_number,
          label,
          status,
          ROW_NUMBER() OVER (
            PARTITION BY zone_id
            ORDER BY length(row_name) ASC, row_name ASC, seat_number ASC
          ) AS rn
        FROM seats
        WHERE zone_id IN (${sql.join(
          seatedZoneIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})
      ) ranked
      WHERE rn <= ${SEAT_PREVIEW_LIMIT}
      ORDER BY zone_id, rn ASC
    `);

    const previewRows = Array.from(previewResult) as Array<{
      id: string;
      zone_id: string;
      row_name: string;
      seat_number: number;
      label: string;
      status: string;
    }>;

    for (const s of previewRows) {
      const list = seatsByZone.get(s.zone_id) ?? [];
      list.push({
        id: s.id,
        rowName: s.row_name,
        seatNumber: Number(s.seat_number),
        label: s.label,
        status: s.status,
      });
      seatsByZone.set(s.zone_id, list);
    }
  }

  return {
    id: ev.id,
    organizationId: ev.organizationId,
    categoryId: ev.categoryId,
    commissionRuleId: ev.commissionRuleId,
    title: ev.title,
    description: ev.description,
    venueName: ev.venueName,
    venueAddress: ev.venueAddress,
    coverImageUrl: ev.coverImageUrl,
    coverStoragePath: ev.coverStoragePath,
    saleStart: ev.saleStart,
    saleEnd: ev.saleEnd,
    startTime: ev.startTime,
    endTime: ev.endTime,
    status: ev.status as EventStatus,
    rejectionReason: ev.rejectionReason,
    archivedAt: ev.archivedAt,
    archiveReason: ev.archiveReason,
    version: ev.version,
    zones: zoneRows.map((z) => {
      const zSeats = seatsByZone.get(z.id) ?? [];
      return {
        id: z.id,
        eventId: z.eventId,
        name: z.name,
        type: z.type as ZoneType,
        price: z.price,
        capacity: z.capacity,
        heldQuantity: z.heldQuantity,
        soldQuantity: z.soldQuantity,
        seatCount: seatCountByZone.get(z.id) ?? 0,
        seats: zSeats,
      };
    }),
  };
}

export interface AdminCommissionRuleOption {
  id: string;
  organizationId: string;
  ratePercent: string;
  fixedFee: number;
  effectiveFrom: Date;
  effectiveTo: Date;
}

export interface AdminEventListItem {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationStatus: string;
  categoryName: string;
  title: string;
  description: string;
  venueName: string;
  venueAddress: string;
  coverImageUrl: string | null;
  status: EventStatus;
  rejectionReason: string | null;
  archivedAt: Date | null;
  archiveReason: string | null;
  commissionRuleId: string | null;
  saleStart: Date;
  saleEnd: Date;
  startTime: Date;
  endTime: Date;
  zoneCount: number;
  seatedZoneCount: number;
  emptySeatedZoneCount: number;
  totalSeatsOrCapacity: number;
  zonesSummary: Array<{
    id: string;
    name: string;
    type: ZoneType;
    price: number;
    capacityOrSeats: number;
  }>;
  commissionRules: AdminCommissionRuleOption[];
  updatedAt: Date;
}

export interface AdminEventListResult {
  items: AdminEventListItem[];
  counts: {
    all: number;
    pending: number;
    published: number;
    rejected: number;
    draft: number;
    cancelled: number;
  };
}

export async function listEventsForAdmin(
  statusFilter: "ALL" | EventStatus = "ALL",
): Promise<AdminEventListResult> {
  const rows = await db
    .select({
      id: events.id,
      organizationId: events.organizationId,
      organizationName: organizations.name,
      organizationStatus: organizations.status,
      categoryName: eventCategories.name,
      title: events.title,
      description: events.description,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      coverImageUrl: events.coverImageUrl,
      status: events.status,
      rejectionReason: events.rejectionReason,
      archivedAt: events.archivedAt,
      archiveReason: events.archiveReason,
      commissionRuleId: events.commissionRuleId,
      saleStart: events.saleStart,
      saleEnd: events.saleEnd,
      startTime: events.startTime,
      endTime: events.endTime,
      updatedAt: events.updatedAt,
    })
    .from(events)
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
    .orderBy(desc(events.updatedAt));

  const eventIds = rows.map((r) => r.id);
  const orgIds = Array.from(new Set(rows.map((r) => r.organizationId)));

  const zonesByEvent = new Map<
    string,
    Array<{
      id: string;
      name: string;
      type: ZoneType;
      price: number;
      capacity: number | null;
      seatCount: number;
    }>
  >();

  if (eventIds.length > 0) {
    const zoneRows = await db
      .select({
        id: zones.id,
        eventId: zones.eventId,
        name: zones.name,
        type: zones.type,
        price: zones.price,
        capacity: zones.capacity,
      })
      .from(zones)
      .where(inArray(zones.eventId, eventIds))
      .orderBy(asc(zones.createdAt));

    const seatedZoneIds = zoneRows.filter((z) => z.type === "SEATED").map((z) => z.id);
    const seatCounts = new Map<string, number>();

    if (seatedZoneIds.length > 0) {
      const agg = await db
        .select({
          zoneId: seats.zoneId,
          total: sql<number>`count(*)::int`,
        })
        .from(seats)
        .where(inArray(seats.zoneId, seatedZoneIds))
        .groupBy(seats.zoneId);

      for (const a of agg) {
        seatCounts.set(a.zoneId, a.total);
      }
    }

    for (const z of zoneRows) {
      const list = zonesByEvent.get(z.eventId) ?? [];
      list.push({
        id: z.id,
        name: z.name,
        type: z.type as ZoneType,
        price: z.price,
        capacity: z.capacity,
        seatCount: seatCounts.get(z.id) ?? 0,
      });
      zonesByEvent.set(z.eventId, list);
    }
  }

  const rulesByOrg = new Map<string, AdminCommissionRuleOption[]>();
  if (orgIds.length > 0) {
    const ruleRows = await db
      .select({
        id: commissionRules.id,
        organizationId: commissionRules.organizationId,
        ratePercent: commissionRules.ratePercent,
        fixedFee: commissionRules.fixedFee,
        effectiveFrom: commissionRules.effectiveFrom,
        effectiveTo: commissionRules.effectiveTo,
      })
      .from(commissionRules)
      .where(inArray(commissionRules.organizationId, orgIds))
      .orderBy(desc(commissionRules.effectiveFrom));

    for (const r of ruleRows) {
      const list = rulesByOrg.get(r.organizationId) ?? [];
      list.push(r);
      rulesByOrg.set(r.organizationId, list);
    }
  }

  let pending = 0;
  let published = 0;
  let rejected = 0;
  let draft = 0;
  let cancelled = 0;

  const mapped: AdminEventListItem[] = rows.map((row) => {
    const status = row.status as EventStatus;
    if (status === "PENDING_APPROVAL") pending += 1;
    else if (status === "PUBLISHED") published += 1;
    else if (status === "REJECTED") rejected += 1;
    else if (status === "DRAFT") draft += 1;
    else if (status === "CANCELLED") cancelled += 1;

    const evZones = zonesByEvent.get(row.id) ?? [];
    let seatedZoneCount = 0;
    let emptySeatedZoneCount = 0;
    let totalSeatsOrCapacity = 0;

    const zonesSummary = evZones.map((z) => {
      const cap = z.type === "SEATED" ? z.seatCount : (z.capacity ?? 0);
      totalSeatsOrCapacity += cap;
      if (z.type === "SEATED") {
        seatedZoneCount += 1;
        if (z.seatCount === 0) emptySeatedZoneCount += 1;
      }
      return {
        id: z.id,
        name: z.name,
        type: z.type,
        price: z.price,
        capacityOrSeats: cap,
      };
    });

    return {
      ...row,
      status,
      zoneCount: evZones.length,
      seatedZoneCount,
      emptySeatedZoneCount,
      totalSeatsOrCapacity,
      zonesSummary,
      commissionRules: rulesByOrg.get(row.organizationId) ?? [],
    };
  });

  const items =
    statusFilter === "ALL" ? mapped : mapped.filter((item) => item.status === statusFilter);

  return {
    items,
    counts: {
      all: mapped.length,
      pending,
      published,
      rejected,
      draft,
      cancelled,
    },
  };
}
