import Link from "next/link";

export function PublicFooter() {
  return (
    <footer className="tc-footer tc-no-print">
      <div className="container">
        <div className="row g-4 pb-4 border-bottom">
          <div className="col-lg-5">
            <div className="tc-brand fs-5 mb-2">TicketsCenter</div>
            <p className="mb-0">
              Nền tảng phân phối và quản lý vé sự kiện trực tuyến: khám phá sự kiện, giữ chỗ,
              thanh toán payOS, vé điện tử QR và soát vé tại cổng.
            </p>
          </div>
          <div className="col-6 col-lg-3">
            <h2 className="h6 text-uppercase fw-bold text-dark mb-3">Khách hàng</h2>
            <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
              <li><Link href="/" className="text-decoration-none text-secondary">Khám phá sự kiện</Link></li>
              <li><Link href="/me/orders" className="text-decoration-none text-secondary">Đơn hàng của tôi</Link></li>
              <li><Link href="/me/tickets" className="text-decoration-none text-secondary">Vé điện tử</Link></li>
              <li><Link href="/me/refunds" className="text-decoration-none text-secondary">Hoàn vé</Link></li>
            </ul>
          </div>
          <div className="col-6 col-lg-4">
            <h2 className="h6 text-uppercase fw-bold text-dark mb-3">Tổ chức & Quản trị</h2>
            <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
              <li><Link href="/organizer-request" className="text-decoration-none text-secondary">Đăng ký mở ban tổ chức</Link></li>
              <li><Link href="/organizer" className="text-decoration-none text-secondary">Cổng ban tổ chức</Link></li>
              <li><Link href="/admin" className="text-decoration-none text-secondary">Quản trị nền tảng</Link></li>
            </ul>
          </div>
        </div>
        <div className="pt-3 d-flex flex-wrap justify-content-between gap-2 small">
          <span>© 2026 TicketsCenter.</span>
          <span>Next.js App Router · PostgreSQL · Better Auth · payOS</span>
        </div>
      </div>
    </footer>
  );
}
