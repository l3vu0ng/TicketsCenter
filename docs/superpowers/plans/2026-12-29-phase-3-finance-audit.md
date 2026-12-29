# TicketsCenter — Phase 3 (Simplified Finance, Audit Logs & E2E Smoke) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the final 4 screens of TicketsCenter (reaching **24/24 screens** under Phương án 2): `UI-22A` Commission Rules CRUD (`/admin/commission`), `UI-22B` Simplified Settlement Workbench with 3 blockers & 1-step simulated payout (`/admin/settlements`), `UI-23B` Append-only System Audit Logs Viewer (`/admin/audit`), plus the 6-flow Playwright E2E smoke test suite.

**Architecture:** Next.js 15 App Router (TypeScript strict) with thin Server Components reading via `src/features/{finance,audit}/queries.ts` and mutations via 4-step Admin Server Actions (`requireAdmin → Zod → transactional service → revalidatePath`). Per-order commission calculation reuses `calculateOrderCommission` (`src/lib/money.ts`); VN date range filtering reuses `parseVnDateRange` (`src/features/report/validators.ts`). No new public API routes.

**Tech Stack:** Next.js 15.5+, React 19, TypeScript 5.8 (strict), Drizzle ORM 0.44 + `postgres`, Zod 3.25, `@playwright/test`, Vitest 3.2 (unit + real PostgreSQL 16 CI integration tests), Bootstrap 5.3 + Font Awesome 6.4 + 3 CSS files.

**Spec:** [`SPEC.md`](../../../SPEC.md) (§3.10, §3.11, §4.2, §6.1, §7 — Phương án 2).

## Global Constraints

- Follow [`AGENTS.md`](../../../AGENTS.md): never modify legacy `E:\Projects\TicketCenter`; never commit `.env` or live secrets; sync any new env vars to `.env.example` and `src/lib/env.ts`.
- UI system: Modern Flat Editorial (`#ffffff` / `#e50914` / `#111111`, `border-radius: 0`, `min-height: 44px` interactive controls, `tabular-nums`, `formatCurrencyVnd` for all financial totals/fixed fees so `0` renders `"0 ₫"`, Bootstrap 5.3 + Font Awesome 6.4). Zero `innerHTML`, single `<h1>` per page, flat `ConfirmModal` with inline `modalError`, `Asia/Ho_Chi_Minh` date/time display, `--status-success-*` tokens on success banners, no SQL in `src/app/**/page.tsx` or React components.
- Server Action return contract: `ActionResult<T>` (`ok()` / `fail()` from `src/lib/action-result.ts`). Validate raw payloads with Zod at the boundary.
- Always serialize `Date` inside raw `sql\`...\`` templates as `${d.toISOString()}::timestamptz` (never pass raw `Date` into `sql\`...\`` under `postgres.js`). Never run `Promise.all` on a single `tx` connection.
- Integration test fixtures: seed `zones` BEFORE publishing events (`trg_protect_published_zone_layout`); `afterAll` runs inside a `SET LOCAL session_replication_role = 'replica'` transaction deleting child tables before parents with a non-superuser fallback.
- Verification gate before closing each task: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

## Review Focus

1. **Event-bound commission rule immutability** — Once any event references `commission_rule_id`, both `updateCommissionRule` and `deleteCommissionRule` MUST lock the rule `FOR UPDATE` and reject with `RULE_LOCKED_BY_EVENT`. *(Pinned in Task 1)*
2. **Exact per-order commission & 3 confirmation blockers** — `recalculateSettlementForEvent` must compute commission per `PAID` order via `calculateOrderCommission` (`fixed_fee` waived when `remaining === 0`, capped at `remaining`); `confirmSettlement` must recompute fresh snapshots and block on all 3 Phương án 2 blockers (`EVENT_NOT_ENDED`, `OPEN_ORDERS_OR_PAYMENTS`, `OPEN_REFUNDS`); `net_payable === 0` must transition straight to `PAID`. *(Pinned in Task 2)*
3. **1-step payout idempotency & `settlement_payouts.settlement_id UNIQUE`** — `executeSettlementPayout` must only run on `CONFIRMED` settlements with `net_payable > 0`, insert exactly 1 `SUCCEEDED` payout equal to `net_payable`, and cleanly reject duplicate payouts (`PAYOUT_ALREADY_EXISTS`). *(Pinned in Task 2)*
4. **Audit metadata safety & append-only integrity** — `sanitizeAuditMetadata` must strip any sensitive/secret keys (`password`, `token`, `secret`, `qrContent`, `authorization`, `cookie`, `apiKey`, `checksum`) recursively before rendering on `/admin/audit`, and Postgres integration tests must confirm `trg_audit_logs_append_only` rejects `UPDATE` and `DELETE`. *(Pinned in Task 3)*
5. **Playwright E2E suite isolation** — `@playwright/test` specs under `e2e/` must NOT be collected by Vitest (`vitest.config.ts` includes only `src/**/*.test.ts`) and must pass `pnpm lint`, `pnpm typecheck`, and `pnpm build` cleanly without requiring a live server during CI unit/build stages. *(Pinned in Task 3)*

---

### Task 1: Commission Rules Management (`UI-22A` — `/admin/commission`)

**Files:**
- Create: `src/features/finance/validators.ts`
- Create: `src/features/finance/commission-queries.ts`
- Create: `src/features/finance/commission-service.ts`
- Create: `src/features/finance/commission-actions.ts`
- Create: `src/features/finance/components/CommissionRulesManager.tsx`
- Create: `src/app/(admin)/admin/commission/page.tsx`
- Modify: `src/features/organization/components/AdminOrgApprovalList.tsx` (small cleanup from Phase 1 parked minor: switch `fixedFee` display from `formatVnd` → `formatCurrencyVnd`)
- Test: `src/features/finance/__tests__/validators.test.ts`
- Test: `src/features/finance/__tests__/commission.integration.test.ts`

**Interfaces:**
- Consumes: `requireAdmin`, `AuthGuardError`, `appendAuditLog`, `parseVnLocalToUtc`, `toVnDatetimeLocal`, `formatVnDateTime`, `formatCurrencyVnd`, `ok`, `fail`, `ActionResult`, `ConfirmModal`, `StatusPill`.
- Produces (also consumed by Task 2):
  - `FinanceServiceError` (codes: `VALIDATION_ERROR`, `ORG_NOT_FOUND`, `RULE_NOT_FOUND`, `RULE_LOCKED_BY_EVENT`, `SETTLEMENT_NOT_FOUND`, `EVENT_NOT_FOUND`, `SETTLEMENT_NOT_DRAFT`, `SETTLEMENT_BLOCKED`, `SETTLEMENT_NOT_CONFIRMED`, `PAYOUT_ALREADY_EXISTS`, `FORBIDDEN`)
  - Zod schemas in `src/features/finance/validators.ts`:
    - `createCommissionRuleSchema` & `updateCommissionRuleSchema` (`organizationId` UUID, `ratePercent` finite number `0..100` max 4 decimals, `fixedFee` safe integer `>= 0`, `effectiveFrom < effectiveTo`)
    - `recalculateSettlementSchema` (`eventId` UUID), `confirmSettlementSchema` (`settlementId` UUID), `executePayoutSchema` (`settlementId` UUID, `bankName` 2..150, `bankAccountNumber` 4..50 `^[A-Za-z0-9 -]+$`, `accountHolderName` 2..150, `note` optional ≤500)
  - `createCommissionRule`, `updateCommissionRule`, `deleteCommissionRule` in `commission-service.ts` (all lock & check `events.commissionRuleId` reference count before mutating, append `audit_logs`).
  - `listCommissionRulesForAdmin(orgId?)` returning rules + `organizationName` + `boundEventCount` + `isLocked = boundEventCount > 0`.

- [ ] **Step 1: Write failing unit & Postgres integration tests** (`validators.test.ts`, `commission.integration.test.ts`).
- [ ] **Step 2: Run tests to verify RED**: `pnpm test src/features/finance/__tests__/`.
- [ ] **Step 3: Implement `validators.ts`, `commission-queries.ts`, `commission-service.ts`, `commission-actions.ts`**.
- [ ] **Step 4: Build `CommissionRulesManager.tsx`, `/admin/commission/page.tsx`, and clean up `AdminOrgApprovalList.tsx` `formatCurrencyVnd`**.
- [ ] **Step 5: Run `pnpm lint; pnpm typecheck; pnpm test; pnpm build` and commit** (`feat(finance): implement commission rules CRUD (UI-22A)`).

---

### Task 2: Simplified Settlements & 1-Step Simulated Payout (`UI-22B` — `/admin/settlements`)

**Files:**
- Create: `src/features/finance/settlement-queries.ts`
- Create: `src/features/finance/settlement-service.ts`
- Create: `src/features/finance/settlement-actions.ts`
- Create: `src/features/finance/components/SettlementWorkbench.tsx`
- Create: `src/app/(admin)/admin/settlements/page.tsx`
- Test: `src/features/finance/__tests__/settlement.integration.test.ts`

**Interfaces:**
- Consumes: `FinanceServiceError`, Zod schemas (`src/features/finance/validators.ts`), `calculateOrderCommission`, `formatCurrencyVnd` (`src/lib/money.ts`), `requireAdmin`, `appendAuditLog`, `formatVnDateTime`, `StatusPill`, `ConfirmModal`.
- Produces:
  - `SettlementBlockerCode = "EVENT_NOT_ENDED" | "OPEN_ORDERS_OR_PAYMENTS" | "OPEN_REFUNDS"`
  - `evaluateSettlementBlockers(txOrDb, eventId: string, eventEndTime: Date, now: Date): Promise<Array<{ code: SettlementBlockerCode; message: string; count?: number }>>`
  - `recalculateSettlementForEvent(adminId: string, eventId: string)`:
    - Locks `events FOR SHARE`, verifies `commissionRuleId != null` and `status IN ('PUBLISHED', 'CANCELLED')`.
    - Ensures `settlements` row exists (`DRAFT`) or verifies existing row is `DRAFT` (`FOR UPDATE`).
    - Recomputes `settlement_order_snapshots` for every `PAID` order of `eventId` using `calculateOrderCommission` (deducting completed `CUSTOMER_REFUND` sums per order), updates `settlements` (`grossRevenue`, `totalRefund`, `totalCommission`, `netPayable`), appends `audit_logs` (`SETTLEMENT_RECALCULATED`).
  - `confirmSettlement(adminId: string, settlementId: string)`:
    - Inside tx: locks `events FOR SHARE` + `settlements FOR UPDATE` (`status === 'DRAFT'`); refreshes snapshots & totals inside the same tx; evaluates all 3 blockers (`EVENT_NOT_ENDED`, `OPEN_ORDERS_OR_PAYMENTS`, `OPEN_REFUNDS`) — if any exist throws `FinanceServiceError("SETTLEMENT_BLOCKED", ...)` with `blockers` list; if `netPayable === 0` sets `status = 'PAID'`, `confirmedAt = now`, `paidAt = now`, else `status = 'CONFIRMED'`, `confirmedAt = now`; appends `audit_logs` (`SETTLEMENT_CONFIRMED`).
  - `executeSettlementPayout(adminId: string, input: ExecutePayoutInput)`:
    - Inside tx: locks `settlements FOR UPDATE`, verifies `status === 'CONFIRMED'` and `netPayable > 0`; verifies no existing `settlement_payouts` row; inserts 1 `settlement_payouts` (`amount: settlement.netPayable`, `status: 'SUCCEEDED'`, `providerReference: 'SIM-PAYOUT-' + 8HEX`, `processedAt: now`); updates `settlements` `status = 'PAID'`, `paidAt = now`; appends `audit_logs` (`SETTLEMENT_PAID`).
  - `getSettlementWorkbenchData({ status?, orgId? })`: lists settlements (with order snapshots count, payout details, live 3-blocker preview for `DRAFT` settlements) + eligible `PUBLISHED`/`CANCELLED` events that don't have a settlement yet (so Admin can click *"Tạo / Tính quyết toán"* in 1 click).

- [ ] **Step 1: Write failing Postgres integration tests** (`settlement.integration.test.ts` testing recalculate math incl. 100%-refunded order waiving `fixedFee`, all 3 confirm blockers individually, zero-net auto-PAID, 1-step simulated payout `CONFIRMED → PAID`, and duplicate payout rejection).
- [ ] **Step 2: Run tests to verify RED**: `pnpm test src/features/finance/__tests__/settlement.integration.test.ts`.
- [ ] **Step 3: Implement `settlement-queries.ts`, `settlement-service.ts`, `settlement-actions.ts`**.
- [ ] **Step 4: Build `SettlementWorkbench.tsx` & `/admin/settlements/page.tsx`** (status filter tabs `Tất cả | Nháp | Đã chốt | Đã chi trả`, org filter, `"Khởi tạo / Tính lại"` action for unsettled events & `DRAFT` settlements, inline 3-blocker status badges, expandable order snapshot breakdown, `"Chốt quyết toán"` & `"Chi trả 1 bước"` modals with inline `modalError`).
- [ ] **Step 5: Run `pnpm lint; pnpm typecheck; pnpm test; pnpm build` and commit** (`feat(finance): implement simplified settlements and 1-step simulated payout (UI-22B)`).

---

### Task 3: System Audit Logs Viewer (`UI-23B` — `/admin/audit`) & Playwright E2E Smoke Suite

**Files:**
- Create: `src/features/audit/validators.ts`
- Create: `src/features/audit/queries.ts`
- Create: `src/features/audit/components/AuditLogsViewer.tsx`
- Create: `src/app/(admin)/admin/audit/page.tsx`
- Test: `src/features/audit/__tests__/audit-helpers.test.ts`
- Test: `src/features/audit/__tests__/audit.integration.test.ts`
- Modify: `package.json` (add `@playwright/test` devDep + `"test:e2e": "playwright test"`)
- Create: `playwright.config.ts`
- Create: `e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: `requireAdmin`, `parseVnDateRange` (`src/features/report/validators.ts`), `parsePageParam` (`src/features/purchase/buyer-queries.ts`), `formatVnDateTime`, `Pagination`, `StatusPill`, `auditLogs`, `users`, `organizations`, `events`.
- Produces:
  - `sanitizeAuditMetadata(raw: Record<string, unknown> | null): Record<string, string | number | boolean | null>` — recursively strips any key matching `/password|secret|token|cookie|auth|qr|signature|checksum|apikey|api_key/i` and truncates long values (`<= 240` chars) so `/admin/audit` never leaks sensitive data.
  - `listAuditLogsForAdmin(filter)` — filters by VN date range `[fromUtc, toUtc)`, optional `action`, `entityType`, `actorSearch`, `entityId` UUID, paginated (`pageSize` `20 | 50 | 100`, default `20`, early return when `offset >= total`).
  - `e2e/smoke.spec.ts` — 6 end-to-end Playwright smoke flows matching `SPEC §6.1` (Auth/Profile, Catalog/Event Detail, Hold + Checkout + Coupon `WELCOME15` + Mock Pay + Ticket QR PNG, Dark QR Scanner 1st success + 2nd duplicate, Buyer Refund → Admin Approve, Admin Settlement + Safe CSV Export).

- [ ] **Step 1: Install `@playwright/test` (`pnpm add -D @playwright/test`) and write failing unit & Postgres integration tests** (`audit-helpers.test.ts`, `audit.integration.test.ts` including verifying `trg_audit_logs_append_only` rejects `UPDATE` and `DELETE`!).
- [ ] **Step 2: Run tests to verify RED**: `pnpm test src/features/audit/__tests__/`.
- [ ] **Step 3: Implement `src/features/audit/{validators,queries}.ts`, `AuditLogsViewer.tsx`, `/admin/audit/page.tsx`**.
- [ ] **Step 4: Create `playwright.config.ts` and `e2e/smoke.spec.ts`** (ensure `eslint` & `tsc --noEmit` & `vitest` & `next build` all remain 100% green!).
- [ ] **Step 5: Run full Phase 3 verification gate (`pnpm lint; pnpm typecheck; pnpm test; pnpm build`) and commit** (`feat(audit-e2e): implement system audit logs viewer (UI-23B) and Playwright E2E smoke suite`).
