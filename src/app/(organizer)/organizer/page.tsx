import type { Metadata } from "next";
import Link from "next/link";
import { RevenueChart7d } from "@/components/RevenueChart7d";
import { StatusPill } from "@/components/StatusPill";
import { getOrganizerDashboardData } from "@/features/dashboard/queries";
import { getOrganizerContext } from "@/features/organization/queries";
import { formatCurrencyVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tổng quan tổ chức",
};

export default async function OrganizerDashboardPage() {
  const { activeOrg } = await getOrganizerContext();
  const data = await getOrganizerDashboardData(activeOrg.organizationId);

  return (
    <div>
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4 pb-3 border-bottom">
        <div>
          <h1 className="tc-section-title mb-2">Tổng quan – {activeOrg.organizationName}</h1>
          <p className="small text-secondary mb-0">
            Theo dõi nhanh hiệu suất bán vé, dòng tiền ròng (Gross trừ hoàn tiền hoàn tất) và sự
            kiện gần đây theo múi giờ Việt Nam (UTC+7).
          </p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link
            href="/check-in"
            className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
          >
            <i className="fa-solid fa-qrcode me-2" aria-hidden="true" />
            Soát vé
          </Link>
          <Link
            href="/organizer/events/new"
            className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
          >
            <i className="fa-solid fa-plus me-2" aria-hidden="true" />
            Tạo sự kiện mới
          </Link>
        </div>
      </div>

      {/* 5 Bento KPI cards */}
      <div className="row g-3 mb-4">
        <div className="col-6 col-lg">
          <div className="tc-panel h-100 p-3">
            <div className="small text-secondary text-uppercase fw-bold mb-1" style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}>
              Tổng sự kiện
            </div>
            <div className="h3 fw-bold mb-0 tc-tabular">
              {data.kpis.totalEvents.toLocaleString("vi-VN")}
            </div>
          </div>
        </div>
        <div className="col-6 col-lg">
          <div className="tc-panel h-100 p-3">
            <div className="small text-secondary text-uppercase fw-bold mb-1" style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}>
              Chờ duyệt
            </div>
            <div className="h3 fw-bold mb-0 tc-tabular">
              {data.kpis.pendingEvents.toLocaleString("vi-VN")}
            </div>
          </div>
        </div>
        <div className="col-6 col-lg">
          <div className="tc-panel h-100 p-3">
            <div className="small text-secondary text-uppercase fw-bold mb-1" style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}>
              Đơn đã thanh toán
            </div>
            <div className="h3 fw-bold mb-0 tc-tabular">
              {data.kpis.paidOrdersCount.toLocaleString("vi-VN")}
            </div>
          </div>
        </div>
        <div className="col-6 col-lg">
          <div className="tc-panel tc-panel-accent h-100 p-3">
            <div className="small text-secondary text-uppercase fw-bold mb-1" style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}>
              Doanh thu lũy kế
            </div>
            <div className="h4 fw-bold mb-0 tc-tabular text-danger">
              {formatCurrencyVnd(data.kpis.grossRevenue)}
            </div>
          </div>
        </div>
        <div className="col-12 col-lg">
          <div className="tc-panel h-100 p-3">
            <div className="small text-secondary text-uppercase fw-bold mb-1" style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}>
              Dòng tiền ròng lũy kế
            </div>
            <div className="h4 fw-bold mb-0 tc-tabular">
              {formatCurrencyVnd(data.kpis.netCashflow)}
            </div>
            {data.kpis.completedRefunds > 0 ? (
              <div className="small text-secondary tc-tabular mt-1">
                Đã hoàn: {formatCurrencyVnd(data.kpis.completedRefunds)}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* 7-day Revenue Chart */}
      <div className="mb-4">
        <RevenueChart7d
          data={data.dailySeries7d}
          title="Doanh thu & dòng tiền ròng 7 ngày gần nhất (VN)"
        />
        <details className="mt-2 tc-panel py-2 px-3">
          <summary className="small fw-semibold" style={{ cursor: "pointer" }}>
            Xem bảng số liệu chi tiết 7 ngày
          </summary>
          <div className="table-responsive mt-3">
            <table className="table table-sm align-middle mb-0 tc-tabular">
              <thead className="table-light">
                <tr>
                  <th scope="col">Ngày (VN)</th>
                  <th scope="col" className="text-end">
                    Tổng thu (Gross)
                  </th>
                  <th scope="col" className="text-end">
                    Hoàn tiền hoàn tất
                  </th>
                  <th scope="col" className="text-end">
                    Thực nhận (Net)
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.dailySeries7d.map((point) => (
                  <tr key={point.dateKey}>
                    <td>{point.label}</td>
                    <td className="text-end">{formatCurrencyVnd(point.gross)}</td>
                    <td className="text-end text-secondary">{formatCurrencyVnd(point.refunds)}</td>
                    <td className="text-end fw-semibold">{formatCurrencyVnd(point.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>

      {/* Recent 6 Events */}
      <section className="tc-panel p-0">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 p-4 border-bottom">
          <h2 className="h6 fw-bold mb-0">6 sự kiện cập nhật gần nhất</h2>
          <Link
            href="/organizer/events"
            className="small fw-bold text-danger text-decoration-none"
          >
            Xem tất cả sự kiện →
          </Link>
        </div>

        {data.recentEvents.length === 0 ? (
          <div className="p-5 text-center text-secondary">
            <p className="mb-3">Tổ chức chưa có sự kiện nào.</p>
            <Link
              href="/organizer/events/new"
              className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
            >
              <i className="fa-solid fa-plus me-2" aria-hidden="true" />
              Tạo sự kiện đầu tiên
            </Link>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th scope="col">Tên sự kiện</th>
                  <th scope="col">Bắt đầu (VN)</th>
                  <th scope="col" className="text-end">
                    Đã bán / Sức chứa
                  </th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col" className="text-end">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.recentEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      <div className="fw-bold">{ev.title}</div>
                      <div className="small text-secondary">
                        {ev.categoryName} · {ev.venueName}
                      </div>
                    </td>
                    <td className="small tc-tabular text-nowrap">
                      {formatVnDateTime(ev.startTime)}
                    </td>
                    <td className="text-end small tc-tabular">
                      {ev.soldCount.toLocaleString("vi-VN")} /{" "}
                      {ev.totalCapacity.toLocaleString("vi-VN")}
                    </td>
                    <td>
                      <div className="d-flex flex-wrap gap-1 align-items-center">
                        <StatusPill status={ev.status} />
                        {ev.archivedAt ? <StatusPill status="ARCHIVED" /> : null}
                      </div>
                    </td>
                    <td className="text-end">
                      <div className="d-inline-flex gap-2">
                        <Link
                          href={`/organizer/events/${ev.id}`}
                          className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center"
                        >
                          Biên tập
                        </Link>
                        {ev.status === "PUBLISHED" ? (
                          <Link
                            href={`/check-in/${ev.id}`}
                            className={`btn btn-sm px-3 d-inline-flex align-items-center ${
                              ev.windowOpen ? "btn-tc-primary" : "btn-tc-dark"
                            }`}
                          >
                            <i className="fa-solid fa-qrcode me-1" aria-hidden="true" />
                            Soát vé
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
