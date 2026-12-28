import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";

export interface PlannedEventSummary {
  title?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
}

export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => users.id),
    reviewerId: uuid("reviewer_id").references(() => users.id),
    name: text("name").notNull(),
    contactEmail: text("contact_email").notNull(),
    contactPhone: text("contact_phone"),
    description: text("description"),
    plannedEventSummary: jsonb("planned_event_summary").$type<PlannedEventSummary>(),
    status: text("status").notNull().default("PENDING_APPROVAL"),
    rejectionReason: text("rejection_reason"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_organizations_status", sql`${t.status} IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')`),
    uniqueIndex("ux_org_one_pending_per_requester")
      .on(t.requesterId)
      .where(sql`${t.status} = 'PENDING_APPROVAL'`),
  ],
);

export const organizationMembers = pgTable(
  "organization_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    active: boolean("active").notNull().default(true),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_org_member_user").on(t.organizationId, t.userId),
    check("ck_org_member_role", sql`${t.role} IN ('MANAGER', 'CHECK_IN_STAFF')`),
    index("ix_org_members_org_role_active").on(t.organizationId, t.role, t.active),
  ],
);
