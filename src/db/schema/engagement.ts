import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { events, zones } from "./event";
import { organizations } from "./organization";
import { tickets } from "./purchase";

export const eventWaitlist = pgTable(
  "event_waitlist",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id").references(() => zones.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    status: text("status").notNull().default("WAITING"),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_event_waitlist_status", sql`${t.status} IN ('WAITING', 'NOTIFIED', 'CANCELLED')`),
    uniqueIndex("ux_waitlist_event_email_waiting")
      .on(t.eventId, t.email)
      .where(sql`${t.status} = 'WAITING'`),
    index("ix_waitlist_event_status_created").on(t.eventId, t.status, t.createdAt),
  ],
);

export const ticketTransfers = pgTable(
  "ticket_transfers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    fromUserId: uuid("from_user_id")
      .notNull()
      .references(() => users.id),
    toUserId: uuid("to_user_id")
      .notNull()
      .references(() => users.id),
    toEmail: text("to_email").notNull(),
    note: text("note"),
    transferredAt: timestamp("transferred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_ticket_transfers_distinct_users", sql`${t.fromUserId} <> ${t.toUserId}`),
    index("ix_ticket_transfers_ticket").on(t.ticketId, t.transferredAt),
    index("ix_ticket_transfers_to_user").on(t.toUserId, t.transferredAt),
  ],
);

export const organizationFollows = pgTable(
  "organization_follows",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_org_follows_pair").on(t.organizationId, t.userId),
    index("ix_org_follows_org").on(t.organizationId),
  ],
);
