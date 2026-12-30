# TicketsCenter — Hướng dẫn & Quy ước dự án (AGENTS.md)

## 1. Nguồn chân lý & Phạm vi
- **[SPEC.md](./SPEC.md)** là tài liệu đặc tả chuẩn cho kiến trúc, CSDL và nghiệp vụ.
- Phạm vi đã chốt: **Phương án 2** — đủ **24/24 màn hình**, trong đó **Phase 1 (15 màn hình Core)** và **Phase 2 (5 màn hình Vận hành & Báo cáo)** triển khai đầy đủ, còn **Phase 3 (4 màn hình Hoa hồng/Quyết toán/Audit)** triển khai bản giản lược.
- Repo legacy tại `E:\Projects\TicketCenter` và dữ liệu gốc `E:\Databases\newestdata.bacpac` chỉ dùng ở chế độ **chỉ-đọc** để đối chiếu UI/nghiệp vụ/dữ liệu mẫu. **Tuyệt đối không chỉnh sửa** repo cũ.

## 2. Stack & Ràng buộc kiến trúc
- **Framework**: Next.js 15 (App Router, TypeScript strict) — ưu tiên **Server Components + Server Actions**.
- **Ranh giới API**: không mở REST API công khai; chỉ giữ các Route Handler kỹ thuật (`auth`, `webhooks/payos`, `tickets/[id]/qr`, `reports/export`, `cron/*`, `health`).
- **Cơ sở dữ liệu**: PostgreSQL 16 (Supabase Free / Docker local) + Drizzle ORM.
  - 22 bảng nghiệp vụ + 4 bảng Better Auth trong `src/db/schema/`.
  - 3 trigger bất biến tối thiểu trong `src/db/triggers.sql` (áp dụng sau `db:push` / migrate).
- **Xác thực & Email**: Better Auth (đăng nhập email hoặc username, mật khẩu ≥12 ký tự, xác minh/khôi phục bằng OTP 6 số) + Gmail SMTP qua Nodemailer (để trống `SMTP_USER` / `SMTP_PASS` ở dev để in OTP ra console).
- **Thanh toán**: payOS + Mock Payment Adapter (`PAYMENT_PROVIDER=mock`).
- **Giao diện**: Modern Flat Editorial (`#ffffff` / `#e50914` / `#111111`, bo góc `0px`, control cao `44px`, Dark Mode riêng cho màn hình Scanner), Bootstrap 5.3 + Font Awesome 6.4 + 3 file CSS (`src/styles/tokens.css`, `layout.css`, `features.css`).
- **Triển khai mục tiêu**: \$0/tháng trên Supabase Free + Vercel Hobby + GitHub Actions CI/CD (`.github/workflows/ci-cd.yml`).

## 3. Tổ chức mã nguồn & Quy ước code ngắn gọn
- `src/app/`: chỉ chứa routing, layout, page mỏng (đọc dữ liệu qua `src/features/<domain>/queries.ts`) và Route Handlers kỹ thuật. **Không viết truy vấn SQL trực tiếp trong page/component.**
- `src/features/<domain>/`: gom toàn bộ logic theo miền (`queries.ts`, `service.ts`, `actions.ts`, `validators.ts` và UI component riêng của miền).
- **Khung chuẩn Server Action** (4 bước):
  1. Kiểm tra phiên đăng nhập và quyền (vai trò hệ thống / thành viên tổ chức).
  2. Validate đầu vào bằng **Zod**.
  3. Gọi `service.ts` (dùng DB transaction cho các thao tác nhiều bước hoặc có tranh chấp đồng thời).
  4. `revalidatePath` và trả về kết quả thống nhất `{ ok: true, data } | { ok: false, error }`.
- **Hàm thuần không phụ thuộc DB** (định dạng VND, tính giảm giá trần 30%, phân bổ `paid_amount` largest-remainder, hoa hồng theo đơn, ký/xác minh QR HMAC-SHA256, chống CSV formula injection) đặt trong `src/lib/` kèm unit test Vitest.

## 4. Bất biến nghiệp vụ bắt buộc giữ
- **Tồn kho & Giữ chỗ**: khóa chống bán trùng ghế, tối đa 1 active hold/user; hết hạn hold 10 phút phải được giải phóng **inline** khi đọc/tạo hold/checkout (Vercel Hobby chỉ cho cron 1 lần/ngày).
- **Chính sách Archive**: ẩn khỏi catalog công khai và chặn bán mới, **không vô hiệu** vé đã bán (vé hợp lệ vẫn check-in được nếu sự kiện `PUBLISHED`, trong cửa sổ `start_time - 60 phút` và nhân viên đúng quyền).
- **Tính toàn vẹn dữ liệu**: `audit_logs` chỉ ghi thêm (append-only); không xóa hoặc hạ quyền `MANAGER` hoạt động cuối cùng của tổ chức; không thêm/xóa/đổi cấu trúc zone hoặc ghế sau khi sự kiện đã `PUBLISHED` hoặc `CANCELLED`.

## 5. Kiểm chứng & Bảo mật
- Trước khi kết thúc mỗi thay đổi có ý nghĩa, chạy đầy đủ: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` (và test tích hợp Postgres / Playwright khi đụng DB hoặc luồng nghiệp vụ chính).
- Không commit `.env`, secret hoặc thông tin kết nối thật; mọi biến môi trường mới phải khai báo đồng bộ trong `.env.example` và `src/lib/env.ts`.
