# TicketsCenter — Phase 2 (Operations & Reports) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete Phase 2 Operations & Reports suite (`UI-14`, `UI-08`, `UI-21`, Event Cancellation `UI-20` sub-flow, `UI-17`, `UI-23A`, and `GET /api/reports/export`) with full transactional invariants, simulated refund transfers, cascade cancellation, and formula-safe CSV exports.

**Architecture:** Next.js 15 App Router (TypeScript strict) with thin Server Components reading via `src/features/<domain>/queries.ts` and mutations via 4-step Server Actions (`auth/RBAC → Zod → transactional service → revalidatePath`). Concurrency & financial safety rely on PostgreSQL 16 canonical lock ordering (`events → ticket_holds → zones ASC → seats ASC → orders → tickets → coupons/refunds`) and existing partial unique indexes (`ux_refund_tickets_one_open`, `ux_refund_transfers_one_active`, `ux_refunds_one_compensation_per_payment`). Only one new technical Route Handler: `GET /api/reports/export`.

**Tech Stack:** Next.js 15.5+, React 19, TypeScript 5.8 (strict), Drizzle ORM 0.44 + `postgres`, Zod 3.25, `src/lib/csv.ts` (`buildSafeCsv`), `src/lib/money.ts` (`formatCurrencyVnd`, `formatVnd`, `calculateCouponDiscount`, `calculateOrderCommission`), `src/lib/time.ts` (`Asia/Ho_Chi_Minh`), Bootstrap 5.3 + Font Awesome 6.4 + 3 CSS files, Vitest 3.2 (unit + real PostgreSQL 16 CI integration tests).

**Spec:** [`SPEC.md`](../../../SPEC.md) (§3.5, §3.9, §3.11, §4.2, §4.3, §7 — Phương án 2).

## Global Constraints

- Follow [`AGENTS.md`](../../../AGENTS.md): never modify legacy `E:\Projects\TicketCenter`; never commit `.env` or live secrets; sync any new env vars to `.env.example` and `src/lib/env.ts`.
- UI system: Modern Flat Editorial (`#ffffff` / `#e50914` / `#111111`, `border-radius: 0`, `min-height: 44px` interactive controls, `tabular-nums`, `formatCurrencyVnd` for accounting/report totals so `0` renders as `"0 ₫"`, `formatVnd` for ticket prices). Zero `innerHTML`, single `<h1>` per page, flat `ConfirmModal` with inline `modalError`, `Asia/Ho_Chi_Minh` date filters converted to UTC `[fromUtc, toUtc)`.
- Fixes remaining legacy Phase 2 bugs from `SPEC.md §4.3`: Bug #8 (`BuyerNavTabs` on `/me/refunds` + `"TicketsCenter"` spelling), Bug #9 (consistent `pageSize` 20/50/100 on `/admin/refunds`), Bug #11 (VN timezone filters on reports), Bug #12 (full Edit & Delete on `/organizer/coupons`).
- Server Action return contract: `ActionResult<T>` (`ok()` / `fail()` from `src/lib/action-result.ts`). Never write SQL directly in `src/app/**/page.tsx` or React components.
- All integration test `beforeAll` fixtures MUST insert zones BEFORE transitioning events to `PUBLISHED` (`trg_protect_published_zone_layout`), and `afterAll` teardowns MUST run inside a `SET LOCAL session_replication_role = 'replica'` transaction deleting child tables before parents with a non-superuser fallback.
- Verification gate before closing each task: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

## Review Focus

1. **Coupon usage-floor & delete safety** — Lowering `max_uses` below live `COUNT(RESERVED + CONSUMED)` must be rejected under a `coupons FOR UPDATE` lock; deleting a coupon referenced by ANY `coupon_redemptions` or `orders` row must be rejected cleanly. *(Pinned in Task 1)*
2. **Refund over-refund & double-ticket protection** — Approving a paid refund must lock the payment/order and verify `SUM(other COMPLETED/PROCESSING refunds for payment) + refund.amount <= payment.amount`; duplicate open refunds on the same ticket must be blocked by service + `ux_refund_tickets_one_open`, and rejecting a refund for a `CANCELLED` event must set tickets to `INVALIDATED` (not `ACTIVE`). *(Pinned in Task 2)*
3. **Cancellation cascade atomicity & `USED` ticket exception** — Cancelling a `PUBLISHED` event must atomically release all active holds/pending orders, auto-process pending customer refunds + create `EVENT_CANCELLATION` refunds for remaining `ACTIVE` tickets, and NEVER auto-refund `USED` tickets (logging `EVENT_CANCELLATION_USED_TICKET_EXCEPTION` to `audit_logs` instead). *(Pinned in Task 3)*
4. **Report Cohort vs. Cash Flow accuracy & CSV RBAC/Injection** — `COHORT_REVENUE` must group by `orders.paid_at ∈ [from, to)` deducting completed customer refunds processed `< to`; `CASH_FLOW` must separate ticket capture vs compensation capture by `captured_at` and refunds by `processed_at`; `/api/reports/export` must strictly deny `CHECK_IN_STAFF` and cross-org `MANAGER` (`403`) and neutralize leading `= + - @` formula payloads via `buildSafeCsv`. *(Pinned in Task 4)*
5. **Pagination & UUID hardening** — Every dynamic route param (`[id]`), query `orgId`, and `?page=`/`?pageSize=` param across Tasks 1–4 must validate UUID format and safe integer bounds (`/^\d+$/`) so malformed URLs never produce Postgres `22P02` or `OFFSET` 500s. *(Pinned across Tasks 1–4)*

---

## File Map Overview

- **Task 1 (`src/features/coupon/`)**: `validators.ts`, `queries.ts`, `service.ts`, `actions.ts`, `components/CouponsManager.tsx`, `src/app/(organizer)/organizer/coupons/page.tsx`, unit + Postgres integration tests.
- **Task 2 (`src/features/refund/`)**: `validators.ts`, `gateway.ts`, `queries.ts`, `service.ts`, `actions.ts`, `components/{BuyerRefundsList,RefundRequestForm,AdminRefundsList,AdminRefundReviewPanel}.tsx`, `src/app/(public)/me/refunds/{page,new/page}.tsx`, `src/app/(admin)/admin/refunds/{page,[id]/page}.tsx`, unit + Postgres integration tests.
- **Task 3 (`src/features/cancellation/`)**: `validators.ts`, `queries.ts`, `service.ts`, `actions.ts`, `components/{OrganizerCancellationsView,AdminCancellationsView}.tsx`, `src/app/(organizer)/organizer/cancellations/page.tsx`, `src/app/(admin)/admin/cancellations/page.tsx`, unit + Postgres integration tests.
- **Task 4 (`src/features/report/`)**: `validators.ts`, `queries.ts`, `csv-export.ts`, `components/ReportWorkbench.tsx`, `src/app/(organizer)/organizer/reports/page.tsx`, `src/app/(admin)/admin/reports/page.tsx`, `src/app/api/reports/export/route.ts`, unit + route + Postgres integration tests.

---

### Task 1: Organizer Coupon Management (`UI-14` — `/organizer/coupons`)

**Files:**
- Create: `src/features/coupon/validators.ts`
- Create: `src/features/coupon/queries.ts`
- Create: `src/features/coupon/service.ts`
- Create: `src/features/coupon/actions.ts`
- Create: `src/features/coupon/components/CouponsManager.tsx`
- Create: `src/app/(organizer)/organizer/coupons/page.tsx`
- Test: `src/features/coupon/__tests__/validators.test.ts`
- Test: `src/features/coupon/__tests__/coupon.integration.test.ts`

**Interfaces:**
- Consumes: `getOrganizerContext` (`src/features/organization/queries.ts`), `requireOrgMember` (`src/lib/session.ts`), `appendAuditLog` (`src/lib/audit.ts`), `parseVnLocalToUtc`, `toVnDatetimeLocal`, `formatVnDateTime` (`src/lib/time.ts`), `formatCurrencyVnd` (`src/lib/money.ts`), `ok`, `fail`, `ActionResult`, `StatusPill`, `ConfirmModal`.
- Produces:
  - `CouponServiceError` (codes: `VALIDATION_ERROR`, `COUPON_NOT_FOUND`, `DUPLICATE_CODE`, `MAX_USES_BELOW_USED`, `COUPON_IN_USE`, `FORBIDDEN`)
  - `listOrganizationCoupons(orgId: string)` (returns coupons with `reservedCount`, `consumedCount`, `totalReferences`, `canDelete = totalReferences === 0`)
  - `createCoupon(actorId, orgId, input)` (normalizes `code` uppercase trimmed `3..50` `[A-Z0-9_-]`; `PERCENTAGE` `0 < percentageValue <= 30`, `fixedAmount: null`; `FIXED_AMOUNT` `fixedAmount > 0`, `percentageValue: null`; optional `maxDiscountAmount >= 0`; `maxUses >= 1`; `validFrom < validTo`; catches PG `23505` on `uq_coupons_org_code` → `DUPLICATE_CODE`; appends `audit_logs`)
  - `updateCoupon(actorId, orgId, couponId, input)` (locks `coupons FOR UPDATE`; checks `maxUses >= COUNT(RESERVED + CONSUMED)`; updates fields; appends `audit_logs`)
  - `toggleCouponActive(actorId, orgId, couponId, active: boolean)` (appends `audit_logs`)
  - `deleteCoupon(actorId, orgId, couponId)` (locks `coupons FOR UPDATE`; checks `COUNT(coupon_redemptions) === 0` AND `COUNT(orders WHERE coupon_id = id) === 0`; deletes coupon + appends `audit_logs`)
  - Server Actions: `createCouponAction`, `updateCouponAction`, `toggleCouponActiveAction`, `deleteCouponAction`.

- [ ] **Step 1: Write failing unit & Postgres integration tests** (`validators.test.ts` + `coupon.integration.test.ts`).
- [ ] **Step 2: Run tests to verify RED**: `pnpm test src/features/coupon/__tests__/`.
- [ ] **Step 3: Implement `validators.ts`, `queries.ts`, `service.ts`, `actions.ts`**.
- [ ] **Step 4: Build `CouponsManager.tsx` & `/organizer/coupons/page.tsx`** (create/edit modal, VN datetime inputs, active toggle, delete button disabled with tooltip when `totalReferences > 0`, flat `ConfirmModal` with inline `modalError`).
- [ ] **Step 5: Run `pnpm lint; pnpm typecheck; pnpm test; pnpm build` and commit** (`feat(coupon): implement organizer coupon CRUD (UI-14)`).

---

### Task 2: Buyer Refund Request & Admin Refund Processing (`UI-08`, `UI-21`)

**Files:**
- Create: `src/features/refund/validators.ts`
- Create: `src/features/refund/gateway.ts`
- Create: `src/features/refund/queries.ts`
- Create: `src/features/refund/service.ts`
- Create: `src/features/refund/actions.ts`
- Create: `src/features/refund/components/BuyerRefundsList.tsx`
- Create: `src/features/refund/components/RefundRequestForm.tsx`
- Create: `src/features/refund/components/AdminRefundsList.tsx`
- Create: `src/features/refund/components/AdminRefundReviewPanel.tsx`
- Create: `src/app/(public)/me/refunds/page.tsx`
- Create: `src/app/(public)/me/refunds/new/page.tsx`
- Create: `src/app/(admin)/admin/refunds/page.tsx`
- Create: `src/app/(admin)/admin/refunds/[id]/page.tsx`
- Test: `src/features/refund/__tests__/validators.test.ts`
- Test: `src/features/refund/__tests__/refund.integration.test.ts`

**Interfaces:**
- Consumes: `requireUser`, `requireAdmin`, `appendAuditLog`, `formatCurrencyVnd`, `formatVnd`, `formatVnDateTime`, `BuyerNavTabs`, `StatusPill`, `ConfirmModal`, `Pagination`, `parsePageParam` (`src/features/purchase/buyer-queries.ts`).
- Produces (also consumed by Task 3 Cancellation):
  - `SimulatedRefundGateway` in `src/features/refund/gateway.ts`: `executeRefundTransfer({ refundId, attemptNo, amount, simulateFailure? })` returning `{ status: "SUCCEEDED", providerReference } | { status: "FAILED", failureReason }`.
  - `RefundServiceError` (codes: `VALIDATION_ERROR`, `ORDER_NOT_FOUND`, `REFUND_NOT_FOUND`, `EVENT_STARTED`, `EVENT_NOT_ELIGIBLE`, `TICKET_NOT_ELIGIBLE`, `TICKET_ALREADY_REFUNDING`, `OVER_REFUND_CAP`, `INVALID_STATE`, `FORBIDDEN`)
  - `createCustomerRefundRequest(userId, input: { orderId, ticketIds: string[], reason: string })`:
    - Validates `1..8` unique UUID `ticketIds`, `reason` `10..500` chars.
    - Inside tx: verifies order ownership & `order.status === 'PAID'`, event `status === 'PUBLISHED'` & `now < event.startTime`; locks selected tickets (`ORDER BY id ASC FOR UPDATE`); verifies all belong to `orderId` and `status === 'ACTIVE'`; computes `amount = SUM(paidAmount)`; inserts `refunds (purpose: 'CUSTOMER_REFUND', reasonType: 'CUSTOMER_REQUEST', status: 'REQUESTED', amount, paymentId: order.acceptedPaymentId)` + `refund_tickets (isOpen: true)`; updates tickets `ACTIVE → REFUND_PENDING`; appends `audit_logs`.
  - `executeRefundTransferForApprovedRefund(tx, refundId: string, actorId: string | null, opts?: { simulateFailure?: boolean })`:
    - Shared helper used by `approveRefund`, `retryRefundTransfer`, and Task 3 `executeEventCancellation`!
    - Locks refund + payment + tickets + seats/zones in canonical order.
    - If `amount === 0`: completes immediately (`status = 'COMPLETED'`, `processedAt = now`), transitions tickets `→ 'REFUNDED'`, closes `refund_tickets.is_open = false`, restores seats (`SOLD → AVAILABLE`) and decrements `zones.sold_quantity` (clamping `>= 0`).
    - If `amount > 0`: verifies `SUM(other COMPLETED/PROCESSING refunds for paymentId) + refund.amount <= payment.amount` (throws `OVER_REFUND_CAP` if exceeded); computes `nextAttempt = MAX(attempt_no) + 1`; calls `SimulatedRefundGateway`; inserts `refund_transfers`; on `SUCCEEDED` transitions refund `→ 'COMPLETED'`, tickets `→ 'REFUNDED'`, closes `is_open = false`, restores seats/zones; on `FAILED` transitions refund `→ 'RETRYABLE'` (tickets stay `REFUND_PENDING`).
  - `approveRefund(adminId, refundId, input?: { adminNote?, simulateFailure? })`
  - `retryRefundTransfer(adminId, refundId, input?: { adminNote?, simulateFailure? })` (works for both `RETRYABLE` customer refunds and `PROCESSING`/`RETRYABLE` `PAYMENT_COMPENSATION` refunds!)
  - `rejectRefund(adminId, refundId, input: { rejectionReason, adminNote? })` (`rejectionReason` `1..1000` chars; marks `REJECTED`, closes `is_open = false`, restores tickets to `ACTIVE` if `event.status !== 'CANCELLED'` else `INVALIDATED`, appends `audit_logs`).
  - Server Actions: `requestRefundAction`, `approveRefundAction`, `rejectRefundAction`, `retryRefundTransferAction`.

- [ ] **Step 1: Write failing unit & Postgres integration tests** (`validators.test.ts` + `refund.integration.test.ts` covering partial refund + seat restoration, 0đ refund instant completion, `RETRYABLE → retry → COMPLETED`, `REJECT → ACTIVE` vs `INVALIDATED` for cancelled event, duplicate open refund blocked).
- [ ] **Step 2: Run tests to verify RED**: `pnpm test src/features/refund/__tests__/`.
- [ ] **Step 3: Implement `validators.ts`, `gateway.ts`, `queries.ts`, `service.ts`, `actions.ts`**.
- [ ] **Step 4: Build UI-08 (`/me/refunds`, `/me/refunds/new` with `BuyerNavTabs`) and UI-21 (`/admin/refunds` with consistent `pageSize` 20/50/100 + status filter, `/admin/refunds/[id]` review & retry panel with optional "Giả lập chuyển tiền lỗi" test checkbox)**.
- [ ] **Step 5: Run `pnpm lint; pnpm typecheck; pnpm test; pnpm build` and commit** (`feat(refund): implement buyer refund requests and admin review/transfer workflow (UI-08, UI-21)`).

---

### Task 3: Event Cancellation Requests & Cascade Refund (`UI-20` Sub-flow)

**Files:**
- Create: `src/features/cancellation/validators.ts`
- Create: `src/features/cancellation/queries.ts`
- Create: `src/features/cancellation/service.ts`
- Create: `src/features/cancellation/actions.ts`
- Create: `src/features/cancellation/components/OrganizerCancellationsView.tsx`
- Create: `src/features/cancellation/components/AdminCancellationsView.tsx`
- Create: `src/app/(organizer)/organizer/cancellations/page.tsx`
- Create: `src/app/(admin)/admin/cancellations/page.tsx`
- Test: `src/features/cancellation/__tests__/validators.test.ts`
- Test: `src/features/cancellation/__tests__/cancellation.integration.test.ts`

**Interfaces:**
- Consumes: `getOrganizerContext`, `requireOrgMember`, `requireAdmin`, `releaseHoldById` (`src/features/purchase/hold-service.ts`), `executeRefundTransferForApprovedRefund` (`src/features/refund/service.ts`), `appendAuditLog`, `formatVnDateTime`, `formatCurrencyVnd`, `StatusPill`, `ConfirmModal`.
- Produces:
  - `CancellationServiceError` (codes: `VALIDATION_ERROR`, `EVENT_NOT_FOUND`, `EVENT_NOT_CANCELLABLE`, `REQUEST_NOT_FOUND`, `REQUEST_ALREADY_PENDING`, `FORBIDDEN`)
  - `submitCancellationRequest(actorId, orgId, input: { eventId, reason })` (`reason` 10–500 chars; event must belong to `orgId`, `status === 'PUBLISHED'`, `now < event.startTime`; inserts or updates previously `REJECTED` row in `event_cancellation_requests` to `PENDING`; appends `audit_logs`)
  - `rejectCancellationRequest(adminId, eventId, rejectionReason)` (`10..500` chars; `PENDING → REJECTED`; appends `audit_logs`)
  - `executeEventCancellation(adminId, eventId, input: { reason?: string; adminNote?: string })`:
    - Single atomic transaction obeying canonical lock order:
      1. Locks `events FOR UPDATE`, verifies `status === 'PUBLISHED'` and `now < event.startTime`, sets `events.status = 'CANCELLED'`.
      2. If `event_cancellation_requests` row exists in `PENDING`, updates it to `APPROVED` (`reviewerId = adminId`, `decidedAt = now`).
      3. Releases all `ACTIVE` `ticket_holds` for `eventId` via `releaseHoldById(tx, hold.id, "EVENT_CANCELLED")` (frees seats/zones, releases `RESERVED` coupons, transitions `PENDING_PAYMENT` orders → `CANCELLED`). Also transitions any remaining `PENDING_PAYMENT` orders of that event → `CANCELLED`.
      4. Queries all `PAID` orders of `eventId`:
         - Auto-approves & executes any open `REQUESTED` / `RETRYABLE` customer refunds on those orders via `executeRefundTransferForApprovedRefund`.
         - Finds all remaining `ACTIVE` tickets per `PAID` order, transitions them `ACTIVE → REFUND_PENDING`, creates 1 `refunds` (`purpose: 'CUSTOMER_REFUND'`, `reasonType: 'EVENT_CANCELLATION'`, `amount: SUM(paidAmount)`, `status: 'APPROVED'`, `reviewerId: adminId`, `decidedAt: now`) + `refund_tickets (isOpen: true)` and executes `executeRefundTransferForApprovedRefund`.
         - Finds any `USED` tickets on that event and logs `EVENT_CANCELLATION_USED_TICKET_EXCEPTION` to `audit_logs` (does NOT auto-refund them!).
      5. Appends `EVENT_CANCELLED` to `audit_logs` with summary counts (`releasedHolds`, `autoApprovedRefunds`, `createdCancellationRefunds`, `usedTicketExceptions`).
  - Server Actions: `submitCancellationRequestAction`, `approveCancellationRequestAction`, `rejectCancellationRequestAction`, `adminCancelEventDirectlyAction`.

- [ ] **Step 1: Write failing unit & Postgres integration tests** (`validators.test.ts` + `cancellation.integration.test.ts` testing organizer request → admin approve cascade releasing holds, auto-refunding `ACTIVE` tickets, preserving `USED` ticket with `audit_logs` exception, and blocking cancellation after `startTime`).
- [ ] **Step 2: Run tests to verify RED**: `pnpm test src/features/cancellation/__tests__/`.
- [ ] **Step 3: Implement `validators.ts`, `queries.ts`, `service.ts`, `actions.ts`**.
- [ ] **Step 4: Build `/organizer/cancellations` and `/admin/cancellations`** (including Admin direct-cancel selector for any upcoming `PUBLISHED` event, Approve/Reject modals with inline `modalError`).
- [ ] **Step 5: Run `pnpm lint; pnpm typecheck; pnpm test; pnpm build` and commit** (`feat(cancellation): implement event cancellation requests and cascade refund engine`).

---

### Task 4: Financial & Sales Reports + Formula-Safe CSV Export (`UI-17`, `UI-23A`, `/api/reports/export`)

**Files:**
- Create: `src/features/report/validators.ts`
- Create: `src/features/report/queries.ts`
- Create: `src/features/report/csv-export.ts`
- Create: `src/features/report/components/ReportWorkbench.tsx`
- Create: `src/app/(organizer)/organizer/reports/page.tsx`
- Create: `src/app/(admin)/admin/reports/page.tsx`
- Create: `src/app/api/reports/export/route.ts`
- Test: `src/features/report/__tests__/report-helpers.test.ts`
- Test: `src/app/api/reports/__tests__/export-route.test.ts`
- Test: `src/features/report/__tests__/report.integration.test.ts`

**Interfaces:**
- Consumes: `getCurrentUser`, `requireAdmin`, `requireOrgMember`, `getOrganizerContext`, `buildSafeCsv` (`src/lib/csv.ts`), `formatCurrencyVnd`, `calculateOrderCommission` (`src/lib/money.ts`), `formatVnDate`, `formatVnDateTime` (`src/lib/time.ts`), `StatusPill`.
- Produces:
  - `ReportType = "COHORT_REVENUE" | "CASH_FLOW" | "EVENT_SALES" | "SETTLEMENT_BALANCE"`
  - `parseReportFilterParams(raw)` in `src/features/report/validators.ts`: validates `type` (default `"COHORT_REVENUE"`), VN date strings `from` & `to` (`YYYY-MM-DD`, default last 30 VN days, enforces `from <= to` and max span `366` days), optional `orgId` UUID (Admin only), converts `[from 00:00:00+07:00, (to + 1 day) 00:00:00+07:00)` to exact UTC `[fromUtc, toUtc)`.
  - `runReport(filter)` in `src/features/report/queries.ts` implementing all 4 exact report types from `SPEC §3.11`:
    1. `COHORT_REVENUE`: per-VN-day breakdown grouped by `orders.paid_at ∈ [fromUtc, toUtc)`, deducting completed `CUSTOMER_REFUND` processed `< toUtc`.
    2. `CASH_FLOW`: per-VN-day actual inflow/outflow in `[fromUtc, toUtc)` (`payments.captured_at` split into ticket sales capture vs compensation capture; `refunds.processed_at` for completed customer refunds + compensation payouts; net cash flow).
    3. `EVENT_SALES`: per-event rows where `events.end_time ∈ [fromUtc, toUtc)` (event title, org, end time, paid orders, active/used/refunded tickets, gross, customer refunds, estimated/actual commission, net, settlement status).
    4. `SETTLEMENT_BALANCE`: per-event settlement ledger (`gross_revenue`, `total_refund`, `total_commission`, `net_payable`, `paid_amount` from `settlement_payouts`, `available_to_pay = net_payable - paid_amount`, status).
  - `formatReportAsCsv(reportResult)` in `src/features/report/csv-export.ts` delegating strictly to `buildSafeCsv` (`src/lib/csv.ts`).
  - `GET /api/reports/export`:
    - Validates `scope` (`"organizer"` | `"admin"`), `type`, `from`, `to`, `orgId`.
    - `401` if unauthenticated.
    - `scope === "admin"` → requires `user.platformRole === "ADMIN"`, else `403`.
    - `scope === "organizer"` → requires `orgId` UUID AND active `MANAGER` membership on that `APPROVED` org (`CHECK_IN_STAFF` or non-member → `403`).
    - Returns UTF-8 BOM safe CSV with `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="ticketscenter-<type>-<from>-<to>.csv"`, `Cache-Control: private, no-store`, `Vary: Cookie`, `X-Content-Type-Options: nosniff`.

- [ ] **Step 1: Write failing unit, route & Postgres integration tests**:
  - `report-helpers.test.ts`: VN date range parsing (`2026-12-01..2026-12-31` → exact UTC `[2026-11-30T17:00:00Z, 2026-12-31T17:00:00Z)`), rejects inverted range or `> 366` days, tests `formatReportAsCsv` neutralizes `=cmd|' /C calc'!A0` in event titles.
  - `export-route.test.ts`: tests `401` unauthenticated, `403` `CHECK_IN_STAFF` on organizer scope, `403` cross-org `MANAGER`, `403` `CUSTOMER` on admin scope, `200` valid CSV with UTF-8 BOM & headers.
  - `report.integration.test.ts`: gated on `isTestDbReady()`, verifying `COHORT_REVENUE` vs `CASH_FLOW` separation when a refund is processed on a different day than the order purchase, plus `EVENT_SALES` and `SETTLEMENT_BALANCE`.
- [ ] **Step 2: Run tests to verify RED**: `pnpm test src/features/report/__tests__/ src/app/api/reports/__tests__/`.
- [ ] **Step 3: Implement `validators.ts`, `queries.ts`, `csv-export.ts`, and `/api/reports/export/route.ts`**.
- [ ] **Step 4: Build `ReportWorkbench.tsx`, `/organizer/reports/page.tsx`, and `/admin/reports/page.tsx`** (4 report type tabs, VN date pickers, Admin org filter dropdown, KPI summary strip with `formatCurrencyVnd`, flat tabular data table, and `"Xuất CSV"` download button).
- [ ] **Step 5: Run full Phase 2 verification gate (`pnpm lint; pnpm typecheck; pnpm test; pnpm build`) and commit** (`feat(report): implement 4 financial/sales reports and formula-safe CSV export (UI-17, UI-23A)`).

---

## Self-Review Checklist (Verified Against `SPEC.md`)

- **Phase 2 screen coverage**: `UI-14` (T1), `UI-08` & `UI-21` (T2), Event Cancellation `UI-20` sub-flow (T3), `UI-17` & `UI-23A` + `/api/reports/export` (T4) — 100% covered.
- **Legacy bugs closed in Phase 2**: Bug #8 (`BuyerNavTabs` on `/me/refunds`), Bug #9 (`pageSize` consistency on `/admin/refunds`), Bug #11 (VN timezone filters on reports), Bug #12 (Coupon Edit & Delete).
- **Deferred cleanly to Phase 3**: `UI-22` (Commission Rules CRUD + Simplified Settlement Confirm/1-Step Payout), `UI-23B` (Audit Logs Viewer), and Playwright E2E Smoke Suite.
