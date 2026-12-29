export default function PublicLoading() {
  return (
    <section className="container py-4" aria-busy="true" aria-label="Đang tải nội dung">
      <div className="tc-skeleton mb-4" style={{ height: 320, width: "100%" }} />
      <div className="tc-skeleton mb-4" style={{ height: 32, width: 220 }} />
      <div className="d-flex gap-2 mb-4 overflow-hidden">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="tc-skeleton" style={{ height: 44, width: 108, flexShrink: 0 }} />
        ))}
      </div>
      <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="col">
            <div className="bg-white border" style={{ borderColor: "var(--gray-border)" }}>
              <div className="tc-skeleton" style={{ aspectRatio: "16 / 9", width: "100%" }} />
              <div className="p-3 d-flex flex-column gap-2">
                <div className="tc-skeleton" style={{ height: 20, width: "85%" }} />
                <div className="tc-skeleton" style={{ height: 14, width: "55%" }} />
                <div className="tc-skeleton" style={{ height: 14, width: "70%" }} />
                <div className="pt-3 mt-2 border-top d-flex justify-content-between">
                  <div className="tc-skeleton" style={{ height: 18, width: 110 }} />
                  <div className="tc-skeleton" style={{ height: 18, width: 24 }} />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
