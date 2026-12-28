# TicketsCenter — Đặc tả Hệ thống & Thiết kế Bản Viết Lại (SPEC.md)

> Tài liệu này được dịch ngược trực tiếp từ mã nguồn sản phẩm hiện tại (`E:\Projects\TicketCenter`) và gói dữ liệu Azure SQL thực tế (`E:\Databases\newestdata.bacpac`), đồng thời đề xuất thiết kế bản viết lại tối ưu hơn về cấu trúc mã nguồn, cơ sở dữ liệu và chi phí vận hành (**\$0/tháng** cho nhu cầu học tập/demo).

---

## 1. Tổng quan & Quyết định Kiến trúc

### 1.1. Mục tiêu bản viết lại
- **Giữ nguyên giao diện và trải nghiệm (UI/UX)**: giữ phong cách *Modern Flat Editorial* (trắng `#ffffff` / đỏ `#e50914` / đen `#111111`, bo góc `0px`, Bootstrap 5.3 + Font Awesome 6.4 + Inter / JetBrains Mono), giữ luồng người dùng quen thuộc nhưng sửa triệt để 15 lỗi UX/bảo mật ở bản cũ và gộp CSS/JS trùng lặp.
- **Tổ chức gọn nhẹ, dễ bảo trì**: thay thế 409 file Java + 90 file JSP/CSS/JS + 61 migration (43 bảng, 93 stored procedure, 67 view, 25 trigger) bằng một ứng dụng **Next.js App Router (TypeScript)** chia theo tính năng (*feature-first*), logic nghiệp vụ viết bằng TypeScript thuần có unit/integration test rõ ràng.
- **Chi phí deploy \$0/tháng nhưng giống production**: không dùng Azure SQL trả phí hay dịch vụ ngủ đông (cold-sleep) như Render Free.

### 1.2. So sánh Stack Cũ vs. Stack Mới

| Thành phần | Bản cũ (Legacy) | Bản mới (Next.js Production-Lite) | Lý do & Chi phí |
|---|---|---|---|
| **Web / Backend** | Java 25, Servlet 6.1, JSP/JSTL, Tomcat 11, Hibernate | **Next.js 15+ (App Router, TypeScript strict)** | Server Components + Server Actions bỏ hoàn toàn boilerplate Servlet/DTO/REST CRUD. Deploy **Vercel Hobby (\$0)**. |
| **Cơ sở dữ liệu** | Azure SQL Server (43 bảng, 93 SP, 67 view, 25 trigger) | **PostgreSQL 16 (Supabase Free)** + **Drizzle ORM** | Giảm từ 43 bảng xuống **22 bảng nghiệp vụ** (+ 4 bảng Better Auth). Miễn phí 500MB trên Supabase Free (**\$0**). |
| **Xác thực & Phiên** | Tự viết PBKDF2 + HttpSession + CSRF filter + Redis cache | **Better Auth** (Drizzle adapter, plugins `username` + `emailOTP` + rate limit) | Giữ nguyên đăng nhập email/username, mật khẩu ≥12 ký tự, OTP 6 số, thu hồi phiên — ít code hơn ~10 lần. |
| **Email (OTP / Thông báo)** | SMTP + bảng `tc_outbox` + worker nền | **Resend Free** (3.000 mail/tháng) + fallback in console khi dev | Không cần duy trì worker outbox phức tạp. **\$0**. |
| **Lưu trữ ảnh bìa** | Cloudinary / local disk + 2 bảng lease/asset | **Supabase Storage** (bucket `event-images`, public read, signed/server upload) | Dùng chung 1 nền tảng với DB, miễn phí 1GB (**\$0**). |
| **Cache & Idempotency** | Redis (Jedis) + 7 bảng receipt rải rác | **PostgreSQL** (`idempotency_keys` thống nhất + partial unique indexes) | Bỏ hoàn toàn hạ tầng Redis khi ở quy mô đồ án/demo. |
| **Thanh toán** | payOS SDK (Java) + mô phỏng hoàn tiền/chi trả | **payOS** (payment link + webhook HMAC-SHA256 + đối soát) + **Mock adapter** qua biến môi trường; hoàn tiền/chi trả mô phỏng | Dễ đổi tài khoản nhận qua env; bật `PAYMENT_PROVIDER=mock` khi dev/test tự động. |
| **Giao diện** | 52 JSP + 12 CSS + 20 JS (Bootstrap 5.3 + FA 6.4) | **React Server/Client Components** + Bootstrap 5.3 + FA 6.4 + **3 file CSS hợp nhất** | Giữ ngoại hình giống hệt; xóa XSS `innerHTML`, đồng bộ org switcher và layout. |
| **Tác vụ nền (Cron)** | 6 daemon thread trong Tomcat | **Inline expiration** + **Vercel Cron / Supabase `pg_cron`** gọi Route Handler có `CRON_SECRET` | Phù hợp môi trường serverless, không tốn worker luôn bật. |

### 1.3. Ranh giới API (Không cần REST API công khai)
- **Hiển thị dữ liệu**: Next.js Server Components đọc trực tiếp qua service/Drizzle trên server.
- **Thao tác ghi từ UI**: Next.js **Server Actions** (tích hợp sẵn bảo vệ CSRF theo Origin, kiểm tra phiên Better Auth và phân quyền tài nguyên ngay trong action).
- **Route Handlers chỉ dành cho 5 điểm tích hợp kỹ thuật**:
  1. `/api/auth/[...all]` — Better Auth handler.
  2. `/api/webhooks/payos` — nhận webhook thanh toán từ payOS (kiểm tra chữ ký HMAC-SHA256).
  3. `/api/payments/payos/return` & `/api/payments/payos/cancel` — điểm quay về từ payOS (truy vấn ngược API payOS, không tin query params).
  4. `/api/tickets/[id]/qr` — sinh ảnh PNG mã QR ký số (chỉ chủ vé).
  5. `/api/reports/export` — xuất báo cáo CSV có chống formula injection.
  6. `/api/cron/expire-holds` & `/api/cron/reconcile-payments` — tác vụ định kỳ bảo vệ bằng `CRON_SECRET`.
  7. `/api/health` — kiểm tra kết nối DB.

---

## 2. Khảo sát `.bacpac` & Thiết kế lại Cơ sở dữ liệu (PostgreSQL)

### 2.1. Kiểm kê hiện trạng từ `E:\Databases\newestdata.bacpac`
Kết quả trích xuất trực tiếp từ `model.xml` và `Origin.xml` của gói Azure SQL:
- **Tổng số đối tượng**: **43 bảng** (436 cột), **93 stored procedure**, **67 view**, **25 trigger**, **21 function** (16 iTVF + 5 scalar), **66 CHECK constraint**, **68 khóa ngoại**, **49 index**, **564 câu lệnh phân quyền** (`tc_*` roles), **19.132 dòng dữ liệu**.
- **Nguyên nhân phình to ở bản cũ**:
  1. **Trùng lặp hạ tầng giữa 5 thành viên**: dự án cũ có tới **7 bảng receipt/idempotency riêng biệt** (`tc_request_idempotency`, `tc_checkin_scan_requests`, `tc_cancellation_receipts`, `tc_event_cancellation_review_receipts`, `tc_event_command_receipts`, `tc_finance_mutations`, `tc_event_image_requests`).
  2. **Bảng thừa / trùng trách nhiệm**:
     - `tc_user_platform_roles` trùng với cột `tc_users.platform_role`.
     - `tc_organization_requests` không còn được dùng (quy trình duyệt đang lưu thẳng trên `tc_organizations`).
     - `tc_legacy_payment_provenance` là tàn dư tích hợp VNPAY cũ trước khi chuyển sang payOS.
     - `tc_event_image_assets` + `tc_event_image_requests` quá cồng kềnh chỉ để dọn ảnh mồ côi trên Cloudinary.
     - `tc_outbox` + `tc_refund_dispatches` + `tc_gateway_refund_receipts` phục vụ mô hình worker phân tán trên SQL Server; với quy mô mới có thể đơn giản hóa rất mạnh mà không mất an toàn tài chính.
     - `tc_schema_migrations` do tự viết script SQL; nay do Drizzle Kit (`__drizzle_migrations`) quản lý tự động.
  3. **93 Stored Procedure & 67 View** chủ yếu sinh ra vì luật môn DBMS bắt buộc mọi thao tác đi qua SP/View. Khi chuyển sang TypeScript + Drizzle ORM, các phép lọc/JOIN/báo cáo được viết tường minh có type-safety, chỉ giữ ràng buộc dữ liệu cốt lõi và khóa đồng thời trong PostgreSQL.

### 2.2. Bảng ánh xạ Tái cấu trúc (43 bảng cũ → 22 bảng nghiệp vụ + 4 bảng Better Auth)

| Nhóm | Bảng cũ (`tc_*` trên SQL Server) | Bảng mới (PostgreSQL) | Hành động tái cấu trúc |
|---|---|---|---|
| **Auth** | `tc_users`, `tc_user_platform_roles`, `tc_otps` | `users`, `sessions`, `accounts`, `verifications` (Better Auth) | **Gộp & chuẩn hóa**: Better Auth quản lý mật khẩu, phiên, OTP 6 số, thu hồi phiên; `users` mở rộng thêm `username`, `phone`, `platform_role`, `status`. Xóa `tc_user_platform_roles` và `tc_otps`. |
| **Tổ chức** | `tc_organizations`, `tc_organization_requests`, `tc_organization_memberships` | `organizations`, `organization_members` | **Xóa** `tc_organization_requests` (trùng). Giữ trạng thái duyệt ngay trên `organizations`. |
| **Sự kiện** | `tc_event_categories`, `tc_events`, `tc_zones`, `tc_seats`, `tc_event_image_assets`, `tc_event_image_requests` | `event_categories`, `events`, `zones`, `seats` | **Xóa** 2 bảng image lease/asset; lưu trực tiếp `cover_image_url` + `cover_storage_path` trên `events` (Supabase Storage). |
| **Mua vé** | `tc_ticket_holds`, `tc_ticket_hold_items`, `tc_coupons`, `tc_coupon_redemptions`, `tc_orders`, `tc_order_items`, `tc_tickets` | `ticket_holds`, `ticket_hold_items`, `coupons`, `coupon_redemptions`, `orders`, `order_items`, `tickets` | **Giữ nguyên 7 bảng lõi**, dọn cột thừa (`version` chỉ giữ nơi cần optimistic lock), chuẩn hóa kiểu `bigint` VND và `timestamptz`. |
| **Thanh toán** | `tc_payments`, `tc_legacy_payment_provenance` | `payments` | **Xóa** `tc_legacy_payment_provenance` (tàn dư VNPAY). Thêm `payos_order_code` (`bigint UNIQUE`) trực tiếp trên `payments` thay vì cắt ghép 13 ký tự hex từ UUID! |
| **Soát vé** | `tc_ticket_check_in_logs`, `tc_checkin_scan_requests` | `check_in_logs` | **Xóa** `tc_checkin_scan_requests` (gộp vào `idempotency_keys`). Giữ partial unique index chống check-in trùng. |
| **Hoàn & Hủy** | `tc_refund_obligations`, `tc_refund_tickets`, `tc_refund_transfer_logs`, `tc_refund_dispatches`, `tc_gateway_refund_receipts`, `tc_event_cancellation_requests`, `tc_cancellation_jobs`, `tc_cancellation_orders`, `tc_cancellation_receipts`, `tc_event_cancellation_review_receipts` | `refunds`, `refund_tickets`, `refund_transfers`, `event_cancellation_requests` | **Giảm từ 10 bảng → 4 bảng**: xóa 5 bảng receipt/dispatch/gateway-receipt; tiến độ hủy sự kiện tính trực tiếp từ `orders` & `refunds` của sự kiện thay vì duy trì bảng job cursor riêng. |
| **Tài chính** | `tc_commission_rules`, `tc_settlements`, `tc_settlement_order_snapshots`, `tc_settlement_transfer_logs`, `tc_finance_mutations` | `commission_rules`, `settlements`, `settlement_order_snapshots`, `settlement_payouts` | **Xóa** `tc_finance_mutations` (gộp vào `idempotency_keys`). Đổi tên rõ nghĩa `settlement_payouts`. |
| **Hệ thống** | `tc_audit_logs`, `tc_request_idempotency`, `tc_event_command_receipts`, `tc_outbox`, `tc_schema_migrations` | `audit_logs`, `idempotency_keys` | **Gộp 7 bảng idempotency/receipt thành 1 bảng `idempotency_keys`** có TTL. Xóa `tc_outbox` (gửi mail trực tiếp qua Resend sau commit) và `tc_schema_migrations` (Drizzle quản lý). |

> **Quy ước kiểu dữ liệu PostgreSQL thống nhất**:
> - **ID**: `uuid` (`gen_random_uuid()`), ngoại trừ `audit_logs.id` dùng `bigserial` để giữ thứ tự ghi tuyến tính và `users`/`sessions`/`accounts`/`verifications` theo chuẩn Better Auth (`text` hoặc `uuid` thống nhất — khuyến nghị cấu hình Better Auth dùng `uuid` để toàn bộ FK đồng nhất).
> - **Tiền tệ (VND)**: `bigint` (số nguyên đồng, không phần thập phân; biểu diễn an toàn đến `9×10^18`, ánh xạ `number` hoặc `bigint` trong Drizzle). Không dùng `float`/`double`.
> - **Tỷ lệ %**: `numeric(7, 4)` (ví dụ `5.0000` = 5%).
> - **Thời gian**: `timestamptz` (lưu UTC tuyệt đối, hiển thị theo `Asia/Ho_Chi_Minh` ở UI).

### 2.3. Lược đồ chi tiết 22 bảng nghiệp vụ (PostgreSQL)

#### Nhóm A — Danh tính & Tổ chức
1. **`users`** *(quản lý bởi Better Auth + các cột mở rộng)*
   - `id uuid PK`, `email text NOT NULL UNIQUE`, `email_verified boolean NOT NULL DEFAULT false`, `name text NOT NULL` *(họ tên hiển thị)*, `image text`, `username text NOT NULL UNIQUE`, `display_username text`, `phone text`, `platform_role text NOT NULL DEFAULT 'CUSTOMER' CHECK (IN ('CUSTOMER','ADMIN'))`, `status text NOT NULL DEFAULT 'ACTIVE' CHECK (IN ('ACTIVE','DISABLED'))`, `created_at timestamptz`, `updated_at timestamptz`.
   - Kèm 3 bảng chuẩn Better Auth: **`sessions`** (`id`, `user_id FK`, `token UNIQUE`, `expires_at`, `ip_address`, `user_agent`), **`accounts`** (`id`, `user_id FK`, `provider_id`, `account_id`, `password`), **`verifications`** (`id`, `identifier`, `value`, `expires_at` — lưu OTP 6 số).
2. **`organizations`**
   - `id uuid PK`, `requester_id uuid NOT NULL FK -> users(id)`, `reviewer_id uuid FK -> users(id)`, `name text NOT NULL`, `contact_email text NOT NULL`, `contact_phone text`, `description text`, `planned_event_summary jsonb` *(tách khỏi việc nhét text `[Lịch trình dự kiến]` vào `description` ở bản cũ!)*, `status text NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (IN ('PENDING_APPROVAL','APPROVED','REJECTED'))`, `rejection_reason text`, `submitted_at timestamptz NOT NULL`, `decided_at timestamptz`, `created_at timestamptz`, `updated_at timestamptz`.
   - **Partial Unique Index**: `ux_org_one_pending_per_requester ON organizations(requester_id) WHERE status = 'PENDING_APPROVAL'` (chặn gửi trùng hồ sơ chờ duyệt ngay tại DB).
3. **`organization_members`**
   - `id uuid PK`, `organization_id uuid NOT NULL FK -> organizations(id)`, `user_id uuid NOT NULL FK -> users(id)`, `role text NOT NULL CHECK (IN ('MANAGER','CHECK_IN_STAFF'))`, `active boolean NOT NULL DEFAULT true`, `joined_at timestamptz NOT NULL DEFAULT now()`.
   - **UNIQUE**: `(organization_id, user_id)`.
   - **Index**: `(organization_id, role, active)`.

#### Nhóm B — Sự kiện, Khu vé & Sơ đồ ghế
4. **`event_categories`**
   - `id uuid PK`, `name text NOT NULL`, `slug text NOT NULL UNIQUE`.
5. **`commission_rules`** *(khai báo trước `events` vì `events` tham chiếu)*
   - `id uuid PK`, `organization_id uuid NOT NULL FK -> organizations(id)`, `rate_percent numeric(7,4) NOT NULL`, `fixed_fee bigint NOT NULL`, `effective_from timestamptz NOT NULL`, `effective_to timestamptz NOT NULL`, `created_at timestamptz`, `updated_at timestamptz`.
   - **CHECK**: `rate_percent >= 0 AND rate_percent <= 100 AND fixed_fee >= 0 AND effective_from < effective_to`.
6. **`events`**
   - `id uuid PK`, `organization_id uuid NOT NULL FK -> organizations(id)`, `category_id uuid NOT NULL FK -> event_categories(id)`, `commission_rule_id uuid FK -> commission_rules(id)`, `title text NOT NULL`, `description text NOT NULL`, `venue_name text NOT NULL`, `venue_address text NOT NULL`, `cover_image_url text`, `cover_storage_path text`, `sale_start timestamptz NOT NULL`, `sale_end timestamptz NOT NULL`, `start_time timestamptz NOT NULL`, `end_time timestamptz NOT NULL`, `status text NOT NULL DEFAULT 'DRAFT' CHECK (IN ('DRAFT','PENDING_APPROVAL','REJECTED','PUBLISHED','CANCELLED'))`, `rejection_reason text`, `archived_at timestamptz`, `archived_by uuid FK -> users(id)`, `archive_reason text`, `version integer NOT NULL DEFAULT 1`, `created_at timestamptz`, `updated_at timestamptz`.
   - **CHECK**: `sale_start < sale_end AND sale_end <= start_time AND start_time < end_time`.
   - **Indexes**: `(status, start_time) WHERE archived_at IS NULL`, `(organization_id, status, start_time)`.
7. **`zones`**
   - `id uuid PK`, `event_id uuid NOT NULL FK -> events(id) ON DELETE CASCADE`, `name text NOT NULL`, `type text NOT NULL CHECK (IN ('SEATED','STANDING'))`, `price bigint NOT NULL CHECK (price >= 0)`, `capacity integer`, `held_quantity integer NOT NULL DEFAULT 0`, `sold_quantity integer NOT NULL DEFAULT 0`, `created_at timestamptz`, `updated_at timestamptz`.
   - **UNIQUE**: `(event_id, name)`.
   - **CHECK**: `(type = 'STANDING' AND capacity IS NOT NULL AND capacity > 0 AND held_quantity >= 0 AND sold_quantity >= 0 AND held_quantity + sold_quantity <= capacity) OR (type = 'SEATED' AND capacity IS NULL AND held_quantity = 0 AND sold_quantity = 0)`.
8. **`seats`**
   - `id uuid PK`, `zone_id uuid NOT NULL FK -> zones(id) ON DELETE CASCADE`, `row_name text NOT NULL`, `seat_number integer NOT NULL CHECK (seat_number > 0)`, `label text NOT NULL`, `status text NOT NULL DEFAULT 'AVAILABLE' CHECK (IN ('AVAILABLE','HELD','SOLD'))`, `created_at timestamptz`, `updated_at timestamptz`.
   - **UNIQUE**: `(zone_id, row_name, seat_number)`, `(zone_id, label)`.
   - **Index**: `(zone_id, status)`.

#### Nhóm C — Giữ chỗ, Khuyến mãi, Đơn hàng, Thanh toán & Vé
9. **`ticket_holds`**
   - `id uuid PK`, `user_id uuid NOT NULL FK -> users(id)`, `event_id uuid NOT NULL FK -> events(id)`, `status text NOT NULL DEFAULT 'ACTIVE' CHECK (IN ('ACTIVE','RELEASED','CONSUMED'))`, `expires_at timestamptz NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz`.
   - **CHECK**: `expires_at > created_at`.
   - **Partial Unique Index**: `ux_holds_one_active_per_user ON ticket_holds(user_id) WHERE status = 'ACTIVE'`.
   - **Index**: `(status, expires_at)`.
10. **`ticket_hold_items`**
    - `id uuid PK`, `hold_id uuid NOT NULL FK -> ticket_holds(id) ON DELETE CASCADE`, `zone_id uuid NOT NULL FK -> zones(id)`, `seat_id uuid FK -> seats(id)`, `quantity integer NOT NULL`, `unit_price bigint NOT NULL CHECK (unit_price >= 0)`.
    - **CHECK**: `(seat_id IS NOT NULL AND quantity = 1) OR (seat_id IS NULL AND quantity > 0)`.
    - **Partial Unique Index**: `ux_hold_items_seat ON ticket_hold_items(hold_id, seat_id) WHERE seat_id IS NOT NULL`.
11. **`coupons`**
    - `id uuid PK`, `organization_id uuid NOT NULL FK -> organizations(id)`, `code text NOT NULL`, `discount_type text NOT NULL CHECK (IN ('PERCENTAGE','FIXED_AMOUNT'))`, `percentage_value numeric(5,2)`, `fixed_amount bigint`, `max_discount_amount bigint`, `max_uses integer NOT NULL CHECK (max_uses > 0)`, `valid_from timestamptz NOT NULL`, `valid_to timestamptz NOT NULL`, `active boolean NOT NULL DEFAULT true`, `created_at timestamptz`, `updated_at timestamptz`.
    - **UNIQUE**: `(organization_id, code)`.
    - **CHECK**: `valid_from < valid_to AND (max_discount_amount IS NULL OR max_discount_amount >= 0) AND ((discount_type = 'PERCENTAGE' AND percentage_value > 0 AND percentage_value <= 30 AND fixed_amount IS NULL) OR (discount_type = 'FIXED_AMOUNT' AND fixed_amount > 0 AND percentage_value IS NULL))`.
12. **`orders`**
    - `id uuid PK`, `user_id uuid NOT NULL FK -> users(id)`, `event_id uuid NOT NULL FK -> events(id)`, `hold_id uuid NOT NULL UNIQUE FK -> ticket_holds(id)`, `coupon_id uuid FK -> coupons(id)`, `accepted_payment_id uuid` *(FK bổ sung sau `payments`)*, `order_code text NOT NULL UNIQUE`, `subtotal_amount bigint NOT NULL`, `discount_amount bigint NOT NULL DEFAULT 0`, `total_amount bigint NOT NULL`, `status text NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK (IN ('PENDING_PAYMENT','PAID','CANCELLED','EXPIRED'))`, `paid_at timestamptz`, `created_at timestamptz`, `updated_at timestamptz`.
    - **CHECK**: `subtotal_amount >= 0 AND discount_amount >= 0 AND total_amount >= 0 AND total_amount = subtotal_amount - discount_amount AND discount_amount * 10 <= subtotal_amount * 3` *(bảo toàn trần giảm giá 30% ngay ở tầng DB)*.
13. **`order_items`**
    - `id uuid PK`, `order_id uuid NOT NULL FK -> orders(id) ON DELETE CASCADE`, `zone_id uuid NOT NULL FK -> zones(id)`, `seat_id uuid FK -> seats(id)`, `quantity integer NOT NULL`, `unit_price bigint NOT NULL CHECK (unit_price >= 0)`, `zone_name_snapshot text NOT NULL`, `seat_label_snapshot text`.
    - **CHECK**: `(seat_id IS NOT NULL AND quantity = 1) OR (seat_id IS NULL AND quantity > 0)`.
    - **Partial Unique Index**: `ux_order_items_seat ON order_items(order_id, seat_id) WHERE seat_id IS NOT NULL`.
14. **`coupon_redemptions`**
    - `id uuid PK`, `coupon_id uuid NOT NULL FK -> coupons(id)`, `order_id uuid NOT NULL UNIQUE FK -> orders(id)`, `status text NOT NULL DEFAULT 'RESERVED' CHECK (IN ('RESERVED','CONSUMED','RELEASED'))`, `reserved_at timestamptz NOT NULL DEFAULT now()`, `expires_at timestamptz NOT NULL`, `consumed_at timestamptz`, `released_at timestamptz`.
    - **Index**: `(coupon_id, status)`.
15. **`payments`**
    - `id uuid PK`, `order_id uuid NOT NULL FK -> orders(id)`, `txn_ref text NOT NULL UNIQUE`, `payos_order_code bigint UNIQUE` *(sinh bằng sequence/random 52-bit dương, ánh xạ 1-1 trực tiếp thay vì cắt chuỗi hex)*, `provider text NOT NULL DEFAULT 'PAYOS' CHECK (IN ('PAYOS','MOCK'))`, `checkout_url text`, `amount bigint NOT NULL CHECK (amount > 0)`, `currency char(3) NOT NULL DEFAULT 'VND' CHECK (currency = 'VND')`, `status text NOT NULL DEFAULT 'PENDING' CHECK (IN ('PENDING','CAPTURED','FAILED','UNKNOWN'))`, `provider_reference text`, `captured_at timestamptz`, `created_at timestamptz`, `updated_at timestamptz`.
    - **Partial Unique Index**: `ux_payments_provider_ref ON payments(provider_reference) WHERE provider_reference IS NOT NULL`.
    - **Index**: `(order_id, status)`, `(status, created_at)`.
16. **`tickets`**
    - `id uuid PK`, `order_item_id uuid NOT NULL FK -> order_items(id)`, `seat_id uuid FK -> seats(id)`, `ticket_code text NOT NULL UNIQUE`, `paid_amount bigint NOT NULL CHECK (paid_amount >= 0)`, `status text NOT NULL DEFAULT 'ACTIVE' CHECK (IN ('ACTIVE','USED','REFUND_PENDING','REFUNDED','INVALIDATED'))`, `issued_at timestamptz NOT NULL DEFAULT now()`, `used_at timestamptz`.
    - **Partial Unique Index**: `ux_tickets_one_live_seat ON tickets(seat_id) WHERE seat_id IS NOT NULL AND status IN ('ACTIVE','USED','REFUND_PENDING')` *(bất biến chống phát hành 2 vé sống cho cùng 1 ghế)*.

#### Nhóm D — Soát vé, Hoàn tiền & Hủy sự kiện
17. **`check_in_logs`**
    - `id uuid PK`, `event_id uuid NOT NULL FK -> events(id)`, `ticket_id uuid FK -> tickets(id)`, `actor_id uuid NOT NULL FK -> users(id)`, `result text NOT NULL CHECK (IN ('SUCCESS','ALREADY_USED','INVALID_CODE','WRONG_EVENT','OUTSIDE_WINDOW','INACTIVE_TICKET'))`, `detail_code text NOT NULL`, `failure_reason text`, `scanned_at timestamptz NOT NULL DEFAULT now()`.
    - **Partial Unique Index**: `ux_checkin_one_success_per_ticket ON check_in_logs(ticket_id) WHERE result = 'SUCCESS' AND ticket_id IS NOT NULL` *(bất biến chống 2 thiết bị soát thành công cùng 1 vé)*.
18. **`refunds`**
    - `id uuid PK`, `order_id uuid NOT NULL FK -> orders(id)`, `payment_id uuid FK -> payments(id)`, `requester_id uuid FK -> users(id)`, `reviewer_id uuid FK -> users(id)`, `purpose text NOT NULL CHECK (IN ('CUSTOMER_REFUND','PAYMENT_COMPENSATION'))`, `reason_type text CHECK (IN ('CUSTOMER_REQUEST','EVENT_CANCELLATION'))`, `reason text`, `admin_note text`, `rejection_reason text`, `amount bigint NOT NULL CHECK (amount >= 0)`, `status text NOT NULL DEFAULT 'REQUESTED' CHECK (IN ('REQUESTED','APPROVED','PROCESSING','COMPLETED','REJECTED','RETRYABLE','NEEDS_RECONCILIATION'))`, `provider_reference text`, `decided_at timestamptz`, `processed_at timestamptz`, `created_at timestamptz`, `updated_at timestamptz`.
    - **Partial Unique Index**: `ux_refunds_one_compensation_per_payment ON refunds(payment_id) WHERE purpose = 'PAYMENT_COMPENSATION' AND status IN ('PROCESSING','NEEDS_RECONCILIATION','COMPLETED')`.
19. **`refund_tickets`**
    - `id uuid PK`, `refund_id uuid NOT NULL FK -> refunds(id) ON DELETE CASCADE`, `ticket_id uuid NOT NULL FK -> tickets(id)`, `is_open boolean NOT NULL DEFAULT true`, `created_at timestamptz NOT NULL DEFAULT now()`.
    - **UNIQUE**: `(refund_id, ticket_id)`.
    - **Partial Unique Index**: `ux_refund_tickets_one_open ON refund_tickets(ticket_id) WHERE is_open = true`.
20. **`refund_transfers`**
    - `id uuid PK`, `refund_id uuid NOT NULL FK -> refunds(id) ON DELETE CASCADE`, `attempt_no integer NOT NULL CHECK (attempt_no > 0)`, `status text NOT NULL DEFAULT 'PENDING' CHECK (IN ('PENDING','SUCCEEDED','FAILED','UNKNOWN'))`, `provider_reference text`, `failure_reason text`, `processed_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`.
    - **UNIQUE**: `(refund_id, attempt_no)`.
    - **Partial Unique Index**: `ux_refund_transfers_one_active ON refund_transfers(refund_id) WHERE status IN ('PENDING','UNKNOWN','SUCCEEDED')`.
21. **`event_cancellation_requests`**
    - `event_id uuid PK FK -> events(id)`, `requested_by uuid NOT NULL FK -> users(id)`, `reviewer_id uuid FK -> users(id)`, `reason text NOT NULL`, `status text NOT NULL DEFAULT 'PENDING' CHECK (IN ('PENDING','APPROVED','REJECTED'))`, `rejection_reason text`, `requested_at timestamptz NOT NULL DEFAULT now()`, `decided_at timestamptz`.

#### Nhóm E — Quyết toán, Chi trả & Hạ tầng gọn nhẹ
22. **`settlements`** *(Gói 3 giản lược — chốt & chi trả 1 bước)*
    - `id uuid PK`, `event_id uuid NOT NULL UNIQUE FK -> events(id)`, `gross_revenue bigint NOT NULL DEFAULT 0`, `total_refund bigint NOT NULL DEFAULT 0`, `total_commission bigint NOT NULL DEFAULT 0`, `net_payable bigint NOT NULL DEFAULT 0`, `status text NOT NULL DEFAULT 'DRAFT' CHECK (IN ('DRAFT','CONFIRMED','PAID'))`, `confirmed_at timestamptz`, `paid_at timestamptz`, `created_at timestamptz`, `updated_at timestamptz`.
    - **CHECK**: `gross_revenue >= 0 AND total_refund >= 0 AND total_commission >= 0 AND net_payable >= 0 AND total_refund <= gross_revenue AND total_commission <= gross_revenue - total_refund AND net_payable = gross_revenue - total_refund - total_commission`.
23. **`settlement_order_snapshots`**
    - `id uuid PK`, `settlement_id uuid NOT NULL FK -> settlements(id) ON DELETE CASCADE`, `order_id uuid NOT NULL FK -> orders(id)`, `gross_amount bigint NOT NULL`, `refund_amount bigint NOT NULL`, `commission_amount bigint NOT NULL`, `net_amount bigint NOT NULL`, `created_at timestamptz`.
    - **UNIQUE**: `(settlement_id, order_id)`.
    - **CHECK**: `gross_amount >= 0 AND refund_amount >= 0 AND commission_amount >= 0 AND net_amount = gross_amount - refund_amount - commission_amount`.
24. **`settlement_payouts`** *(Gói 3 giản lược — 1 lệnh chi trả mô phỏng toàn phần cho mỗi bảng kê)*
    - `id uuid PK`, `settlement_id uuid NOT NULL UNIQUE FK -> settlements(id)`, `amount bigint NOT NULL CHECK (amount > 0)`, `bank_name text NOT NULL`, `bank_account_number text NOT NULL`, `account_holder_name text NOT NULL`, `note text`, `status text NOT NULL DEFAULT 'SUCCEEDED' CHECK (IN ('SUCCEEDED','FAILED'))`, `provider_reference text`, `processed_at timestamptz NOT NULL DEFAULT now()`, `created_at timestamptz`.
25. **`audit_logs`** *(bảng append-only)*
    - `id bigserial PK`, `actor_id uuid FK -> users(id)`, `action text NOT NULL`, `entity_type text NOT NULL`, `entity_id uuid NOT NULL`, `metadata jsonb`, `created_at timestamptz NOT NULL DEFAULT now()`.
    - **Index**: `(entity_type, entity_id, created_at DESC)`, `(created_at DESC)`.
26. **`idempotency_keys`** *(thay thế 7 bảng receipt ở bản cũ)*
    - `scope text NOT NULL`, `actor_id uuid NOT NULL`, `key text NOT NULL`, `request_hash text NOT NULL`, `response_json jsonb NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, `expires_at timestamptz NOT NULL`.
    - **PK**: `(scope, actor_id, key)`.

*(Ghi chú: 22 bảng nghiệp vụ + 4 bảng quản lý phiên Better Auth = 26 bảng gọn sạch, không còn bất kỳ bảng trùng lặp hay tàn dư VNPAY nào.)*

### 2.4. Chiến lược Khóa đồng thời & Trigger tối thiểu trên PostgreSQL
Thay vì 93 SP và 25 trigger, chỉ đặt đúng **4 nhóm bảo vệ ở tầng Postgres** để chống lỗi đồng thời và bảo vệ bất biến tuyệt đối:
1. **Giữ chỗ (`createHold`)**: trong một `db.transaction()` với `pg_advisory_xact_lock(hashtext('hold-user:' || userId))`:
   - Kiểm tra & giải phóng luôn hold cũ đã quá hạn (`expires_at <= now()`) của chính user đó ngay inline.
   - Khóa `events` (`FOR SHARE`), rồi khóa các dòng `zones` và `seats` theo thứ tự `ORDER BY id ASC` (`FOR UPDATE`) để triệt tiêu deadlock.
   - Cập nhật `seats.status = 'HELD'` hoặc `zones.held_quantity += qty`; CHECK constraint của `zones` đảm bảo `held_quantity + sold_quantity <= capacity`.
2. **Soát vé (`scanTicket`)**: dùng `UPDATE tickets SET status = 'USED', used_at = now() WHERE id = $1 AND status = 'ACTIVE' RETURNING *` kết hợp partial unique index `ux_checkin_one_success_per_ticket` — đảm bảo 2 máy quét đồng thời chỉ 1 máy thành công.
3. **Bảo vệ dữ liệu nhạy cảm bằng 3 Trigger SQL nhỏ (migration thủ công)**:
   - `trg_audit_logs_append_only`: chặn `UPDATE`/`DELETE` trên `audit_logs`.
   - `trg_protect_last_manager`: chặn hạ quyền/vô hiệu hóa Manager hoạt động cuối cùng của một tổ chức.
   - `trg_protect_published_layout`: chặn sửa `zones.name`/`type`/`capacity` và thêm/xóa `seats` khi `events.status IN ('PUBLISHED','CANCELLED')`.
4. **Dữ liệu tham chiếu từ `.bacpac`**: không ETL mật khẩu PBKDF2 cũ hay PII thật; dùng `src/db/seed.ts` để nạp danh mục sự kiện (`Âm nhạc`, `Sân khấu & Nghệ thuật`, `Hội thảo & Workshop`, `Thể thao`, `Triển lãm`, `Khác`), 4 tài khoản demo tổng hợp (Admin, Manager, Check-in Staff, Buyer), 2 tổ chức, sự kiện mẫu có cả khu ghế ngồi + khu vé đứng và mã giảm giá để test/demo ngay lập tức.

---

## 3. Phân tích Chi tiết 11 Miền Nghiệp vụ

### 3.1. Danh tính, Xác thực & Phân quyền (`features/auth`)
- **Tài khoản**:
  - `username`: 3–100 ký tự, duy nhất (case-insensitive).
  - `email`: hợp lệ, ≤320 ký tự, chuẩn hóa lowercase, duy nhất.
  - `name` (họ tên): 2–200 ký tự; `phone` (tùy chọn): 8–30 ký tự chỉ gồm `[0-9+ ]`.
  - `password`: độ dài **12–256 ký tự** (không bắt buộc quy tắc ký tự đặc biệt phức tạp).
  - `status`: `ACTIVE` | `DISABLED`; `platform_role`: `CUSTOMER` | `ADMIN`.
- **Đăng nhập**:
  - Hỗ trợ nhập `email` HOẶC `username` vào 1 ô duy nhất.
  - Sai tài khoản hoặc sai mật khẩu trả thông báo đồng nhất (chống dò tài khoản). Tài khoản `DISABLED` trả lỗi tài khoản bị khóa.
  - Không chặn đăng nhập khi chưa xác minh email (nhưng **bắt buộc `emailVerified = true`** mới được giữ chỗ/mua vé).
  - Giới hạn tần suất: **5 lần sai / 15 phút** (Better Auth rate limiter).
- **OTP xác minh email & Quên mật khẩu**:
  - Mã **6 chữ số**, hiệu lực **5 phút**, thời gian chờ gửi lại **60 giây**, tối đa **5 lần nhập sai**.
  - Gửi OTP mới vô hiệu hóa mã cũ cùng mục đích (`VERIFY_EMAIL` hoặc `RESET_PASSWORD`).
  - Quên mật khẩu trả thông báo trung lập dù email có tồn tại hay không (chống enumeration).
  - Đặt lại mật khẩu thành công **thu hồi toàn bộ phiên đăng nhập hiện có** (`revokeOtherSessions`) và gửi mail qua Resend.
- **Ma trận 4 vai trò**:
  1. **Khách / Người mua (`CUSTOMER`)**: xem catalog, đăng ký/đăng nhập, giữ chỗ (cần verified email), thanh toán, xem đơn/vé QR, yêu cầu hoàn vé, gửi hồ sơ đăng ký làm ban tổ chức.
  2. **Quản lý tổ chức (`MANAGER` trên `organization_members`)**: mọi quyền Buyer + dashboard tổ chức, CRUD sự kiện/khu/ghế/ảnh bìa, gửi duyệt sự kiện, yêu cầu hủy sự kiện, quản lý mã giảm giá, quản lý thành viên, xem báo cáo & xuất CSV tổ chức, soát vé sự kiện của tổ chức.
  3. **Nhân viên soát vé (`CHECK_IN_STAFF` trên `organization_members`)**: mọi quyền Buyer + chọn sự kiện của tổ chức để quét QR/soát vé. **Không** được xem doanh thu hay sửa sự kiện.
  4. **Quản trị nền tảng (`ADMIN`)**: dashboard toàn sàn, duyệt/từ chối tổ chức, duyệt/từ chối/hủy sự kiện, duyệt/từ chối/retry hoàn vé, chính sách hoa hồng, quyết toán & chi trả, báo cáo toàn sàn, nhật ký hệ thống. *(Lưu ý: `ADMIN` không mặc định có quyền quét check-in nếu không phải thành viên active của tổ chức đó).*

### 3.2. Tổ chức & Thành viên (`features/organization`)
- **Đăng ký đối tác tổ chức**:
  - Người dùng `ACTIVE` gửi hồ sơ gồm: tên tổ chức (3–150), email liên hệ, SĐT tùy chọn (`^0\d{9}$`), mô tả (≤2.000), thông tin sự kiện dự kiến ban đầu (tên, ngày, giờ bắt đầu/kết thúc, địa điểm — lưu dạng JSON `planned_event_summary`).
  - Mỗi người chỉ được có **tối đa 1 hồ sơ ở trạng thái `PENDING_APPROVAL`** tại cùng thời điểm; sau khi bị `REJECTED` được gửi hồ sơ mới.
- **Admin thẩm định tổ chức**:
  - **Duyệt (`APPROVED`)**: trong 1 transaction: đổi trạng thái `APPROVED` + tạo chính sách hoa hồng ban đầu (mặc định **`rate_percent = 5.0%`**, **`fixed_fee = 10.000 VND`**, hiệu lực **từ hôm nay đến +10 năm**) + gán người nộp hồ sơ làm `MANAGER` (active) của tổ chức + ghi `audit_logs`.
  - **Từ chối (`REJECTED`)**: bắt buộc lý do **10–500 ký tự** + ghi `audit_logs`.
- **Quản lý thành viên & Đa tổ chức**:
  - `MANAGER` (active) hoặc `ADMIN` thêm thành viên theo `username` hoặc `email` (user phải `ACTIVE`), chọn vai trò `MANAGER` hoặc `CHECK_IN_STAFF`. Nếu user từng là thành viên bị vô hiệu hóa thì kích hoạt lại với vai trò mới.
  - **Bất biến Manager cuối cùng**: không được phép hạ cấp hoặc vô hiệu hóa `MANAGER` hoạt động cuối cùng của tổ chức (khóa ở cả service + trigger DB + vô hiệu hóa nút trên UI).
  - Một người có thể thuộc nhiều tổ chức → toàn bộ khu vực Organizer dùng **1 bộ chọn tổ chức thống nhất** trên thanh điều hướng, lưu vào URL/cookie để không bị nhảy về tổ chức đầu tiên khi chuyển trang.

### 3.3. Sự kiện, Khu vé, Sơ đồ ghế & Ảnh bìa (`features/event`)
- **Máy trạng thái sự kiện**:
  ```
  DRAFT ──(Submit)──▶ PENDING_APPROVAL ──(Admin Publish + CommissionRule)──▶ PUBLISHED ──(Cancel trước start_time)──▶ CANCELLED
    ▲                        │
    │                  (Admin Reject, lý do 10–500)
    └──────(Sửa lại)──── REJECTED
  ```
- **Chính sách Archive (Đã chốt)**:
  - `archived_at` độc lập với `status`, không xóa dữ liệu và không chuyển sang `CANCELLED`.
  - Khi sự kiện được archive: **ẩn khỏi danh mục công khai (UI-01)** và **chặn tạo hold/đơn mới**; tuy nhiên **vé hợp lệ (`ACTIVE`) đã bán vẫn check-in bình thường** khi sự kiện `PUBLISHED`, trong khung giờ check-in và nhân viên có quyền (danh sách chọn sự kiện soát vé UI-15 phải vẫn hiển thị các sự kiện này). Vé `CANCELLED` / `REFUNDED` / `INVALIDATED` / `USED` vẫn bị chặn.
- **Ràng buộc thời gian & văn bản**:
  - Bắt buộc: `sale_start < sale_end <= start_time < end_time` (UTC). Khi tạo mới: `sale_start > now`.
  - `title`: 5–200; `description`: 1–5.000; `venue_name`: 1–250; `venue_address`: 1–500.
- **Khu vé (`zones`) & Sinh sơ đồ ghế (`seats`)**:
  - `type` (`SEATED` | `STANDING`) cố định sau khi tạo; tên khu duy nhất trong sự kiện; `price >= 0` (VND nguyên).
  - `STANDING`: `capacity` từ `1` đến `10.000.000`, không giảm xuống thấp hơn `held_quantity + sold_quantity`.
  - `SEATED`: nhập `rows` (1..1.000) × `seatsPerRow` (1..1.000), tổng `rows * seatsPerRow <= 10.000`. Hệ thống tự sinh hàng theo hệ cơ số 26 (`A..Z, AA..AZ...`), ghế `1..N`, nhãn `A1, A2...`.
- **Khóa bố cục sau khi gửi duyệt / công khai**:
  - `PENDING_APPROVAL`: khóa toàn bộ chỉnh sửa sự kiện, khu/ghế và ảnh.
  - `PUBLISHED`: khóa bố cục khu/ghế (`name`, `type`, `capacity`, danh sách ghế) và khóa `commission_rule_id`. **Chỉ cho phép sửa**: `description`, ảnh bìa và **giá vé (`zones.price`)** cho các lượt mua mới (không ảnh hưởng hold/đơn đã tạo).
  - Xóa sự kiện thật chỉ cho phép ở `DRAFT` và chưa có hold/order nào.
- **Điều kiện Admin Publish sự kiện**:
  - Tổ chức `APPROVED`; sự kiện có ảnh bìa; có ≥1 khu vé; mọi khu `SEATED` có ≥1 ghế; `commission_rule_id` thuộc cùng tổ chức và phủ cả hai mốc `effective_from <= now < effective_to` **và** `effective_from <= start_time < effective_to`.
- **Ảnh bìa**: kiểm tra magic bytes thực tế (chỉ chấp nhận PNG, JPEG, WEBP), tối đa **5 MiB**, tối đa **12 triệu pixel**; lưu lên Supabase Storage bucket `event-images` và xóa file cũ khi thay ảnh mới.

### 3.4. Giữ chỗ & Tồn kho Đồng thời (`features/purchase`)
- **Điều kiện**: user `ACTIVE` + `emailVerified = true`; tổ chức `APPROVED`; sự kiện `PUBLISHED`, `archived_at IS NULL`, `sale_start <= now < sale_end`.
- **Giới hạn**: tổng số vé mỗi lượt từ **1 đến 8 vé** trong cùng 1 sự kiện (có thể kết hợp nhiều khu đứng + ghế ngồi). Thời hạn giữ chỗ: **10 phút** kể từ thời điểm tạo (không gia hạn khi tạo đơn).
- **1 Active Hold / Người dùng**:
  - Nếu người dùng đang có hold `ACTIVE` còn hạn (`expires_at > now`) → từ chối (`409 ACTIVE_HOLD_EXISTS`), điều hướng về trang checkout hoặc cho hủy hold cũ.
  - Nếu người dùng có hold `ACTIVE` đã quá hạn (`expires_at <= now`) → **tự động giải phóng inline** trong cùng transaction trước khi tạo hold mới.
- **Chụp giá & Giải phóng**:
  - `ticket_hold_items.unit_price` chụp giá từ `zones.price` tại thời điểm giữ chỗ.
  - Khi hết hạn (`EXPIRED`), người dùng hủy (`USER_CANCEL`), hoặc sự kiện bị hủy (`EVENT_CANCELLED`), giải phóng nguyên tử: trả `seats` về `AVAILABLE` / giảm `zones.held_quantity`, nhả `coupon_redemptions` (`RESERVED → RELEASED`), chuyển `orders` đang `PENDING_PAYMENT` sang `EXPIRED` hoặc `CANCELLED`, đổi hold sang `RELEASED`.
  - Kết hợp kiểm tra hết hạn inline (khi đọc/tạo hold/checkout) + Cron mỗi 1–5 phút gọi `/api/cron/expire-holds` (lô 50 hold).

### 3.5. Đơn hàng & Mã giảm giá (`features/purchase`)
- **Đơn hàng**:
  - Quan hệ **1-1 với Hold** (`hold_id UNIQUE`); gọi tạo đơn nhiều lần trên cùng hold sẽ trả về đúng đơn `PENDING_PAYMENT` hiện có.
  - Mã đơn: `ORD-` + 12 ký tự hex viết hoa (hoặc 32 hex như cũ, duy nhất).
  - Chụp `zone_name_snapshot`, `seat_label_snapshot`, `unit_price`, `subtotal_amount`, `discount_amount`, `total_amount`.
- **Mã giảm giá (`coupons`)**:
  - Thuộc phạm vi tổ chức; 2 loại: `PERCENTAGE` (`0 < value <= 30`) hoặc `FIXED_AMOUNT` (`value > 0`).
  - **Công thức giảm giá chính xác (làm tròn xuống `Math.floor`, trần 30%)**:
    - `cap30 = Math.floor((subtotal * 30) / 100)`
    - Nếu `PERCENTAGE`: `raw = Math.floor((subtotal * percentage_value) / 100)` → `base = Math.min(raw, cap30)`
    - Nếu `FIXED_AMOUNT`: `base = Math.min(fixed_amount, cap30)`
    - Nếu có `max_discount_amount`: `discount = Math.min(base, max_discount_amount)` ngược lại `discount = base`.
  - **Gợi ý mã ở Checkout**: chỉ liệt kê các mã của đúng tổ chức, đang `active = true`, `valid_from <= now < valid_to`, còn lượt (`COUNT(RESERVED + CONSUMED) < max_uses`), sắp xếp giảm dần theo số tiền giảm thực tế.
  - **Đặt chỗ lượt dùng**: áp dụng mã tạo dòng `coupon_redemptions (RESERVED)` khóa lượt cho đến `hold.expires_at`. Bỏ mã (`couponCode: null`) chuyển về `RELEASED`. Nếu đơn đang có `payment` ở trạng thái `PENDING` hoặc `UNKNOWN` → **khóa không cho đổi/xóa mã**.
  - **Quản trị coupon**: không giảm `max_uses` thấp hơn số lượt `RESERVED + CONSUMED`; chỉ xóa được mã chưa từng có redemption/order nào tham chiếu.
- **Đơn hàng miễn phí (`total_amount === 0`)**:
  - Hoàn tất tức thì không qua cổng thanh toán: đổi đơn → `PAID` (`accepted_payment_id = NULL`), hold → `CONSUMED`, coupon → `CONSUMED`, kho `HELD → SOLD`, phát hành vé (`paid_amount = 0`).

### 3.6. Thanh toán payOS & Chế độ Mock (`features/payment`)
- **Giao diện `PaymentGateway` có 2 adapter chọn qua `PAYMENT_PROVIDER=payos|mock`**:
  - **`payos`**: dùng `@payos/node` với tài khoản nhận do bạn cấu hình qua biến môi trường (`PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`).
  - **`mock`**: dùng khi dev/test/demo không cần chuyển khoản thật; điều hướng tới trang mô phỏng `/payments/mock/[txnRef]` có 2 nút *"Giả lập thanh toán thành công"* / *"Giả lập hủy/thất bại"* gọi cùng quy trình xác nhận như webhook thật.
- **Khởi tạo thanh toán**:
  - Nếu đơn đã có `payments` đang `PENDING`/`UNKNOWN`, tái sử dụng `checkout_url` cũ thay vì tạo giao dịch mới.
  - `payos_order_code`: số nguyên dương 52-bit duy nhất lưu thẳng ở cột `payments.payos_order_code` (gọn và an toàn hơn việc cắt 13 ký tự hex từ UUID ở bản cũ).
  - `expiredAt` gửi sang payOS khớp đúng thời điểm hết hạn của hold (`hold.expires_at`).
- **Xác nhận kết quả (3 nguồn, luôn idempotent)**:
  1. **Webhook (`POST /api/webhooks/payos`)**: xác minh chữ ký HMAC-SHA256 bằng SDK payOS. Sai chữ ký trả `400`; hợp lệ và `code === "00"` → đối chiếu `amount` và áp dụng `CAPTURED`.
  2. **Return / Cancel URL (`/api/payments/payos/return`, `/cancel`)**: **tuyệt đối không tin tham số query trên URL** (`status=PAID`); luôn gọi ngược API payOS kiểm tra trạng thái thực tế của `orderCode` rồi mới cập nhật DB và hiển thị kết quả (UI-05).
  3. **Cron đối soát (`/api/cron/reconcile-payments`)**: kiểm tra các payment `PENDING`/`UNKNOWN` quá 2 phút; nếu payOS báo không tìm thấy link sau 30 phút kể từ lúc tạo thì chuyển `FAILED`.
- **Giao dịch thu tiền thành công & Bồi hoàn thanh toán trễ/trùng**:
  - Trường hợp chuẩn (đơn `PENDING_PAYMENT`, hold `ACTIVE` còn hạn, sự kiện `PUBLISHED`): chuyển payment `CAPTURED`, kho `HELD → SOLD`, hold & coupon `CONSUMED`, đơn `PAID`, phát hành vé + gửi email xác nhận.
  - **Thanh toán trễ / trùng (`PAYMENT_COMPENSATION`)**: nếu tiền về khi đơn đã `EXPIRED`/`CANCELLED` hoặc đã `PAID` bởi giao dịch khác → **không trừ kho, không phát hành vé**, tự động tạo 1 bản ghi `refunds` (`purpose = 'PAYMENT_COMPENSATION'`, `status = 'PROCESSING'`) + `refund_transfers` lần 1 để hoàn trả lại tiền cho khách.

### 3.7. Vé điện tử & Mã QR Ký số (`features/purchase` & `lib/qr.ts`)
- **Mã vé**: `TC-` + 12 ký tự hex viết hoa duy nhất.
- **Phân bổ `paid_amount` từng vé khi có giảm giá (thuật toán Phần dư lớn nhất — Largest Remainder)**:
  - Với mỗi vé thứ $i$ có giá gốc $p_i$, tổng tiền hàng $S = \sum p_i$, tổng giảm giá $D$:
    - Giảm giá thực tế lý thuyết: $r_i = \frac{D \times p_i}{S}$
    - Phần nguyên: $b_i = \lfloor r_i \rfloor$, phần dư: $f_i = r_i - b_i$.
    - Số đồng lẻ còn lại $R = D - \sum b_i$ được cộng thêm `+1 VND` giảm giá cho $R$ vé có phần dư $f_i$ lớn nhất (hòa thì ưu tiên theo thứ tự `order_item_id`, thứ tự vé).
    - `paid_amount_i = p_i - final_discount_i`.
  - **Bất biến kiểm tra bắt buộc sau phát hành**: $\sum \text{tickets.paid\_amount} = \text{orders.total\_amount}$. Nhờ vậy khi khách hoàn từng vé lẻ, số tiền hoàn chính xác từng đồng.
- **Định dạng QR ký số**:
  - Payload JSON chuẩn hóa UTF-8 (thứ tự khóa cố định): `{"id":"<ticket-uuid>","name":"<tên sự kiện - khu/ghế (≤373 ký tự)>"}`.
  - Chữ ký: `HMAC-SHA256(payload, TICKET_QR_SECRET)` (secret ≥ 32 bytes), so sánh constant-time (`crypto.timingSafeEqual`).
  - Chuỗi QR: `base64url(payload) + "." + base64url(signature)` (≤ 4.096 ký tự).
  - Route `/api/tickets/[id]/qr?size=300` (100–1000px): kiểm tra đúng chủ vé (hoặc Admin) rồi render ảnh PNG bằng thư viện `qrcode`, header `Cache-Control: private, max-age=300`.

### 3.8. Soát vé / Check-in (`features/checkin`)
- **Cửa sổ check-in**: mở khi `events.status = 'PUBLISHED'` **VÀ** `start_time - 60 phút <= now < end_time` (UTC). Sự kiện `CANCELLED` không bao giờ mở. Sự kiện **đã archive nhưng vẫn `PUBLISHED`** vẫn mở check-in theo chính sách đã chốt.
- **Quyền**: user `ACTIVE` là `MANAGER` hoặc `CHECK_IN_STAFF` đang `active = true` của đúng tổ chức sở hữu sự kiện.
- **Đầu vào**: 3 cách trên cùng 1 màn hình Dark Mode: quét camera trực tiếp (`html5-qrcode`), chọn file ảnh chứa QR, hoặc nhập tay (tự phân biệt chuỗi chứa `.` là `qrContent`, ngược lại là `ticketCode`).
- **10 mã kết quả chi tiết** (cùng phản hồi âm thanh Web Audio API: `880Hz` thành công, `220Hz` thất bại):
  - `CHECKED_IN_SUCCESS` → đổi `ACTIVE → USED`, ghi `used_at`, lưu `check_in_logs (SUCCESS)`.
  - `ALREADY_CHECKED_IN` → trả thời điểm đã vào cửa lần đầu.
  - `INVALID_SIGNATURE`, `TICKET_NOT_FOUND`, `WRONG_EVENT` *(xóa tên khách & `ticket_id` để chống rò rỉ dữ liệu sự kiện khác)*, `EVENT_CANCELLED`, `OUTSIDE_WINDOW`, `TICKET_REFUND_PENDING`, `TICKET_REFUNDED`, `TICKET_INVALID_STATUS`.
- Lịch sử quét chỉ hiển thị: Thời gian, Kết quả, Khu/ghế, Nhân viên — **không bao giờ lộ chuỗi QR thô hay mã vé**.

### 3.9. Hoàn tiền & Hủy sự kiện (`features/refund`)
- **Yêu cầu hoàn vé của người mua**:
  - Thời hạn: chỉ cho phép khi `now < event.start_time`, đơn `PAID`, sự kiện `PUBLISHED`.
  - Chọn **1–8 vé** đang `ACTIVE` trong cùng 1 đơn (hỗ trợ hoàn một phần hoặc toàn bộ), chưa có yêu cầu hoàn đang mở; lý do **10–500 ký tự**.
  - Số tiền hoàn = `SUM(tickets.paid_amount)` của các vé đã chọn (không trừ phí; hỗ trợ cả vé 0đ).
  - Trạng thái vé chuyển ngay `ACTIVE → REFUND_PENDING` và đánh dấu `refund_tickets.is_open = true`.
- **Admin xử lý hoàn tiền**:
  - **Duyệt (`APPROVE`)**:
    - Nếu `amount === 0`: chuyển thẳng `COMPLETED`, vé → `REFUNDED`, mở khóa ghế/số lượng đứng ngay.
    - Nếu `amount > 0`: kiểm tra tổng tiền hoàn không vượt quá `payment.amount`, tạo `refund_transfers` lần 1 và gọi **SimulatedRefundGateway** (có thể cấu hình mô phỏng thành công/thất bại để test). Thành công → `COMPLETED`, vé → `REFUNDED`, trả ghế về `AVAILABLE` / giảm `sold_quantity`. Thất bại → `RETRYABLE` (giữ nguyên `REFUND_PENDING`, Admin bấm *"Thử chuyển tiền lại"* tạo lần thử tiếp theo).
  - **Từ chối (`REJECT`)**: bắt buộc lý do ≤1.000 ký tự → chuyển `REJECTED`, đóng `is_open = false`, trả vé về `ACTIVE` (hoặc `INVALIDATED` nếu sự kiện đã `CANCELLED`).
- **Hủy sự kiện**:
  - **2 luồng**: (1) Manager gửi đề xuất hủy (`PUBLISHED`, `now < start_time`, lý do 10–500) → Admin duyệt/từ chối; hoặc (2) Admin hủy trực tiếp.
  - Khi duyệt hủy: đổi sự kiện → `CANCELLED`, giải phóng toàn bộ hold `ACTIVE` + đơn `PENDING_PAYMENT` + coupon `RESERVED`; với từng đơn `PAID`, tự động duyệt các yêu cầu hoàn đang chờ và tạo yêu cầu hoàn `EVENT_CANCELLATION` cho toàn bộ vé `ACTIVE` còn lại (vé đã `USED` được ghi vào ngoại lệ `audit_logs` chứ không tự động hoàn).

### 3.10. Hoa hồng, Quyết toán & Chi trả (`features/finance` — Gói 3 giản lược theo Phương án 2)
- **Chính sách hoa hồng (`commission_rules`)**:
  - Mỗi tổ chức có chính sách hoa hồng mặc định được tạo khi Admin duyệt tổ chức (`5%` + `10.000đ`), và có thể thêm/sửa chính sách mới trên UI-22; chính sách đã gán cho sự kiện bị khóa không cho sửa/xóa.
  - **Công thức hoa hồng tính theo từng đơn hàng (`fixed_fee` là trên mỗi đơn, không phải trên mỗi vé)**:
    - `remaining = order_ticket_revenue - completed_customer_refund`
    - Nếu `remaining === 0` → `commission = 0` *(miễn phí cố định khi đơn miễn phí hoặc hoàn 100%)*.
    - Ngược lại: `commission = Math.min(remaining, Math.round(remaining * rate_percent / 100) + fixed_fee)` *(làm tròn nửa lên, không vượt quá `remaining`)*.
    - `net = remaining - commission`.
- **Quyết toán (`settlements` — rút gọn 1 bước chốt & 1 bước chi trả)**:
  - Trạng thái: `DRAFT` → `CONFIRMED` → `PAID` *(nếu `net_payable === 0` thì chốt chuyển thẳng `PAID`)*.
  - **Tính lại (`Recalculate`)**: chỉ ở `DRAFT`, dựng lại `settlement_order_snapshots` cho toàn bộ đơn `PAID` của sự kiện.
  - **3 điều kiện chặn chốt (`Confirm` blockers — rút gọn từ 8 blocker bản cũ)**:
    1. Sự kiện chưa kết thúc (`now < end_time`).
    2. Còn đơn `PENDING_PAYMENT` hoặc giao dịch `PENDING`/`UNKNOWN`.
    3. Còn yêu cầu hoàn tiền chưa xử lý xong (`status NOT IN ('COMPLETED', 'REJECTED')`).
  - **Chi trả (`settlement_payouts` — 1 lần toàn phần, mô phỏng)**: Admin nhập thông tin tài khoản nhận của ban tổ chức → tạo 1 bản ghi chi trả mô phỏng bằng đúng `net_payable`, chuyển bảng kê `CONFIRMED → PAID` và ghi `audit_logs` (không chia nhiều đợt chi trả một phần và không cần vòng lặp đối soát `UNKNOWN`).

### 3.11. Báo cáo, Dashboard, Xuất CSV & Nhật ký (`features/report`)
- **Dashboard**:
  - **Admin**: 4 thẻ hàng đợi cần xử lý (tổ chức chờ duyệt, sự kiện chờ duyệt, yêu cầu hoàn chờ duyệt, quyết toán nháp) + quy mô hệ thống + tài chính lũy kế + tài chính hôm nay + **biểu đồ cột SVG 7 ngày** (Doanh thu đỏ `#e50914` vs. Dòng tiền ròng đen `#111111`).
  - **Organizer**: 5 thẻ KPI bento (sự kiện, sự kiện chờ duyệt, đơn đã thanh toán, doanh thu lũy kế, dòng tiền ròng) + biểu đồ 7 ngày + 6 sự kiện gần nhất.
- **4 loại báo cáo & Phân biệt Cohort vs. Cash Flow**:
  1. `COHORT_REVENUE` *(mặc định)*: gom theo `order.paid_at ∈ [from, to)`, khấu trừ các khoản hoàn vé thành công trước `to` (dù hoàn sau ngày mua).
  2. `CASH_FLOW`: gom đúng dòng tiền thực ra/vào trong `[from, to)` (`payment.captured_at` cho tiền vào tách riêng vé/bồi hoàn; `refund.processed_at` cho tiền ra).
  3. `EVENT_SALES`: thống kê theo sự kiện có `end_time ∈ [from, to)` (số đơn, vé hợp lệ, vé hoàn, vé đã check-in, tài chính & trạng thái quyết toán).
  4. `SETTLEMENT_BALANCE`: theo dõi công nợ quyết toán (`net_payable`, `paid_amount`, `pending_amount`, `available_to_pay`).
- **Bảo vệ Xuất CSV**: thêm UTF-8 BOM + kết thúc dòng CRLF + bọc ngoặc kép mọi ô; nếu ký tự không phải khoảng trắng đầu tiên thuộc `= + - @ ＝ ＋ － ＠` hoặc có ký tự điều khiển dẫn đầu → chèn thêm ký tự Tab (`\t`) phía trước để vô hiệu hóa công thức Excel/Sheets.
- **Nhật ký hệ thống (`audit_logs`)**: chỉ ghi thêm (append-only trigger), lọc theo khoảng thời gian, hành động, loại đối tượng, tổ chức, sự kiện; chỉ xuất các trường metadata an toàn đã duyệt trước.

---

## 4. Đặc tả Giao diện UI/UX & Bản đồ 24 Màn hình

### 4.1. Hệ thống Thiết kế (Modern Flat Editorial — giữ nguyên 100%)
- **Thư viện UI**: Bootstrap 5.3 CSS + Font Awesome 6.4 CSS + Google Fonts (`Inter` 400–800, `JetBrains Mono` 500–600).
- **Bảng màu cốt lõi**:
  - Thương hiệu & CTA chính: `#e50914` (hover `#c70812`)
  - Mực chính & nút phụ tối: `#111111` / `#1e1e1e`
  - Nền công khai: `#ffffff` · Nền portal/buyer: `#f8f8f8` · Nền bảng/footer: `#fafafa` / `#f2f2f2` · Viền: `#e0e0e0`
  - Thanh đếm ngược giữ vé: nền `#111111`, chữ `#ffffff`, đồng hồ `#ff4a53`
  - Dark Mode riêng cho Cổng soát vé (UI-16): nền `#111111`, panel `#191919`, camera `#080808`, viền `#333333`
  - Trạng thái: Thành công (`#f0fdf4` / `#15803d`), Chờ/Cảnh báo (`#fffbeb` / `#b45309`), Lỗi/Hủy (`#fef2f2` / `#b91c1c`), Trung tính (`#f2f2f2` / `#4b5563`)
  - Sơ đồ ghế: Trống (`#fff` viền `#e0e0e0`), VIP (viền `#e50914` chữ `#e50914`), Đang chọn (nền `#111` chữ `#fff`, VIP chọn nền `#e50914`), Đang giữ (`#fff4d6` viền `#dfca8b`), Đã bán (`#f2f2f2` gạch ngang `#999`).
- **Hình khối & Kích thước**:
  - `border-radius: 0` trên toàn bộ nút, ô nhập, thẻ, bảng, huy hiệu, modal (chỉ giữ tròn ở avatar, chấm slide hero và badge số thông báo).
  - Không đổ bóng (trừ dropdown tìm kiếm và focus ring đỏ `3px`).
  - Mọi control tương tác (`btn`, `form-control`, phân trang, ô ghế) có **`min-height: 44px`** (ô ghế `44×44px`).
  - Số tiền, đồng hồ, bảng số liệu bật `font-variant-numeric: tabular-nums`.
- **Gộp 12 file CSS cũ → 3 file CSS sạch**:
  1. `src/styles/tokens.css` — biến màu, font, reset phẳng `0px`, nút/control 44px, trạng thái badge, quy tắc `@media print` & `prefers-reduced-motion`.
  2. `src/styles/layout.css` — 4 bộ khung layout (Public/Buyer header + live search + footer, Auth minimal card, Organizer/Admin sidebar `224px` sticky, Scanner Dark bar, Error pages).
  3. `src/styles/features.css` — Hero carousel, event cards, sơ đồ ghế + hold timer, e-ticket pass, biểu đồ 7 ngày, bảng tài chính, scanner. *(Bỏ hoàn toàn 2 file chết `main.css` và `admin-refunds.css`.)*

### 4.2. Bản đồ 24 Màn hình (URL cũ → Route Next.js App Router)

| Mã | Màn hình | URL cũ (Legacy) | Route Next.js mới | Shell / Quyền |
|---|---|---|---|---|
| **UI-01** | Khám phá & tìm kiếm sự kiện | `/`, `/home` | `/` | Public |
| **UI-02** | Chi tiết sự kiện & chọn khu/ghế giữ chỗ | `/event-detail`, `/select-tickets` | `/events/[id]` | Public (giữ chỗ: Buyer verified) |
| **UI-03** | Đăng nhập, Đăng ký, OTP, Quên/Đặt lại MK | `/auth/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | Auth Minimal |
| **UI-04** | Checkout, chọn mã giảm giá & thanh toán | `/checkout` | `/checkout` | Public/Buyer |
| **UI-05** | Kết quả thanh toán | `/api/payments/payos/return` | `/payments/result` | Public/Buyer |
| **UI-06** | Đơn hàng của tôi & Chi tiết đơn | `/me/orders`, `/orders/{id}` | `/me/orders`, `/me/orders/[id]` | Public/Buyer |
| **UI-07** | Vé điện tử của tôi & Chi tiết QR | `/me/tickets`, `/tickets/{id}` | `/me/tickets`, `/me/tickets/[id]` | Public/Buyer |
| **UI-08** | Gửi yêu cầu hoàn & Theo dõi hoàn vé | `/refund-requests`, `/my-refunds` | `/me/refunds`, `/me/refunds/new` | Public/Buyer |
| **UI-09** | Đăng ký mở ban tổ chức | `/organizer-request`, `/organizer/request` | `/organizer-request` | Auth Minimal (Logged-in) |
| **UI-10** | Tổng quan tổ chức & bộ chọn tổ chức | `/organizer/dashboard` | `/organizer` | Organizer (`MANAGER`) |
| **UI-11** | Nhân sự & phân quyền tổ chức | `/organizer/members` | `/organizer/members` | Organizer (`MANAGER`) |
| **UI-12** | Danh sách sự kiện nội bộ của tổ chức | `/organizer/events`, `/events/manage` | `/organizer/events` | Organizer (`MANAGER`) |
| **UI-13** | Tạo/sửa sự kiện, khu/ghế & ảnh bìa | `/organizer/events/new`, `/event-editor` | `/organizer/events/new`, `/organizer/events/[id]` | Organizer (`MANAGER`) |
| **UI-14** | Quản lý mã khuyến mãi | `/organizer/coupons` | `/organizer/coupons` | Organizer (`MANAGER`) |
| **UI-15** | Chọn sự kiện soát vé | `/check-ins`, `/organizer/checkin-select` | `/check-in` | Organizer/Staff |
| **UI-16** | Cổng soát vé QR (Camera / Ảnh / Nhập tay) | `/check-ins/scanner?eventId=...` | `/check-in/[eventId]` | Scanner Dark (Staff/Manager) |
| **UI-17** | Báo cáo tổ chức & Xuất CSV | `/finance/reports`, `/organizer/reports` | `/organizer/reports` | Organizer (`MANAGER`) |
| **UI-18** | Tổng quan hệ thống Admin | `/finance/overview`, `/admin/dashboard` | `/admin` | Admin |
| **UI-19** | Thẩm định hồ sơ ban tổ chức | `/admin/orgs/approval`, `/admin/organizations` | `/admin/organizations` | Admin |
| **UI-20** | Thẩm định & hủy sự kiện | `/admin/events/approval`, `/events/cancellation` | `/admin/events`, `/organizer/cancellations`, `/admin/cancellations` | Admin / Organizer |
| **UI-21** | Hàng đợi & duyệt hoàn tiền | `/admin/refund-requests`, `/admin/refund-requests/{id}` | `/admin/refunds`, `/admin/refunds/[id]` | Admin |
| **UI-22** | Chính sách hoa hồng, Quyết toán & Chi trả | `/finance/commission`, `/finance/settlements` | `/admin/commission`, `/admin/settlements` | Admin |
| **UI-23** | Báo cáo toàn sàn & Nhật ký hệ thống | `/finance/reports`, `/finance/audit` | `/admin/reports`, `/admin/audit` | Admin |
| **UI-24** | Hồ sơ cá nhân & Danh sách tổ chức | `/profile` | `/me/profile` | Public/Buyer |

### 4.3. 15 Lỗi UX & Bảo mật ở Bản cũ Được Sửa trong Bản Mới
1. **Sửa lỗi rớt `?eventId=` khi vào Scanner**: dùng dynamic route `/check-in/[eventId]` thay vì redirect đánh rơi query string.
2. **Triệt tiêu hoàn toàn XSS `innerHTML`** ở thanh tìm kiếm live search và form đăng ký đối tác (nhờ JSX auto-escape của React).
3. **Đồng bộ Bộ chọn Tổ chức (Org Switcher)**: đặt duy nhất 1 component ở `OrganizerLayout`, lưu cookie `tc_org_id` để không bị reset khi chuyển giữa Dashboard / Sự kiện / Thành viên / Coupon / Báo cáo.
4. **Tách thanh điều hướng Organizer riêng**: bỏ thanh tìm kiếm sự kiện công khai khỏi trang quản trị tổ chức (giống Admin navbar), thống nhất hiển thị footer.
5. **Thống nhất URL duy nhất**: bỏ toàn bộ route alias trùng lặp (`/organizer-request` vs `/organizer/request`, `/events/manage` vs `/organizer/events`, ...).
6. **Sửa menu dropdown cho `CHECK_IN_STAFF`**: hiển thị đúng mục *"Soát vé sự kiện"* (bản cũ lỗi EL `organizationRole` vs `organizationRole()`).
7. **Sửa chuông thông báo Admin**: đồng bộ trạng thái bảng duyệt tổ chức khi duyệt từ chuông (hoặc điều hướng thẳng mở modal cấu hình hoa hồng thay vì gửi body rỗng).
8. **Bổ sung thanh tab Buyer trên trang Hoàn vé (`/me/refunds`)** và sửa chính tả tiêu đề `"TicketCenter"` → `"TicketsCenter"`.
9. **Sửa lỗi đồng bộ `pageSize`** giữa input ẩn (`6`) và JS (`20/50/100`) trên danh sách hoàn tiền Admin.
10. **Thống nhất 1 component Modal phẳng** (truy cập bàn phím tốt) thay cho hỗn hợp Bootstrap modal + `<dialog>` + `window.confirm()`.
11. **Thống nhất hiển thị múi giờ `Asia/Ho_Chi_Minh`** ở mọi bộ lọc báo cáo/hoa hồng/nhật ký (quy đổi tự động sang UTC khi truy vấn DB), không bắt người dùng tự đổi giờ UTC bằng tay.
12. **Bổ sung Sửa & Xóa mã khuyến mãi** (khi chưa có lượt dùng) trên UI-14 mà bản cũ bỏ dở.
13. **Sửa lỗi đường dẫn tương đối `../assets/`** ở trang Scanner và lỗi biến CSS `var(--gray)` không tồn tại ở `organizer-ui.css`.
14. **Sửa HTML/A11y không hợp lệ**: chỉ 1 thẻ `<h1>` mỗi trang, không đặt `<div>` bọc `<li>` trong `<ul>`.
15. **Sửa khóa cache QR** bỏ sót tham số `size` và tự đồng bộ `POST /logout` duy nhất (không cho `GET` logout).

---

## 5. Tổ chức Mã nguồn & Quy ước Code Ngắn gọn

```text
TicketsCenter/
├── SPEC.md                          # Đặc tả sản phẩm & thiết kế DB (file này)
├── docker-compose.yml               # PostgreSQL 16 local cho dev & integration test
├── drizzle.config.ts                # Cấu hình Drizzle Kit (migrations)
├── next.config.ts                   # Cấu hình Next.js + remotePatterns ảnh Supabase
├── src/
│   ├── app/                         # Chỉ chứa Routing, Layouts, Pages mỏng & Route Handlers
│   │   ├── layout.tsx               # Root layout: Bootstrap 5.3 + FA 6.4 + Inter/JetBrains Mono + CSS
│   │   ├── (public)/                # Shell công khai & người mua (/, /events/[id], /checkout, /me/*)
│   │   ├── (auth)/                  # Shell tối giản (/login, /register, /verify-email, /forgot-password, /reset-password, /organizer-request)
│   │   ├── (organizer)/             # Shell ban tổ chức (/organizer/*, /check-in)
│   │   ├── (admin)/                 # Shell quản trị (/admin/*)
│   │   ├── (scanner)/               # Shell Dark Mode toàn màn hình (/check-in/[eventId])
│   │   └── api/                     # Chỉ 5 nhóm Route Handlers kỹ thuật (auth, webhooks/payos, tickets/[id]/qr, reports/export, cron/*, health)
│   ├── components/                  # UI components dùng chung (shells, status-pill, pagination, modal, chart-7d)
│   ├── db/
│   │   ├── index.ts                 # Drizzle client + Postgres pool
│   │   ├── schema/                  # 26 bảng chia gọn 7 file (auth, organization, event, purchase, fulfillment, finance, system)
│   │   └── seed.ts                  # Nạp danh mục + 4 vai trò + sự kiện mẫu
│   ├── features/                    # Logic nghiệp vụ theo miền (service + actions + validators + components riêng)
│   │   ├── auth/
│   │   ├── organization/
│   │   ├── event/
│   │   ├── purchase/                # Hold, Order, Coupon, Ticket
│   │   ├── payment/                 # payOS + Mock adapter
│   │   ├── checkin/
│   │   ├── refund/                  # Refund + Event Cancellation
│   │   ├── finance/                 # Commission + Settlement + Payout
│   │   └── report/                  # Dashboard + 4 Reports + CSV + Audit
│   ├── lib/                         # Hạ tầng thuần không phụ thuộc UI
│   │   ├── env.ts                   # Zod kiểm tra biến môi trường
│   │   ├── auth.ts                  # Cấu hình Better Auth (Drizzle + username + emailOTP)
│   │   ├── auth-client.ts           # Client hooks Better Auth
│   │   ├── money.ts                 # Định dạng VND, tính giảm giá 30%, phân bổ paid_amount, hoa hồng
│   │   ├── qr.ts                    # Ký & xác minh HMAC-SHA256 QR vé
│   │   ├── csv.ts                   # Xuất CSV chống formula injection
│   │   ├── payos.ts                 # Adapter payOS / Mock
│   │   ├── email.ts                 # Resend / Console dev fallback
│   │   └── __tests__/               # Unit tests Vitest cho toàn bộ hàm toán học/bảo mật
│   └── styles/                      # 3 file CSS hợp nhất giữ nguyên ngoại hình Modern Flat Editorial
│       ├── tokens.css
│       ├── layout.css
│       └── features.css
└── .github/workflows/ci-cd.yml      # CI (Lint + Typecheck + Postgres Test + Build) & CD (Migrate + Vercel Deploy + Healthcheck)
```

**Nguyên tắc viết code ngắn gọn**:
- Mỗi **Page (`page.tsx`)** chỉ đọc dữ liệu qua `features/<domain>/queries.ts` và truyền xuống component; không viết SQL rải rác trong UI.
- Mọi **Server Action** tuân thủ khung 4 bước ngắn: (1) kiểm tra phiên & quyền, (2) validate input bằng **Zod**, (3) gọi `service.ts` trong transaction nếu cần, (4) `revalidatePath` + trả `{ ok: true, data } | { ok: false, error }`.
- Công thức tiền tệ, giảm giá, phân bổ vé, hoa hồng, CSV và QR tách thành **hàm thuần trong `src/lib/`** để unit test chạy dưới 1 giây không cần DB.

---

## 6. Chiến lược Kiểm thử & Triển khai Miễn phí (\$0/tháng)

### 6.1. Kiểm thử vừa đủ, đúng chỗ
1. **Unit test (`Vitest`)**: kiểm tra toàn bộ luật thuần (giảm giá trần 30% + `max_discount_amount`, phân bổ `paid_amount` largest-remainder luôn khớp `SUM == total`, hoa hồng theo đơn miễn phí khi hoàn 100%, ký/giải mã QR HMAC constant-time, chống CSV formula injection, cửa sổ check-in `start_time - 60m`).
2. **Integration test trên PostgreSQL thật (Docker `postgres:16-alpine`)**: kiểm tra các kịch bản tranh chấp đồng thời (`Promise.all`):
   - 2 người cùng giữ 1 ghế cuối → chỉ 1 người thành công, 1 người nhận xung đột.
   - 2 thiết bị cùng check-in 1 vé → chỉ 1 `CHECKED_IN_SUCCESS`, 1 `ALREADY_CHECKED_IN`.
   - Thanh toán trễ sau khi hold hết hạn → không cấp vé, sinh `PAYMENT_COMPENSATION`.
   - Hạ quyền Manager cuối cùng → bị chặn.
3. **Playwright E2E Smoke (6 luồng chính)**:
   - Đăng ký + xác minh OTP (lấy mã từ console/DB test) + đăng nhập.
   - Tạo sự kiện (ghế + đứng) → Admin duyệt → Hiển thị ở catalog.
   - Chọn ghế/vé đứng → Áp mã giảm giá → Thanh toán Mock → Nhận vé & mở QR.
   - Nhân viên soát vé nhập mã/quét QR → Thành công lần 1, báo trùng lần 2.
   - Người mua yêu cầu hoàn vé → Admin duyệt → Vé chuyển `REFUNDED`, ghế mở lại.
   - Admin chốt quyết toán & xuất báo cáo CSV.
4. **CI/CD tự động (GitHub Actions — `.github/workflows/ci-cd.yml`)**:
   - **Stage 1 — CI (`verify`, chạy trên mọi push & PR)**: `pnpm lint` → `pnpm typecheck` → `pnpm test` → đẩy schema Drizzle + `triggers.sql` lên container **PostgreSQL 16** thực ngay trong runner → `pnpm build`.
   - **Stage 2 — Preview Deploy (`deploy-preview`, chạy trên PR khi đã khai báo secrets Vercel)**: build & deploy bản xem trước lên Vercel Preview, trả về URL preview trực tiếp.
   - **Stage 3 — Production CD (`deploy-production`, chạy khi push vào `main` hoặc kích hoạt thủ công `workflow_dispatch`)**:
     1. Chạy `pnpm db:migrate` (Drizzle migrations) + áp dụng `src/db/triggers.sql` (idempotent) lên Supabase PostgreSQL.
     2. Chạy `vercel pull --environment=production` → `vercel build --prod` → `vercel deploy --prebuilt --prod` để đẩy bản build đã kiểm chứng lên Vercel Hobby.
     3. Gọi `curl -f <deployed-url>/api/health` kiểm tra ứng dụng sống và kết nối DB thành công.

### 6.2. Triển khai miễn phí (\$0/tháng — Chỉ mở khi test & demo)
1. **Supabase Free**: tạo 1 project Postgres (lưu ý: Supabase Free tự pause sau 7 ngày không truy cập — trước buổi demo 5 phút vào dashboard bấm *Restore* là sống lại ngay, không mất dữ liệu) + tạo bucket Storage `event-images` (Public).
2. **Vercel Hobby**: tạo project trống hoặc liên kết repo GitHub, khai báo biến môi trường từ `.env.example`. *(Lưu ý giới hạn Vercel Hobby: Cron chỉ chạy tối đa 1 lần/ngày — vì vậy hết hạn giữ chỗ 10 phút được xử lý **inline ngay khi đọc/tạo hold/checkout**, còn Vercel Cron `/api/cron/expire-holds` chỉ chạy dọn dẹp hàng ngày ở `0 3 * * *`)*
3. **GitHub Actions Secrets (để bật CD tự động)**:
   - `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` (lấy từ Vercel Account Settings & `.vercel/project.json` sau 1 lần chạy `vercel link`).
   - `DATABASE_URL` (chuỗi Direct Connection của Supabase dùng cho bước migrate trong CD).
   - Khi chưa khai báo secrets, workflow vẫn chạy đầy đủ CI xanh và tự động bỏ qua bước CD mà không báo lỗi.
4. **Resend Free**: gửi OTP/xác nhận đơn (khi dev local để trống `RESEND_API_KEY` sẽ in OTP ra terminal).
5. **payOS**: điền `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` của tài khoản nhận mới và cấu hình Webhook URL `https://<domain-vercel>/api/webhooks/payos`. Nếu demo không muốn quét chuyển khoản thật, đổi `PAYMENT_PROVIDER=mock`.

---

## 7. Phạm vi Tính năng Đã Chốt (Phương án 2 — 24/24 Màn hình)

> **Quyết định đã chốt**: Triển khai theo **Phương án 2** — giữ đủ **24/24 màn hình** giống hoàn toàn bản cũ, trong đó **Gói 1 + Gói 2 triển khai đầy đủ** và **Gói 3 (Hoa hồng, Quyết toán, Audit) triển khai bản giản lược**.

| Gói | Màn hình & Nghiệp vụ | Mức triển khai đã chốt |
|---|---|---|
| **Phase 1 — Gói Core (15 màn hình)** | UI-01→07 (Catalog, Event detail + Hold ghế/đứng, Auth/OTP, Checkout + Coupon + payOS/Mock, My Orders, My Tickets + QR), UI-09→13 (Org Request, Org Dashboard, Members, Events + Zone/Seat Editor), UI-15→16 (Check-in Select + Dark QR Scanner), UI-18→20 (Admin Dashboard, Org Approval, Event Approval), UI-24 (Profile) | **Đầy đủ 100%** (bao gồm concurrency locks, sơ đồ ghế, đếm ngược 10 phút, payOS + Mock, QR HMAC, Dark Scanner) |
| **Phase 2 — Vận hành & Báo cáo (5 màn hình)** | UI-14 (CRUD Coupon đủ Thêm/Sửa/Xóa/Bật-Tắt), UI-08 & UI-21 (Hoàn vé người mua + Admin duyệt/từ chối/chuyển tiền mô phỏng), Hủy sự kiện (UI-20 phụ — batch tạo hoàn tiền gọn), UI-17 & UI-23A (Báo cáo doanh thu/bán vé + Xuất CSV an toàn) | **Đầy đủ** (lược bỏ tầng lease/reconciliation cổng hoàn tiền phức tạp vì hoàn tiền là mô phỏng) |
| **Phase 3 — Tài chính & Audit (4 màn hình)** | UI-22 (Chính sách hoa hồng + Quyết toán + Chi trả mô phỏng), UI-23B (Nhật ký hệ thống `audit_logs`) | **Bản giản lược**: giữ đủ giao diện & bảng kê snapshot, rút gọn còn 3 blocker chốt quyết toán và 1 bước chi trả mô phỏng toàn phần |
