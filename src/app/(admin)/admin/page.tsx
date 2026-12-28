import type { Metadata } from "next";
import Link from "next/link";
import { RevenueChart7d } from "@/components/RevenueChart7d";
import { getAdminDashboardData } from "@/features/dashboard/queries";
import { formatCurrencyVnd } from "@/lib/money";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tổng quan hệ thống",
};

export default async function AdminDashboardPage() {
  await requireAdmin({ redirectOnFail: true });
  const data = await getAdminDashboardData();

  const queueCards = [
    {
      href: "/admin/organizations",
      label: "Tổ chức chờ duyệt",
      count: data.queues.pendingOrganizations,
      icon: "fa-building",
    },
    {
      href: "/admin/events",
      label: "Sự kiện chờ duyệt",
      count: data.queues.pendingEvents,
      icon: "fa-calendar-check",
    },
    {
      href: "/admin/refunds",
      label: "Hoàn tiền chờ xử lý",
      count: data.queues.pendingRefunds,
      icon: "fa-rotate-left",
    },
    {
      href: "/admin/settlements",
      label: "Quyết toán nháp",
      count: data.queues.draftSettlements,
      icon: "fa-scale-balanced",
    },
  ];

  return (
    <div>
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4 pb-3 border-bottom">
        <div>
          <h1 className="tc-section-title mb-2">Tổng quan hệ thống</h1>
          <p className="small text-secondary mb-0">
            Theo dõi 4 hàng đợi cần xử lý, quy mô toàn sàn và dòng tiền theo múi giờ Việt Nam (ngày
            hôm nay: <strong className="tc-tabular">{data.today.vnDateLabel}</strong>).
          </p>
        </div>
        <Link
          href="/admin/settlements"
          className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
        >
          Xem bảng kê quyết toán →
        </Link>
      </div>

      {/* 4 Urgent Action Queue Cards */}
      <section aria-label="Hàng đợi cần xử lý" className="mb-4">
        <div className="row g-3">
          {queueCards.map((q) => {
            const hasPending = q.count > 0;
            return (
              <div key={q.href} className="col-sm-6 col-xl-3">
                <Link
                  href={q.href}
                  className={`tc-panel d-block text-decoration-none text-dark h-100 p-3 ${
                    hasPending ? "tc-panel-accent" : ""
                  }`}
                >
                  <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <span
                      className="small text-secondary text-uppercase fw-bold"
                      style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}
                    >
                      <i className={`fa-solid ${q.icon} me-2`} aria-hidden="true" />
                      {q.label}
                    </span>
                    {hasPending ? (
                      <span className="tc-pill tc-pill-red tc-tabular">{q.count}</span>
                    ) : (
                      <span className="tc-pill tc-tabular">0</span>
                    )}
                  </div>
                  <div
                    className={`h2 fw-bold mb-1 tc-tabular ${
                      hasPending ? "text-danger" : "text-dark"
                    }`}
                  >
                    {q.count.toLocaleString("vi-VN")}
                  </div>
                  <div className="small fw-semibold text-secondary">Mở hàng đợi →</div>
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* Platform Scale Counts */}
      <section aria-label="Quy mô nền tảng" className="mb-4">
        <div className="row g-3">
          <div className="col-6 col-lg-3">
            <div className="tc-panel h-100 p-3">
              <div
                className="small text-secondary text-uppercase fw-bold mb-1"
                style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}
              >
                Người dùng
              </div>
              <div className="h3 fw-bold mb-0 tc-tabular">
                {data.scale.totalUsers.toLocaleString("vi-VN")}
              </div>
            </div>
          </div>
          <div className="col-6 col-lg-3">
            <div className="tc-panel h-100 p-3">
              <div
                className="small text-secondary text-uppercase fw-bold mb-1"
                style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}
              >
                Tổ chức đã duyệt
              </div>
              <div className="h3 fw-bold mb-0 tc-tabular">
                {data.scale.approvedOrganizations.toLocaleString("vi-VN")}
              </div>
            </div>
          </div>
          <div className="col-6 col-lg-3">
            <div className="tc-panel h-100 p-3">
              <div
                className="small text-secondary text-uppercase fw-bold mb-1"
                style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}
              >
                Sự kiện công khai
              </div>
              <div className="h3 fw-bold mb-0 tc-tabular">
                {data.scale.publishedEvents.toLocaleString("vi-VN")}
              </div>
            </div>
          </div>
          <div className="col-6 col-lg-3">
            <div className="tc-panel h-100 p-3">
              <div
                className="small text-secondary text-uppercase fw-bold mb-1"
                style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}
              >
                Vé hợp lệ / Đã dùng
              </div>
              <div className="h3 fw-bold mb-0 tc-tabular">
                {(data.scale.activeTickets + data.scale.usedTickets).toLocaleString("vi-VN")}
              </div>
              <div className="small text-secondary tc-tabular mt-1">
                {data.scale.activeTickets.toLocaleString("vi-VN")} hoạt động ·{" "}
                {data.scale.usedTickets.toLocaleString("vi-VN")} đã dùng
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Cumulative & Today Finance */}
      <section aria-label="Tài chính toàn sàn" className="mb-4">
        <div className="row g-3">
          <div className="col-lg-6">
            <div className="tc-panel tc-panel-accent h-100">
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h2 className="h6 fw-bold mb-0">Lũy kế toàn sàn</h2>
                <span className="small text-secondary tc-tabular">
                  {data.cumulative.paidOrdersCount.toLocaleString("vi-VN")} đơn đã thanh toán
                </span>
              </div>
              <dl className="row g-2 mb-0 tc-tabular">
                <dt className="col-6 text-secondary fw-normal small">Tổng thu (Gross)</dt>
                <dd className="col-6 text-end fw-bold text-danger mb-0">
                  {formatCurrencyVnd(data.cumulative.grossRevenue)}
                </dd>
                <dt className="col-6 text-secondary fw-normal small">Hoàn tiền hoàn tất</dt>
                <dd className="col-6 text-end mb-0">
                  {formatCurrencyVnd(data.cumulative.completedRefunds)}
                </dd>
                <dt className="col-6 fw-bold small pt-2 border-top">Dòng tiền ròng (Net)</dt>
                <dd className="col-6 text-end fw-bold h5 mb-0 pt-2 border-top">
                  {formatCurrencyVnd(data.cumulative.netCashflow)}
                </dd>
              </dl>
            </div>
          </div>
          <div className="col-lg-6">
            <div className="tc-panel h-100">
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h2 className="h6 fw-bold mb-0">
                  Hôm nay (<span className="tc-tabular">{data.today.vnDateLabel}</span> · VN)
                </h2>
                <span className="small text-secondary tc-tabular">
                  {data.today.paidOrdersCount.toLocaleString("vi-VN")} đơn đã thanh toán
                </span>
              </div>
              <dl className="row g-2 mb-0 tc-tabular">
                <dt className="col-6 text-secondary fw-normal small">Tổng thu (Gross)</dt>
                <dd className="col-6 text-end fw-bold text-danger mb-0">
                  {formatCurrencyVnd(data.today.grossRevenue)}
                </dd>
                <dt className="col-6 text-secondary fw-normal small">Hoàn tiền hoàn tất</dt>
                <dd className="col-6 text-end mb-0">
                  {formatCurrencyVnd(data.today.completedRefunds)}
                </dd>
                <dt className="col-6 fw-bold small pt-2 border-top">Dòng tiền ròng (Net)</dt>
                <dd className="col-6 text-end fw-bold h5 mb-0 pt-2 border-top">
                  {formatCurrencyVnd(data.today.netCashflow)}
                </dd>
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* 7-day SVG Chart + Details Table */}
      <section aria-label="Biểu đồ doanh thu 7 ngày">
        <RevenueChart7d
          data={data.dailySeries7d}
          title="Doanh thu & dòng tiền ròng 7 ngày gần nhất toàn sàn (VN)"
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
      </section>
    </div>
  );
}
