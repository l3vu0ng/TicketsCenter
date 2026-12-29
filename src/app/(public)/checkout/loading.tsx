export default function CheckoutLoading() {
  return (
    <section className="container py-4 py-md-5" aria-busy="true" aria-label="Đang tải trang thanh toán">
      <div className="tc-skeleton mb-3" style={{ height: 16, width: 220 }} />
      <div className="tc-skeleton mb-4" style={{ height: 34, width: 280 }} />
      <div className="row g-4">
        <div className="col-lg-7">
          <div className="tc-panel d-flex flex-column gap-3">
            <div className="tc-skeleton" style={{ height: 28, width: 180 }} />
            <div className="tc-skeleton" style={{ height: 120, width: "100%" }} />
          </div>
        </div>
        <div className="col-lg-5">
          <div className="tc-panel d-flex flex-column gap-3">
            <div className="tc-skeleton" style={{ height: 24, width: 160 }} />
            <div className="tc-skeleton" style={{ height: 44, width: "100%" }} />
            <div className="tc-skeleton" style={{ height: 96, width: "100%" }} />
            <div className="tc-skeleton" style={{ height: 48, width: "100%" }} />
          </div>
        </div>
      </div>
    </section>
  );
}
