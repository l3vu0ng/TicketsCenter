export default function EventDetailLoading() {
  return (
    <section className="container py-4 py-md-5" aria-busy="true" aria-label="Đang tải chi tiết sự kiện">
      <div className="tc-skeleton mb-3" style={{ height: 16, width: 240 }} />
      <div className="row g-4 mb-5">
        <div className="col-lg-7">
          <div className="tc-skeleton" style={{ aspectRatio: "16 / 9", width: "100%" }} />
        </div>
        <div className="col-lg-5 d-flex flex-column gap-3">
          <div className="tc-skeleton" style={{ height: 24, width: 140 }} />
          <div className="tc-skeleton" style={{ height: 38, width: "92%" }} />
          <div className="tc-skeleton" style={{ height: 18, width: "75%" }} />
          <div className="tc-skeleton" style={{ height: 18, width: "65%" }} />
          <div className="tc-skeleton mt-auto" style={{ height: 48, width: "100%" }} />
        </div>
      </div>
      <div className="row g-4">
        <div className="col-lg-8">
          <div className="tc-panel">
            <div className="tc-skeleton mb-3" style={{ height: 38, width: "100%" }} />
            <div className="tc-skeleton" style={{ height: 220, width: "100%" }} />
          </div>
        </div>
        <div className="col-lg-4">
          <div className="tc-panel">
            <div className="tc-skeleton mb-3" style={{ height: 24, width: 140 }} />
            <div className="tc-skeleton mb-3" style={{ height: 80, width: "100%" }} />
            <div className="tc-skeleton" style={{ height: 44, width: "100%" }} />
          </div>
        </div>
      </div>
    </section>
  );
}
