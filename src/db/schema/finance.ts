import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { events } from "./event";
import { orders } from "./purchase";

export const settlements = pgTable(
  "settlements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .unique()
      .references(() => events.id),
    grossRevenue: bigint("gross_revenue", { mode: "number" }).notNull().default(0),
    totalRefund: bigint("total_refund", { mode: "number" }).notNull().default(0),
    totalCommission: bigint("total_commission", { mode: "number" }).notNull().default(0),
    netPayable: bigint("net_payable", { mode: "number" }).notNull().default(0),
    status: text("status").notNull().default("DRAFT"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_settlements_status", sql`${t.status} IN ('DRAFT', 'CONFIRMED', 'PAID')`),
    check(
      "ck_settlements_totals",
      sql`${t.grossRevenue} >= 0 AND ${t.totalRefund} >= 0 AND ${t.totalCommission} >= 0 AND ${t.netPayable} >= 0
        AND ${t.totalRefund} <= ${t.grossRevenue}
        AND ${t.totalCommission} <= ${t.grossRevenue} - ${t.totalRefund}
        AND ${t.netPayable} = ${t.grossRevenue} - ${t.totalRefund} - ${t.totalCommission}`,
    ),
  ],
);

export const settlementOrderSnapshots = pgTable(
  "settlement_order_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    settlementId: uuid("settlement_id")
      .notNull()
      .references(() => settlements.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    grossAmount: bigint("gross_amount", { mode: "number" }).notNull(),
    refundAmount: bigint("refund_amount", { mode: "number" }).notNull(),
    commissionAmount: bigint("commission_amount", { mode: "number" }).notNull(),
    netAmount: bigint("net_amount", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_settlement_snapshot_order").on(t.settlementId, t.orderId),
    check(
      "ck_settlement_snapshot_math",
      sql`${t.grossAmount} >= 0 AND ${t.refundAmount} >= 0 AND ${t.commissionAmount} >= 0 AND ${t.netAmount} >= 0
        AND ${t.netAmount} = ${t.grossAmount} - ${t.refundAmount} - ${t.commissionAmount}`,
    ),
  ],
);

export const settlementPayouts = pgTable(
  "settlement_payouts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    settlementId: uuid("settlement_id")
      .notNull()
      .unique()
      .references(() => settlements.id),
    amount: bigint("amount", { mode: "number" }).notNull(),
    bankName: text("bank_name").notNull(),
    bankAccountNumber: text("bank_account_number").notNull(),
    accountHolderName: text("account_holder_name").notNull(),
    note: text("note"),
    status: text("status").notNull().default("SUCCEEDED"),
    providerReference: text("provider_reference"),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_payouts_amount", sql`${t.amount} > 0`),
    check("ck_payouts_status", sql`${t.status} IN ('SUCCEEDED', 'FAILED')`),
  ],
);
