CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"name" text NOT NULL,
	"image" text,
	"username" text NOT NULL,
	"display_username" text,
	"phone" text,
	"platform_role" text DEFAULT 'CUSTOMER' NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "ck_users_platform_role" CHECK ("users"."platform_role" IN ('CUSTOMER', 'ADMIN')),
	CONSTRAINT "ck_users_status" CHECK ("users"."status" IN ('ACTIVE', 'DISABLED'))
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_org_member_user" UNIQUE("organization_id","user_id"),
	CONSTRAINT "ck_org_member_role" CHECK ("organization_members"."role" IN ('MANAGER', 'CHECK_IN_STAFF'))
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_id" uuid NOT NULL,
	"reviewer_id" uuid,
	"name" text NOT NULL,
	"contact_email" text NOT NULL,
	"contact_phone" text,
	"description" text,
	"planned_event_summary" jsonb,
	"status" text DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"rejection_reason" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_organizations_status" CHECK ("organizations"."status" IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED'))
);
--> statement-breakpoint
CREATE TABLE "commission_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"rate_percent" numeric(7, 4) NOT NULL,
	"fixed_fee" bigint NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"effective_to" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_commission_rules_valid" CHECK ("commission_rules"."rate_percent" >= 0 AND "commission_rules"."rate_percent" <= 100 AND "commission_rules"."fixed_fee" >= 0 AND "commission_rules"."effective_from" < "commission_rules"."effective_to")
);
--> statement-breakpoint
CREATE TABLE "event_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	CONSTRAINT "event_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"commission_rule_id" uuid,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"venue_name" text NOT NULL,
	"venue_address" text NOT NULL,
	"cover_image_url" text,
	"cover_storage_path" text,
	"sale_start" timestamp with time zone NOT NULL,
	"sale_end" timestamp with time zone NOT NULL,
	"start_time" timestamp with time zone NOT NULL,
	"end_time" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"rejection_reason" text,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	"archive_reason" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_events_status" CHECK ("events"."status" IN ('DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'PUBLISHED', 'CANCELLED')),
	CONSTRAINT "ck_events_time_range" CHECK ("events"."sale_start" < "events"."sale_end" AND "events"."sale_end" <= "events"."start_time" AND "events"."start_time" < "events"."end_time")
);
--> statement-breakpoint
CREATE TABLE "seats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"zone_id" uuid NOT NULL,
	"row_name" text NOT NULL,
	"seat_number" integer NOT NULL,
	"label" text NOT NULL,
	"status" text DEFAULT 'AVAILABLE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_seats_zone_row_num" UNIQUE("zone_id","row_name","seat_number"),
	CONSTRAINT "uq_seats_zone_label" UNIQUE("zone_id","label"),
	CONSTRAINT "ck_seats_status" CHECK ("seats"."status" IN ('AVAILABLE', 'HELD', 'SOLD')),
	CONSTRAINT "ck_seats_number" CHECK ("seats"."seat_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"price" bigint NOT NULL,
	"capacity" integer,
	"held_quantity" integer DEFAULT 0 NOT NULL,
	"sold_quantity" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_zones_event_name" UNIQUE("event_id","name"),
	CONSTRAINT "ck_zones_type" CHECK ("zones"."type" IN ('SEATED', 'STANDING')),
	CONSTRAINT "ck_zones_quota" CHECK ("zones"."price" >= 0 AND "zones"."held_quantity" >= 0 AND "zones"."sold_quantity" >= 0 AND (
        ("zones"."type" = 'STANDING' AND "zones"."capacity" IS NOT NULL AND "zones"."capacity" > 0 AND "zones"."held_quantity" + "zones"."sold_quantity" <= "zones"."capacity")
        OR ("zones"."type" = 'SEATED' AND "zones"."capacity" IS NULL AND "zones"."held_quantity" = 0 AND "zones"."sold_quantity" = 0)
      ))
);
--> statement-breakpoint
CREATE TABLE "coupon_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"status" text DEFAULT 'RESERVED' NOT NULL,
	"reserved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	CONSTRAINT "coupon_redemptions_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "ck_redemptions_status" CHECK ("coupon_redemptions"."status" IN ('RESERVED', 'CONSUMED', 'RELEASED')),
	CONSTRAINT "ck_redemptions_expiry" CHECK ("coupon_redemptions"."expires_at" > "coupon_redemptions"."reserved_at")
);
--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"code" text NOT NULL,
	"discount_type" text NOT NULL,
	"percentage_value" numeric(5, 2),
	"fixed_amount" bigint,
	"max_discount_amount" bigint,
	"max_uses" integer NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_to" timestamp with time zone NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_coupons_org_code" UNIQUE("organization_id","code"),
	CONSTRAINT "ck_coupons_type" CHECK ("coupons"."discount_type" IN ('PERCENTAGE', 'FIXED_AMOUNT')),
	CONSTRAINT "ck_coupons_rules" CHECK ("coupons"."max_uses" > 0 AND "coupons"."valid_from" < "coupons"."valid_to"
        AND ("coupons"."max_discount_amount" IS NULL OR "coupons"."max_discount_amount" >= 0)
        AND (
          ("coupons"."discount_type" = 'PERCENTAGE' AND "coupons"."percentage_value" > 0 AND "coupons"."percentage_value" <= 30 AND "coupons"."fixed_amount" IS NULL)
          OR ("coupons"."discount_type" = 'FIXED_AMOUNT' AND "coupons"."fixed_amount" > 0 AND "coupons"."percentage_value" IS NULL)
        ))
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"seat_id" uuid,
	"quantity" integer NOT NULL,
	"unit_price" bigint NOT NULL,
	"zone_name_snapshot" text NOT NULL,
	"seat_label_snapshot" text,
	CONSTRAINT "ck_order_items_qty" CHECK (("order_items"."seat_id" IS NOT NULL AND "order_items"."quantity" = 1) OR ("order_items"."seat_id" IS NULL AND "order_items"."quantity" > 0)),
	CONSTRAINT "ck_order_items_price" CHECK ("order_items"."unit_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"hold_id" uuid NOT NULL,
	"coupon_id" uuid,
	"accepted_payment_id" uuid,
	"order_code" text NOT NULL,
	"subtotal_amount" bigint NOT NULL,
	"discount_amount" bigint DEFAULT 0 NOT NULL,
	"total_amount" bigint NOT NULL,
	"status" text DEFAULT 'PENDING_PAYMENT' NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_hold_id_unique" UNIQUE("hold_id"),
	CONSTRAINT "orders_order_code_unique" UNIQUE("order_code"),
	CONSTRAINT "ck_orders_status" CHECK ("orders"."status" IN ('PENDING_PAYMENT', 'PAID', 'CANCELLED', 'EXPIRED')),
	CONSTRAINT "ck_orders_amounts" CHECK ("orders"."subtotal_amount" >= 0 AND "orders"."discount_amount" >= 0 AND "orders"."total_amount" >= 0
        AND "orders"."total_amount" = "orders"."subtotal_amount" - "orders"."discount_amount"
        AND "orders"."discount_amount" * 10 <= "orders"."subtotal_amount" * 3)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"txn_ref" text NOT NULL,
	"payos_order_code" bigint,
	"provider" text DEFAULT 'PAYOS' NOT NULL,
	"checkout_url" text,
	"amount" bigint NOT NULL,
	"currency" text DEFAULT 'VND' NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"provider_reference" text,
	"captured_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_txn_ref_unique" UNIQUE("txn_ref"),
	CONSTRAINT "payments_payos_order_code_unique" UNIQUE("payos_order_code"),
	CONSTRAINT "ck_payments_provider" CHECK ("payments"."provider" IN ('PAYOS', 'MOCK')),
	CONSTRAINT "ck_payments_currency" CHECK ("payments"."currency" = 'VND'),
	CONSTRAINT "ck_payments_amount" CHECK ("payments"."amount" > 0),
	CONSTRAINT "ck_payments_status" CHECK ("payments"."status" IN ('PENDING', 'CAPTURED', 'FAILED', 'UNKNOWN'))
);
--> statement-breakpoint
CREATE TABLE "ticket_hold_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hold_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"seat_id" uuid,
	"quantity" integer NOT NULL,
	"unit_price" bigint NOT NULL,
	CONSTRAINT "ck_hold_items_qty" CHECK (("ticket_hold_items"."seat_id" IS NOT NULL AND "ticket_hold_items"."quantity" = 1) OR ("ticket_hold_items"."seat_id" IS NULL AND "ticket_hold_items"."quantity" > 0)),
	CONSTRAINT "ck_hold_items_price" CHECK ("ticket_hold_items"."unit_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ticket_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_holds_status" CHECK ("ticket_holds"."status" IN ('ACTIVE', 'RELEASED', 'CONSUMED')),
	CONSTRAINT "ck_holds_expiry" CHECK ("ticket_holds"."expires_at" > "ticket_holds"."created_at")
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_item_id" uuid NOT NULL,
	"seat_id" uuid,
	"ticket_code" text NOT NULL,
	"paid_amount" bigint NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "tickets_ticket_code_unique" UNIQUE("ticket_code"),
	CONSTRAINT "ck_tickets_status" CHECK ("tickets"."status" IN ('ACTIVE', 'USED', 'REFUND_PENDING', 'REFUNDED', 'INVALIDATED')),
	CONSTRAINT "ck_tickets_paid_amount" CHECK ("tickets"."paid_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "check_in_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"ticket_id" uuid,
	"actor_id" uuid NOT NULL,
	"result" text NOT NULL,
	"detail_code" text NOT NULL,
	"failure_reason" text,
	"scanned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_checkin_result" CHECK ("check_in_logs"."result" IN ('SUCCESS', 'ALREADY_USED', 'INVALID_CODE', 'WRONG_EVENT', 'OUTSIDE_WINDOW', 'INACTIVE_TICKET'))
);
--> statement-breakpoint
CREATE TABLE "event_cancellation_requests" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"requested_by" uuid NOT NULL,
	"reviewer_id" uuid,
	"reason" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"rejection_reason" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "ck_event_cancel_req_status" CHECK ("event_cancellation_requests"."status" IN ('PENDING', 'APPROVED', 'REJECTED'))
);
--> statement-breakpoint
CREATE TABLE "refund_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"refund_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"is_open" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_refund_tickets_pair" UNIQUE("refund_id","ticket_id")
);
--> statement-breakpoint
CREATE TABLE "refund_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"refund_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"provider_reference" text,
	"failure_reason" text,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_refund_transfers_attempt" UNIQUE("refund_id","attempt_no"),
	CONSTRAINT "ck_refund_transfers_attempt" CHECK ("refund_transfers"."attempt_no" > 0),
	CONSTRAINT "ck_refund_transfers_status" CHECK ("refund_transfers"."status" IN ('PENDING', 'SUCCEEDED', 'FAILED', 'UNKNOWN'))
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"payment_id" uuid,
	"requester_id" uuid,
	"reviewer_id" uuid,
	"purpose" text NOT NULL,
	"reason_type" text,
	"reason" text,
	"admin_note" text,
	"rejection_reason" text,
	"amount" bigint NOT NULL,
	"status" text DEFAULT 'REQUESTED' NOT NULL,
	"provider_reference" text,
	"decided_at" timestamp with time zone,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_refunds_purpose" CHECK ("refunds"."purpose" IN ('CUSTOMER_REFUND', 'PAYMENT_COMPENSATION')),
	CONSTRAINT "ck_refunds_reason_type" CHECK ("refunds"."reason_type" IS NULL OR "refunds"."reason_type" IN ('CUSTOMER_REQUEST', 'EVENT_CANCELLATION')),
	CONSTRAINT "ck_refunds_status" CHECK ("refunds"."status" IN ('REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'RETRYABLE', 'NEEDS_RECONCILIATION')),
	CONSTRAINT "ck_refunds_amount" CHECK ("refunds"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "settlement_order_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"settlement_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"gross_amount" bigint NOT NULL,
	"refund_amount" bigint NOT NULL,
	"commission_amount" bigint NOT NULL,
	"net_amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_settlement_snapshot_order" UNIQUE("settlement_id","order_id"),
	CONSTRAINT "ck_settlement_snapshot_math" CHECK ("settlement_order_snapshots"."gross_amount" >= 0 AND "settlement_order_snapshots"."refund_amount" >= 0 AND "settlement_order_snapshots"."commission_amount" >= 0 AND "settlement_order_snapshots"."net_amount" >= 0
        AND "settlement_order_snapshots"."net_amount" = "settlement_order_snapshots"."gross_amount" - "settlement_order_snapshots"."refund_amount" - "settlement_order_snapshots"."commission_amount")
);
--> statement-breakpoint
CREATE TABLE "settlement_payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"settlement_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"bank_name" text NOT NULL,
	"bank_account_number" text NOT NULL,
	"account_holder_name" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'SUCCEEDED' NOT NULL,
	"provider_reference" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settlement_payouts_settlement_id_unique" UNIQUE("settlement_id"),
	CONSTRAINT "ck_payouts_amount" CHECK ("settlement_payouts"."amount" > 0),
	CONSTRAINT "ck_payouts_status" CHECK ("settlement_payouts"."status" IN ('SUCCEEDED', 'FAILED'))
);
--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"gross_revenue" bigint DEFAULT 0 NOT NULL,
	"total_refund" bigint DEFAULT 0 NOT NULL,
	"total_commission" bigint DEFAULT 0 NOT NULL,
	"net_payable" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"confirmed_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settlements_event_id_unique" UNIQUE("event_id"),
	CONSTRAINT "ck_settlements_status" CHECK ("settlements"."status" IN ('DRAFT', 'CONFIRMED', 'PAID')),
	CONSTRAINT "ck_settlements_totals" CHECK ("settlements"."gross_revenue" >= 0 AND "settlements"."total_refund" >= 0 AND "settlements"."total_commission" >= 0 AND "settlements"."net_payable" >= 0
        AND "settlements"."total_refund" <= "settlements"."gross_revenue"
        AND "settlements"."total_commission" <= "settlements"."gross_revenue" - "settlements"."total_refund"
        AND "settlements"."net_payable" = "settlements"."gross_revenue" - "settlements"."total_refund" - "settlements"."total_commission")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"scope" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"response_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_keys_scope_actor_id_key_pk" PRIMARY KEY("scope","actor_id","key")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_requester_id_users_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_category_id_event_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."event_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_commission_rule_id_commission_rules_id_fk" FOREIGN KEY ("commission_rule_id") REFERENCES "public"."commission_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_archived_by_users_id_fk" FOREIGN KEY ("archived_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zones" ADD CONSTRAINT "zones_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_seat_id_seats_id_fk" FOREIGN KEY ("seat_id") REFERENCES "public"."seats"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_hold_id_ticket_holds_id_fk" FOREIGN KEY ("hold_id") REFERENCES "public"."ticket_holds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_hold_items" ADD CONSTRAINT "ticket_hold_items_hold_id_ticket_holds_id_fk" FOREIGN KEY ("hold_id") REFERENCES "public"."ticket_holds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_hold_items" ADD CONSTRAINT "ticket_hold_items_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_hold_items" ADD CONSTRAINT "ticket_hold_items_seat_id_seats_id_fk" FOREIGN KEY ("seat_id") REFERENCES "public"."seats"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_holds" ADD CONSTRAINT "ticket_holds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_holds" ADD CONSTRAINT "ticket_holds_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_seat_id_seats_id_fk" FOREIGN KEY ("seat_id") REFERENCES "public"."seats"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_in_logs" ADD CONSTRAINT "check_in_logs_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_in_logs" ADD CONSTRAINT "check_in_logs_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_in_logs" ADD CONSTRAINT "check_in_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_cancellation_requests" ADD CONSTRAINT "event_cancellation_requests_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_cancellation_requests" ADD CONSTRAINT "event_cancellation_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_cancellation_requests" ADD CONSTRAINT "event_cancellation_requests_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_tickets" ADD CONSTRAINT "refund_tickets_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_tickets" ADD CONSTRAINT "refund_tickets_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_transfers" ADD CONSTRAINT "refund_transfers_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requester_id_users_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_order_snapshots" ADD CONSTRAINT "settlement_order_snapshots_settlement_id_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."settlements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_order_snapshots" ADD CONSTRAINT "settlement_order_snapshots_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_payouts" ADD CONSTRAINT "settlement_payouts_settlement_id_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."settlements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_org_members_org_role_active" ON "organization_members" USING btree ("organization_id","role","active");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_org_one_pending_per_requester" ON "organizations" USING btree ("requester_id") WHERE "organizations"."status" = 'PENDING_APPROVAL';--> statement-breakpoint
CREATE INDEX "ix_commission_rules_org_effective" ON "commission_rules" USING btree ("organization_id","effective_from");--> statement-breakpoint
CREATE INDEX "ix_events_public_catalog" ON "events" USING btree ("status","start_time") WHERE "events"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "ix_events_org_status_start" ON "events" USING btree ("organization_id","status","start_time");--> statement-breakpoint
CREATE INDEX "ix_seats_zone_status" ON "seats" USING btree ("zone_id","status");--> statement-breakpoint
CREATE INDEX "ix_redemptions_coupon_status" ON "coupon_redemptions" USING btree ("coupon_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_order_items_seat" ON "order_items" USING btree ("order_id","seat_id") WHERE "order_items"."seat_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ix_order_items_order" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "ix_orders_user_created" ON "orders" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "ix_orders_event_status_paid" ON "orders" USING btree ("event_id","status","paid_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_payments_provider_ref" ON "payments" USING btree ("provider_reference") WHERE "payments"."provider_reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ix_payments_order_status" ON "payments" USING btree ("order_id","status");--> statement-breakpoint
CREATE INDEX "ix_payments_status_created" ON "payments" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_hold_items_seat" ON "ticket_hold_items" USING btree ("hold_id","seat_id") WHERE "ticket_hold_items"."seat_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ix_hold_items_hold" ON "ticket_hold_items" USING btree ("hold_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_holds_one_active_per_user" ON "ticket_holds" USING btree ("user_id") WHERE "ticket_holds"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "ix_holds_status_expires" ON "ticket_holds" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_tickets_one_live_seat" ON "tickets" USING btree ("seat_id") WHERE "tickets"."seat_id" IS NOT NULL AND "tickets"."status" IN ('ACTIVE', 'USED', 'REFUND_PENDING');--> statement-breakpoint
CREATE INDEX "ix_tickets_order_item_status" ON "tickets" USING btree ("order_item_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_checkin_one_success_per_ticket" ON "check_in_logs" USING btree ("ticket_id") WHERE "check_in_logs"."result" = 'SUCCESS' AND "check_in_logs"."ticket_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ix_checkin_event_scanned" ON "check_in_logs" USING btree ("event_id","scanned_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_refund_tickets_one_open" ON "refund_tickets" USING btree ("ticket_id") WHERE "refund_tickets"."is_open" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_refund_transfers_one_active" ON "refund_transfers" USING btree ("refund_id") WHERE "refund_transfers"."status" IN ('PENDING', 'UNKNOWN', 'SUCCEEDED');--> statement-breakpoint
CREATE UNIQUE INDEX "ux_refunds_one_compensation_per_payment" ON "refunds" USING btree ("payment_id") WHERE "refunds"."purpose" = 'PAYMENT_COMPENSATION' AND "refunds"."status" IN ('PROCESSING', 'NEEDS_RECONCILIATION', 'COMPLETED');--> statement-breakpoint
CREATE INDEX "ix_refunds_status_created" ON "refunds" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "ix_refunds_order" ON "refunds" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "ix_audit_entity_created" ON "audit_logs" USING btree ("entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "ix_audit_created" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ix_idempotency_expires" ON "idempotency_keys" USING btree ("expires_at");