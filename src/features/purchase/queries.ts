import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  eventCategories,
  events,
  organizations,
  seats,
  ticketHoldItems,
  ticketHolds,
  zones,
} from "@/db/schema";
import { releaseExpiredHoldsForScopeStandalone } from "./hold-service";
import { uuidSchema } from "./validators";

export type EventSaleWindowState = "ON_SALE" | "UPCOMING_SALE" | "SALE_ENDED";

export interface SeatInventoryItem {
  id: string;
  zoneId: string;
  rowName: string;
  seatNumber: number;
  label: string;
  status: "AVAILABLE" | "HELD" | "SOLD";
}

export interface SeatRowGroup {
  rowName: string;
  seats: SeatInventoryItem[];
}

export interface ZoneInventoryItem {
  id: string;
  name: string;
  type: "SEATED" | "STANDING";
  price: number;
  capacity: number | null;
  heldQuantity: number;
  soldQuantity: number;
  availableQuantity: number;
  totalSeats: number;
  seatRows: SeatRowGroup[];
}

export interface ActiveHoldItemSummary {
  id: string;
  zoneId: string;
  zoneName: string;
  seatId: string | null;
  seatLabel: string | null;
  quantity: number;
  unitPrice: number;
}

export interface ActiveUserHoldSummary {
  holdId: string;
  eventId: string;
  eventTitle: string;
  expiresAt: Date;
  totalQuantity: number;
  subtotalAmount: number;
  items: ActiveHoldItemSummary[];
}

export interface PublicEventDetailWithInventory {
  id: string;
  title: string;
  description: string;
  venueName: string;
  venueAddress: string;
  coverImageUrl: string | null;
  saleStart: Date;
  saleEnd: Date;
  startTime: Date;
  endTime: Date;
  saleState: EventSaleWindowState;
  minPrice: number | null;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  organization: {
    id: string;
    name: string;
  };
  zones: ZoneInventoryItem[];
  activeUserHold: ActiveUserHoldSummary | null;
}

function compareRowName(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a.localeCompare(b);
}

function classifySaleWindow(saleStart: Date, saleEnd: Date, now: Date): EventSaleWindowState {
  const nowMs = now.getTime();
  if (nowMs < saleStart.getTime()) return "UPCOMING_SALE";
  if (nowMs >= saleEnd.getTime()) return "SALE_ENDED";
  return "ON_SALE";
}

/**
 * Loads a publicly visible event with live zone & seat inventory and the current
 * user's active hold (if any). Releases expired holds for the event (and user) inline
 * prior to reading inventory. Returns null for invalid UUIDs, non-PUBLISHED events,
 * archived events, or unapproved organizations.
 */
export async function getEventDetailWithInventory(
  eventId: string,
  currentUserId?: string | null,
): Promise<PublicEventDetailWithInventory | null> {
  if (!uuidSchema.safeParse(eventId).success) {
    return null;
  }

  const validUserId =
    currentUserId && uuidSchema.safeParse(currentUserId).success ? currentUserId : null;

  // Release expired holds inline (per-hold short transactions) before reading inventory
  await releaseExpiredHoldsForScopeStandalone({
    eventId,
    ...(validUserId ? { userId: validUserId } : {}),
  });

  const [eventRow] = await db
    .select({
      id: events.id,
      title: events.title,
      description: events.description,
      venueName: events.venueName,
      venueAddress: events.venueAddress,
      coverImageUrl: events.coverImageUrl,
      saleStart: events.saleStart,
      saleEnd: events.saleEnd,
      startTime: events.startTime,
      endTime: events.endTime,
      categoryId: eventCategories.id,
      categoryName: eventCategories.name,
      categorySlug: eventCategories.slug,
      organizationId: organizations.id,
      organizationName: organizations.name,
    })
    .from(events)
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .innerJoin(eventCategories, eq(events.categoryId, eventCategories.id))
    .where(
      and(
        eq(events.id, eventId),
        eq(events.status, "PUBLISHED"),
        isNull(events.archivedAt),
        eq(organizations.status, "APPROVED"),
      ),
    )
    .limit(1);

  if (!eventRow) {
    return null;
  }

  const zoneRows = await db
    .select({
      id: zones.id,
      name: zones.name,
      type: zones.type,
      price: zones.price,
      capacity: zones.capacity,
      heldQuantity: zones.heldQuantity,
      soldQuantity: zones.soldQuantity,
    })
    .from(zones)
    .where(eq(zones.eventId, eventId))
    .orderBy(asc(zones.price), asc(zones.name));

  const seatedZoneIds = zoneRows.filter((z) => z.type === "SEATED").map((z) => z.id);

  const seatRows =
    seatedZoneIds.length > 0
      ? await db
          .select({
            id: seats.id,
            zoneId: seats.zoneId,
            rowName: seats.rowName,
            seatNumber: seats.seatNumber,
            label: seats.label,
            status: seats.status,
          })
          .from(seats)
          .where(inArray(seats.zoneId, seatedZoneIds))
          .orderBy(asc(seats.zoneId), asc(seats.rowName), asc(seats.seatNumber))
      : [];

  const seatsByZone = new Map<string, SeatInventoryItem[]>();
  for (const s of seatRows) {
    const list = seatsByZone.get(s.zoneId) ?? [];
    list.push({
      id: s.id,
      zoneId: s.zoneId,
      rowName: s.rowName,
      seatNumber: s.seatNumber,
      label: s.label,
      status: s.status as SeatInventoryItem["status"],
    });
    seatsByZone.set(s.zoneId, list);
  }

  const zoneInventory: ZoneInventoryItem[] = zoneRows.map((z) => {
    if (z.type === "STANDING") {
      const available = Math.max(0, (z.capacity ?? 0) - z.heldQuantity - z.soldQuantity);
      return {
        id: z.id,
        name: z.name,
        type: "STANDING",
        price: z.price,
        capacity: z.capacity,
        heldQuantity: z.heldQuantity,
        soldQuantity: z.soldQuantity,
        availableQuantity: available,
        totalSeats: z.capacity ?? 0,
        seatRows: [],
      };
    }

    const zoneSeats = seatsByZone.get(z.id) ?? [];
    const byRow = new Map<string, SeatInventoryItem[]>();
    let available = 0;

    for (const seat of zoneSeats) {
      if (seat.status === "AVAILABLE") available += 1;
      const rowList = byRow.get(seat.rowName) ?? [];
      rowList.push(seat);
      byRow.set(seat.rowName, rowList);
    }

    const groupedRows: SeatRowGroup[] = [...byRow.entries()]
      .sort(([rowA], [rowB]) => compareRowName(rowA, rowB))
      .map(([rowName, list]) => ({
        rowName,
        seats: list.sort((a, b) => a.seatNumber - b.seatNumber),
      }));

    return {
      id: z.id,
      name: z.name,
      type: "SEATED",
      price: z.price,
      capacity: null,
      heldQuantity: 0,
      soldQuantity: 0,
      availableQuantity: available,
      totalSeats: zoneSeats.length,
      seatRows: groupedRows,
    };
  });

  const now = new Date();
  let activeUserHold: ActiveUserHoldSummary | null = null;

  if (validUserId) {
    const [holdRow] = await db
      .select({
        holdId: ticketHolds.id,
        eventId: ticketHolds.eventId,
        eventTitle: events.title,
        expiresAt: ticketHolds.expiresAt,
      })
      .from(ticketHolds)
      .innerJoin(events, eq(ticketHolds.eventId, events.id))
      .where(
        and(
          eq(ticketHolds.userId, validUserId),
          eq(ticketHolds.status, "ACTIVE"),
          gt(ticketHolds.expiresAt, now),
        ),
      )
      .limit(1);

    if (holdRow) {
      const holdItemRows = await db
        .select({
          id: ticketHoldItems.id,
          zoneId: ticketHoldItems.zoneId,
          zoneName: zones.name,
          seatId: ticketHoldItems.seatId,
          seatLabel: seats.label,
          quantity: ticketHoldItems.quantity,
          unitPrice: ticketHoldItems.unitPrice,
        })
        .from(ticketHoldItems)
        .innerJoin(zones, eq(ticketHoldItems.zoneId, zones.id))
        .leftJoin(seats, eq(ticketHoldItems.seatId, seats.id))
        .where(eq(ticketHoldItems.holdId, holdRow.holdId))
        .orderBy(asc(zones.name), asc(seats.label));

      const totalQuantity = holdItemRows.reduce((sum, item) => sum + item.quantity, 0);
      const subtotalAmount = holdItemRows.reduce(
        (sum, item) => sum + item.unitPrice * item.quantity,
        0,
      );

      activeUserHold = {
        holdId: holdRow.holdId,
        eventId: holdRow.eventId,
        eventTitle: holdRow.eventTitle,
        expiresAt: holdRow.expiresAt,
        totalQuantity,
        subtotalAmount,
        items: holdItemRows,
      };
    }
  }

  const minPrice =
    zoneInventory.length > 0
      ? zoneInventory.reduce((min, z) => (z.price < min ? z.price : min), zoneInventory[0]!.price)
      : null;

  return {
    id: eventRow.id,
    title: eventRow.title,
    description: eventRow.description,
    venueName: eventRow.venueName,
    venueAddress: eventRow.venueAddress,
    coverImageUrl: eventRow.coverImageUrl,
    saleStart: eventRow.saleStart,
    saleEnd: eventRow.saleEnd,
    startTime: eventRow.startTime,
    endTime: eventRow.endTime,
    saleState: classifySaleWindow(eventRow.saleStart, eventRow.saleEnd, now),
    minPrice,
    category: {
      id: eventRow.categoryId,
      name: eventRow.categoryName,
      slug: eventRow.categorySlug,
    },
    organization: {
      id: eventRow.organizationId,
      name: eventRow.organizationName,
    },
    zones: zoneInventory,
    activeUserHold,
  };
}

/**
 * Lightweight active hold summary for global header reminder bar.
 * Only called for signed-in users; runs 1–2 indexed lookups with zero write lock.
 */
export async function getActiveUserHoldSummary(
  userId: string,
): Promise<ActiveUserHoldSummary | null> {
  if (!uuidSchema.safeParse(userId).success) return null;

  const now = new Date();
  const [holdRow] = await db
    .select({
      holdId: ticketHolds.id,
      eventId: ticketHolds.eventId,
      eventTitle: events.title,
      expiresAt: ticketHolds.expiresAt,
    })
    .from(ticketHolds)
    .innerJoin(events, eq(ticketHolds.eventId, events.id))
    .where(
      and(
        eq(ticketHolds.userId, userId),
        eq(ticketHolds.status, "ACTIVE"),
        gt(ticketHolds.expiresAt, now),
      ),
    )
    .limit(1);

  if (!holdRow) return null;

  const holdItemRows = await db
    .select({
      id: ticketHoldItems.id,
      zoneId: ticketHoldItems.zoneId,
      zoneName: zones.name,
      seatId: ticketHoldItems.seatId,
      seatLabel: seats.label,
      quantity: ticketHoldItems.quantity,
      unitPrice: ticketHoldItems.unitPrice,
    })
    .from(ticketHoldItems)
    .innerJoin(zones, eq(ticketHoldItems.zoneId, zones.id))
    .leftJoin(seats, eq(ticketHoldItems.seatId, seats.id))
    .where(eq(ticketHoldItems.holdId, holdRow.holdId));

  const totalQuantity = holdItemRows.reduce((sum, item) => sum + item.quantity, 0);
  const subtotalAmount = holdItemRows.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0,
  );

  return {
    holdId: holdRow.holdId,
    eventId: holdRow.eventId,
    eventTitle: holdRow.eventTitle,
    expiresAt: holdRow.expiresAt,
    totalQuantity,
    subtotalAmount,
    items: holdItemRows,
  };
}
