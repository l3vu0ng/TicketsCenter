import Link from "next/link";

export default function HomePage() {
  return (
    <section className="container py-5">
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
        <div>
          <p className="text-uppercase small fw-bold text-secondary mb-1">TicketsCenter</p>
          <h1 className="tc-section-title mb-0">Khám phá sự kiện</h1>
        </div>
        <div className="d-flex gap-2">
          <Link href="/organizer" className="btn btn-tc-outline px-3 d-inline-flex align-items-center">
            Cổng ban tổ chức
          </Link>
          <Link href="/admin" className="btn btn-tc-dark px-3 d-inline-flex align-items-center">
            Quản trị hệ thống
          </Link>
        </div>
      </div>

      <div className="tc-panel tc-panel-accent">
        <div className="d-flex align-items-center gap-2 mb-2">
          <span className="tc-pill tc-pill-success">Khung dự án đã sẵn sàng</span>
          <span className="tc-pill">Modern Flat Editorial</span>
        </div>
        <h2 className="h5 fw-bold mt-2">Sẵn sàng triển khai từ SPEC.md</h2>
        <p className="text-secondary mb-3">
          Cấu trúc Next.js App Router, lược đồ PostgreSQL 26 bảng (Drizzle ORM), Better Auth,
          các hàm tài chính/QR/CSV đã có unit test và 4 bộ khung giao diện (Public, Auth,
          Organizer, Admin + Scanner Dark) đã được thiết lập.
        </p>
        <div className="d-flex flex-wrap gap-2">
          <Link href="/login" className="btn btn-tc-primary px-4 d-inline-flex align-items-center">
            Trang đăng nhập (UI-03)
          </Link>
          <Link href="/check-in/demo" className="btn btn-tc-outline px-4 d-inline-flex align-items-center">
            Xem khung Scanner Dark (UI-16)
          </Link>
        </div>
      </div>
    </section>
  );
}
