import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { organizations } from "./organization";

export const eventCategories = pgTable("event_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
});

export const commissionRules = pgTable(
  "commission_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    ratePercent: numeric("rate_percent", { precision: 7, scale: 4 }).notNull(),
    fixedFee: bigint("fixed_fee", { mode: "number" }).notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_commission_rules_valid",
      sql`${t.ratePercent} >= 0 AND ${t.ratePercent} <= 100 AND ${t.fixedFee} >= 0 AND ${t.effectiveFrom} < ${t.effectiveTo}`,
    ),
    index("ix_commission_rules_org_effective").on(t.organizationId, t.effectiveFrom),
  ],
);

export const events = pgTable(
  "events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => eventCategories.id),
    commissionRuleId: uuid("commission_rule_id").references(() => commissionRules.id),
    title: text("title").notNull(),
    description: text("description").notNull(),
    venueName: text("venue_name").notNull(),
    venueAddress: text("venue_address").notNull(),
    coverImageUrl: text("cover_image_url"),
    coverStoragePath: text("cover_storage_path"),
    saleStart: timestamp("sale_start", { withTimezone: true }).notNull(),
    saleEnd: timestamp("sale_end", { withTimezone: true }).notNull(),
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    endTime: timestamp("end_time", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("DRAFT"),
    rejectionReason: text("rejection_reason"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: uuid("archived_by").references(() => users.id),
    archiveReason: text("archive_reason"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_events_status",
      sql`${t.status} IN ('DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'PUBLISHED', 'CANCELLED')`,
    ),
    check(
      "ck_events_time_range",
      sql`${t.saleStart} < ${t.saleEnd} AND ${t.saleEnd} <= ${t.startTime} AND ${t.startTime} < ${t.endTime}`,
    ),
    index("ix_events_public_catalog")
      .on(t.status, t.startTime)
      .where(sql`${t.archivedAt} IS NULL`),
    index("ix_events_org_status_start").on(t.organizationId, t.status, t.startTime),
  ],
);

export const zones = pgTable(
  "zones",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").notNull(),
    price: bigint("price", { mode: "number" }).notNull(),
    capacity: integer("capacity"),
    heldQuantity: integer("held_quantity").notNull().default(0),
    soldQuantity: integer("sold_quantity").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_zones_event_name").on(t.eventId, t.name),
    check("ck_zones_type", sql`${t.type} IN ('SEATED', 'STANDING')`),
    check(
      "ck_zones_quota",
      sql`${t.price} >= 0 AND ${t.heldQuantity} >= 0 AND ${t.soldQuantity} >= 0 AND (
        (${t.type} = 'STANDING' AND ${t.capacity} IS NOT NULL AND ${t.capacity} > 0 AND ${t.heldQuantity} + ${t.soldQuantity} <= ${t.capacity})
        OR (${t.type} = 'SEATED' AND ${t.capacity} IS NULL AND ${t.heldQuantity} = 0 AND ${t.soldQuantity} = 0)
      )`,
    ),
  ],
);

export const seats = pgTable(
  "seats",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => zones.id, { onDelete: "cascade" }),
    rowName: text("row_name").notNull(),
    seatNumber: integer("seat_number").notNull(),
    label: text("label").notNull(),
    status: text("status").notNull().default("AVAILABLE"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_seats_zone_row_num").on(t.zoneId, t.rowName, t.seatNumber),
    unique("uq_seats_zone_label").on(t.zoneId, t.label),
    check("ck_seats_status", sql`${t.status} IN ('AVAILABLE', 'HELD', 'SOLD')`),
    check("ck_seats_number", sql`${t.seatNumber} > 0`),
    index("ix_seats_zone_status").on(t.zoneId, t.status),
  ],
);
