# TicketsCenter (Next.js Rewrite)

Bản viết lại gọn nhẹ, dễ bảo trì và triển khai miễn phí (\$0/tháng) của nền tảng bán vé sự kiện **TicketsCenter**, giữ nguyên giao diện Modern Flat Editorial (Bootstrap 5.3 + Font Awesome 6.4) và toàn bộ 24 màn hình theo **Phương án 2** (Gói 1 + Gói 2 đầy đủ, Gói 3 Hoa hồng/Quyết toán/Audit giản lược).

Xem đặc tả chi tiết nghiệp vụ, thiết kế lại CSDL PostgreSQL và lộ trình triển khai tại [SPEC.md](./SPEC.md).

## Công nghệ
- **Next.js 15 (App Router, TypeScript strict)** — Server Components + Server Actions
- **PostgreSQL 16 (Supabase Free / Docker local)** + **Drizzle ORM**
- **Better Auth** (Email/Username + OTP 6 số + mật khẩu ≥12 ký tự) + **Resend Free**
- **payOS** + **Mock Payment Adapter** (bật qua `PAYMENT_PROVIDER=mock`)
- **Bootstrap 5.3** + **Font Awesome 6.4** + **3 file CSS hợp nhất**

## Chạy local

```bash
cp .env.example .env
docker compose up -d
pnpm install
pnpm db:push
psql "$DATABASE_URL" -f src/db/triggers.sql
pnpm db:seed
pnpm dev
```

## Kiểm thử

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## CI/CD tự động (GitHub Actions → Supabase + Vercel Hobby)

Pipeline nằm tại `.github/workflows/ci-cd.yml`:
1. **CI (`verify`)**: chạy `lint`, `typecheck`, push schema + `triggers.sql` + `seed` trên PostgreSQL 16 service container, `vitest run` và `next build`.
2. **Preview CD (`deploy-preview`)**: tự động deploy bản xem trước cho mọi Pull Request.
3. **Production CD (`deploy-production`)**: chạy khi push vào `main` hoặc bấm **Run workflow** thủ công (`workflow_dispatch`) — tự động áp dụng schema/triggers lên Supabase, deploy bản build lên Vercel Hobby và gọi `/api/health` xác nhận.

### Cấu hình 4 GitHub Repository Secrets để bật CD
1. Chạy `npx vercel link` một lần tại local để lấy `orgId` và `projectId` trong `.vercel/project.json`.
2. Vào **GitHub Repo → Settings → Secrets and variables → Actions** thêm:
   - `VERCEL_TOKEN`: tạo tại Vercel Account Settings → Tokens.
   - `VERCEL_ORG_ID`: từ `.vercel/project.json`.
   - `VERCEL_PROJECT_ID`: từ `.vercel/project.json`.
   - `DATABASE_URL`: chuỗi kết nối trực tiếp (Direct Connection) của Supabase PostgreSQL.
3. Khai báo các biến runtime khác (`.env.example`) trực tiếp trong **Vercel Project → Settings → Environment Variables**.
