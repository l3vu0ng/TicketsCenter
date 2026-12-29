export default function OrganizerPublicLoading() {
  return (
    <section className="container py-4 py-md-5" aria-busy="true" aria-label="Đang tải hồ sơ ban tổ chức">
      <div className="tc-skeleton mb-4" style={{ height: 18, width: 220 }} />
      <div className="tc-panel mb-5 d-flex flex-column gap-3">
        <div className="tc-skeleton" style={{ height: 22, width: 180 }} />
        <div className="tc-skeleton" style={{ height: 34, width: "55%" }} />
        <div className="tc-skeleton" style={{ height: 18, width: "75%" }} />
      </div>
      <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-4">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div key={idx} className="col">
            <div className="tc-skeleton" style={{ height: 280, width: "100%" }} />
          </div>
        ))}
      </div>
    </section>
  );
}
