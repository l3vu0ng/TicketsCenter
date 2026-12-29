import Link from "next/link";

export function PublicFooter() {
  return (
    <footer className="tc-footer tc-no-print">
      <div className="container">
        <div className="row g-4 pb-4 border-bottom">
          <div className="col-lg-5">
            <div className="tc-brand h6 mb-3 lh-sm" style={{ fontSize: "1rem" }}>
              TicketsCenter
            </div>
            <p className="mb-3">
              Đặt vé sự kiện trực tuyến, nhận vé điện tử QR tức thì và soát vé nhanh tại cổng.
            </p>
            <p className="small mb-1">
              <i className="fa-solid fa-rotate-left me-2" aria-hidden="true" />
              Hoàn vé trực tuyến trước giờ diễn ra sự kiện.
            </p>
            <p className="small mb-0">
              <i className="fa-regular fa-envelope me-2" aria-hidden="true" />
              Hỗ trợ khách hàng:{" "}
              <a
                href="mailto:hotro@ticketscenter.vn"
                className="text-dark fw-semibold text-decoration-underline"
              >
                hotro@ticketscenter.vn
              </a>
            </p>
          </div>
          <div className="col-6 col-lg-3">
            <h2 className="h6 text-uppercase fw-bold text-dark mb-3">Khách hàng</h2>
            <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
              <li>
                <Link href="/" className="text-decoration-none text-secondary">
                  Khám phá sự kiện
                </Link>
              </li>
              <li>
                <Link href="/me/orders" className="text-decoration-none text-secondary">
                  Đơn hàng của tôi
                </Link>
              </li>
              <li>
                <Link href="/me/tickets" className="text-decoration-none text-secondary">
                  Vé điện tử
                </Link>
              </li>
              <li>
                <Link href="/me/refunds" className="text-decoration-none text-secondary">
                  Hoàn vé
                </Link>
              </li>
            </ul>
          </div>
          <div className="col-6 col-lg-4">
            <h2 className="h6 text-uppercase fw-bold text-dark mb-3">Dành cho đối tác</h2>
            <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
              <li>
                <Link href="/organizer-request" className="text-decoration-none text-secondary">
                  Đăng ký mở ban tổ chức
                </Link>
              </li>
              <li>
                <Link href="/organizer" className="text-decoration-none text-secondary">
                  Cổng ban tổ chức
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="pt-3 d-flex flex-wrap justify-content-between gap-2 small">
          <span>© 2026 TicketsCenter.</span>
          <span>Thanh toán an toàn · Hỗ trợ: hotro@ticketscenter.vn</span>
        </div>
      </div>
    </footer>
  );
}
