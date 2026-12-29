export default function PortalLoading() {
  return (
    <div aria-busy="true" aria-label="Đang tải dữ liệu quản lý">
      <div className="tc-page-header">
        <div className="tc-skeleton" style={{ height: 30, width: 240 }} />
        <div className="tc-skeleton" style={{ height: 44, width: 150 }} />
      </div>
      <div className="row g-3 mb-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="col-sm-6 col-xl-3">
            <div className="tc-panel d-flex flex-column gap-2">
              <div className="tc-skeleton" style={{ height: 14, width: 110 }} />
              <div className="tc-skeleton" style={{ height: 28, width: 90 }} />
            </div>
          </div>
        ))}
      </div>
      <div className="tc-panel d-flex flex-column gap-3">
        <div className="tc-skeleton" style={{ height: 22, width: 180 }} />
        <div className="tc-skeleton" style={{ height: 180, width: "100%" }} />
      </div>
    </div>
  );
}
