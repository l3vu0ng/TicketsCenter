import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { events, seats, zones } from "./event";
import { organizations } from "./organization";

export const ticketHolds = pgTable(
  "ticket_holds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id),
    status: text("status").notNull().default("ACTIVE"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_holds_status", sql`${t.status} IN ('ACTIVE', 'RELEASED', 'CONSUMED')`),
    check("ck_holds_expiry", sql`${t.expiresAt} > ${t.createdAt}`),
    uniqueIndex("ux_holds_one_active_per_user")
      .on(t.userId)
      .where(sql`${t.status} = 'ACTIVE'`),
    index("ix_holds_status_expires").on(t.status, t.expiresAt),
  ],
);

export const ticketHoldItems = pgTable(
  "ticket_hold_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    holdId: uuid("hold_id")
      .notNull()
      .references(() => ticketHolds.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => zones.id),
    seatId: uuid("seat_id").references(() => seats.id),
    quantity: integer("quantity").notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
  },
  (t) => [
    check(
      "ck_hold_items_qty",
      sql`(${t.seatId} IS NOT NULL AND ${t.quantity} = 1) OR (${t.seatId} IS NULL AND ${t.quantity} > 0)`,
    ),
    check("ck_hold_items_price", sql`${t.unitPrice} >= 0`),
    uniqueIndex("ux_hold_items_seat")
      .on(t.holdId, t.seatId)
      .where(sql`${t.seatId} IS NOT NULL`),
    index("ix_hold_items_hold").on(t.holdId),
  ],
);

export const coupons = pgTable(
  "coupons",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: text("code").notNull(),
    discountType: text("discount_type").notNull(),
    percentageValue: numeric("percentage_value", { precision: 5, scale: 2 }),
    fixedAmount: bigint("fixed_amount", { mode: "number" }),
    maxDiscountAmount: bigint("max_discount_amount", { mode: "number" }),
    maxUses: integer("max_uses").notNull(),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
    validTo: timestamp("valid_to", { withTimezone: true }).notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_coupons_org_code").on(t.organizationId, t.code),
    check("ck_coupons_type", sql`${t.discountType} IN ('PERCENTAGE', 'FIXED_AMOUNT')`),
    check(
      "ck_coupons_rules",
      sql`${t.maxUses} > 0 AND ${t.validFrom} < ${t.validTo}
        AND (${t.maxDiscountAmount} IS NULL OR ${t.maxDiscountAmount} >= 0)
        AND (
          (${t.discountType} = 'PERCENTAGE' AND ${t.percentageValue} > 0 AND ${t.percentageValue} <= 30 AND ${t.fixedAmount} IS NULL)
          OR (${t.discountType} = 'FIXED_AMOUNT' AND ${t.fixedAmount} > 0 AND ${t.percentageValue} IS NULL)
        )`,
    ),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id),
    holdId: uuid("hold_id")
      .notNull()
      .unique()
      .references(() => ticketHolds.id),
    couponId: uuid("coupon_id").references(() => coupons.id),
    acceptedPaymentId: uuid("accepted_payment_id"),
    orderCode: text("order_code").notNull().unique(),
    subtotalAmount: bigint("subtotal_amount", { mode: "number" }).notNull(),
    discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
    totalAmount: bigint("total_amount", { mode: "number" }).notNull(),
    status: text("status").notNull().default("PENDING_PAYMENT"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_orders_status", sql`${t.status} IN ('PENDING_PAYMENT', 'PAID', 'CANCELLED', 'EXPIRED')`),
    check(
      "ck_orders_amounts",
      sql`${t.subtotalAmount} >= 0 AND ${t.discountAmount} >= 0 AND ${t.totalAmount} >= 0
        AND ${t.totalAmount} = ${t.subtotalAmount} - ${t.discountAmount}
        AND ${t.discountAmount} * 10 <= ${t.subtotalAmount} * 3`,
    ),
    index("ix_orders_user_created").on(t.userId, t.createdAt),
    index("ix_orders_event_status_paid").on(t.eventId, t.status, t.paidAt),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => zones.id),
    seatId: uuid("seat_id").references(() => seats.id),
    quantity: integer("quantity").notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
    zoneNameSnapshot: text("zone_name_snapshot").notNull(),
    seatLabelSnapshot: text("seat_label_snapshot"),
  },
  (t) => [
    check(
      "ck_order_items_qty",
      sql`(${t.seatId} IS NOT NULL AND ${t.quantity} = 1) OR (${t.seatId} IS NULL AND ${t.quantity} > 0)`,
    ),
    check("ck_order_items_price", sql`${t.unitPrice} >= 0`),
    uniqueIndex("ux_order_items_seat")
      .on(t.orderId, t.seatId)
      .where(sql`${t.seatId} IS NOT NULL`),
    index("ix_order_items_order").on(t.orderId),
  ],
);

export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    couponId: uuid("coupon_id")
      .notNull()
      .references(() => coupons.id),
    orderId: uuid("order_id")
      .notNull()
      .unique()
      .references(() => orders.id),
    status: text("status").notNull().default("RESERVED"),
    reservedAt: timestamp("reserved_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
  },
  (t) => [
    check("ck_redemptions_status", sql`${t.status} IN ('RESERVED', 'CONSUMED', 'RELEASED')`),
    check("ck_redemptions_expiry", sql`${t.expiresAt} > ${t.reservedAt}`),
    index("ix_redemptions_coupon_status").on(t.couponId, t.status),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    txnRef: text("txn_ref").notNull().unique(),
    payosOrderCode: bigint("payos_order_code", { mode: "number" }).unique(),
    provider: text("provider").notNull().default("PAYOS"),
    checkoutUrl: text("checkout_url"),
    amount: bigint("amount", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("VND"),
    status: text("status").notNull().default("PENDING"),
    providerReference: text("provider_reference"),
    capturedAt: timestamp("captured_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ck_payments_provider", sql`${t.provider} IN ('PAYOS', 'MOCK')`),
    check("ck_payments_currency", sql`${t.currency} = 'VND'`),
    check("ck_payments_amount", sql`${t.amount} > 0`),
    check("ck_payments_status", sql`${t.status} IN ('PENDING', 'CAPTURED', 'FAILED', 'UNKNOWN')`),
    uniqueIndex("ux_payments_provider_ref")
      .on(t.providerReference)
      .where(sql`${t.providerReference} IS NOT NULL`),
    index("ix_payments_order_status").on(t.orderId, t.status),
    index("ix_payments_status_created").on(t.status, t.createdAt),
  ],
);

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderItemId: uuid("order_item_id")
      .notNull()
      .references(() => orderItems.id),
    seatId: uuid("seat_id").references(() => seats.id),
    ownerUserId: uuid("owner_user_id").references(() => users.id),
    ticketCode: text("ticket_code").notNull().unique(),
    qrVersion: integer("qr_version").notNull().default(1),
    paidAmount: bigint("paid_amount", { mode: "number" }).notNull(),
    status: text("status").notNull().default("ACTIVE"),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "ck_tickets_status",
      sql`${t.status} IN ('ACTIVE', 'USED', 'REFUND_PENDING', 'REFUNDED', 'INVALIDATED')`,
    ),
    check("ck_tickets_paid_amount", sql`${t.paidAmount} >= 0`),
    check("ck_tickets_qr_version", sql`${t.qrVersion} >= 1`),
    uniqueIndex("ux_tickets_one_live_seat")
      .on(t.seatId)
      .where(sql`${t.seatId} IS NOT NULL AND ${t.status} IN ('ACTIVE', 'USED', 'REFUND_PENDING')`),
    index("ix_tickets_order_item_status").on(t.orderItemId, t.status),
    index("ix_tickets_owner").on(t.ownerUserId),
  ],
);
