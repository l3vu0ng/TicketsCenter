import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { events } from "./event";
import { orders, payments, tickets } from "./purchase";

export const checkInLogs = pgTable(
  "check_in_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id),
    ticketId: uuid("ticket_id").references(() => tickets.id),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id),
    result: text("result").notNull(),
    detailCode: text("detail_code").notNull(),
    failureReason: text("failure_reason"),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_checkin_result",
      sql`${t.result} IN ('SUCCESS', 'ALREADY_USED', 'INVALID_CODE', 'WRONG_EVENT', 'OUTSIDE_WINDOW', 'INACTIVE_TICKET')`,
    ),
    uniqueIndex("ux_checkin_one_success_per_ticket")
      .on(t.ticketId)
      .where(sql`${t.result} = 'SUCCESS' AND ${t.ticketId} IS NOT NULL`),
    index("ix_checkin_event_scanned").on(t.eventId, t.scannedAt),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    paymentId: uuid("payment_id").references(() => payments.id),
    requesterId: uuid("requester_id").references(() => users.id),
    reviewerId: uuid("reviewer_id").references(() => users.id),
    purpose: text("purpose").notNull(),
    reasonType: text("reason_type"),
    reason: text("reason"),
    adminNote: text("admin_note"),
    rejectionReason: text("rejection_reason"),
    amount: bigint("amount", { mode: "number" }).notNull(),
    status: text("status").notNull().default("REQUESTED"),
    providerReference: text("provider_reference"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_refunds_purpose", sql`${t.purpose} IN ('CUSTOMER_REFUND', 'PAYMENT_COMPENSATION')`),
    check(
      "ck_refunds_reason_type",
      sql`${t.reasonType} IS NULL OR ${t.reasonType} IN ('CUSTOMER_REQUEST', 'EVENT_CANCELLATION')`,
    ),
    check(
      "ck_refunds_status",
      sql`${t.status} IN ('REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'RETRYABLE', 'NEEDS_RECONCILIATION')`,
    ),
    check("ck_refunds_amount", sql`${t.amount} >= 0`),
    uniqueIndex("ux_refunds_one_compensation_per_payment")
      .on(t.paymentId)
      .where(
        sql`${t.purpose} = 'PAYMENT_COMPENSATION' AND ${t.status} IN ('PROCESSING', 'NEEDS_RECONCILIATION', 'COMPLETED')`,
      ),
    index("ix_refunds_status_created").on(t.status, t.createdAt),
    index("ix_refunds_order").on(t.orderId),
  ],
);

export const refundTickets = pgTable(
  "refund_tickets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    refundId: uuid("refund_id")
      .notNull()
      .references(() => refunds.id, { onDelete: "cascade" }),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id),
    isOpen: boolean("is_open").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_refund_tickets_pair").on(t.refundId, t.ticketId),
    uniqueIndex("ux_refund_tickets_one_open")
      .on(t.ticketId)
      .where(sql`${t.isOpen} = true`),
  ],
);

export const refundTransfers = pgTable(
  "refund_transfers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    refundId: uuid("refund_id")
      .notNull()
      .references(() => refunds.id, { onDelete: "cascade" }),
    attemptNo: integer("attempt_no").notNull(),
    status: text("status").notNull().default("PENDING"),
    providerReference: text("provider_reference"),
    failureReason: text("failure_reason"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_refund_transfers_attempt").on(t.refundId, t.attemptNo),
    check("ck_refund_transfers_attempt", sql`${t.attemptNo} > 0`),
    check("ck_refund_transfers_status", sql`${t.status} IN ('PENDING', 'SUCCEEDED', 'FAILED', 'UNKNOWN')`),
    uniqueIndex("ux_refund_transfers_one_active")
      .on(t.refundId)
      .where(sql`${t.status} IN ('PENDING', 'UNKNOWN', 'SUCCEEDED')`),
  ],
);

export const eventCancellationRequests = pgTable(
  "event_cancellation_requests",
  {
    eventId: uuid("event_id")
      .primaryKey()
      .references(() => events.id),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id),
    reviewerId: uuid("reviewer_id").references(() => users.id),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("PENDING"),
    rejectionReason: text("rejection_reason"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    check("ck_event_cancel_req_status", sql`${t.status} IN ('PENDING', 'APPROVED', 'REJECTED')`),
  ],
);
