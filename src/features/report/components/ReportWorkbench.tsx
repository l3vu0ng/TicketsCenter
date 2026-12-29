import Link from "next/link";
import { StatusPill } from "@/components/StatusPill";
import { formatCurrencyVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import type { ReportOrganizationOption, ReportResult } from "../queries";
import {
  buildReportQueryString,
  REPORT_TYPE_META,
  REPORT_TYPES,
  type ReportScope,
  type ValidatedReportFilter,
} from "../validators";

export interface ReportWorkbenchProps {
  scope: ReportScope;
  basePath: string;
  filter: ValidatedReportFilter;
  report: ReportResult;
  organizations?: ReportOrganizationOption[];
  filterError?: string | null;
}

const SETTLEMENT_STATUS_LABELS: Record<string, string> = {
  UNSETTLED: "Chưa quyết toán",
  DRAFT: "Bản nháp",
  CONFIRMED: "Đã xác nhận",
  PAID: "Đã chi trả",
};

function formatDateKeyToVnDisplay(dateKey: string): string {
  const parts = dateKey.split("-");
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getNetTextClass(amount: number): string {
  if (amount < 0) return "text-danger";
  return "";
}

function KpiCard({
  label,
  value,
  sublabel,
  accent,
  valueClassName,
}: {
  label: string;
  value: string;
  sublabel?: string;
  accent?: boolean;
  valueClassName?: string;
}) {
  return (
    <div className={`tc-panel h-100 p-3${accent ? " tc-panel-accent" : ""}`}>
      <div className="small text-secondary fw-semibold mb-1">{label}</div>
      <div className={`h4 fw-bold mb-0 tc-tabular${valueClassName ? ` ${valueClassName}` : ""}`}>
        {value}
      </div>
      {sublabel ? <div className="small text-secondary tc-tabular mt-1">{sublabel}</div> : null}
    </div>
  );
}

function EmptyReportState({ description }: { description: string }) {
  return (
    <div className="text-center py-5 px-3">
      <i
        className="fa-solid fa-chart-column fa-2x text-secondary mb-3 opacity-50"
        aria-hidden="true"
      />
      <h3 className="h6 fw-bold mb-2">Không có dữ liệu trong khoảng thời gian này</h3>
      <p className="small text-secondary mb-0">{description}</p>
    </div>
  );
}

export function ReportWorkbench({
  scope,
  basePath,
  filter,
  report,
  organizations = [],
  filterError,
}: ReportWorkbenchProps) {
  const meta = REPORT_TYPE_META[report.type];
  const exportQuery = buildReportQueryString({
    scope,
    type: report.type,
    from: filter.fromDate,
    to: filter.toDate,
    orgId: filter.organizationId,
  });
  const exportHref = `/api/reports/export?${exportQuery}`;
  const selectedOrgName = filter.organizationId
    ? organizations.find((o) => o.id === filter.organizationId)?.name ?? null
    : null;

  return (
    <div>
      {filterError ? (
        <div
          role="alert"
          className="tc-callout mb-3 d-flex align-items-start gap-2"
        >
          <i className="fa-solid fa-triangle-exclamation mt-1" aria-hidden="true" />
          <div>
            <strong>Bộ lọc không hợp lệ:</strong> {filterError} Hệ thống đã hiển thị tạm 30 ngày
            gần nhất theo giờ Việt Nam.
          </div>
        </div>
      ) : null}

      {/* 4 Report Type Tabs */}
      <nav
        className="tc-buyer-filter mb-3"
        aria-label="Chọn loại báo cáo tài chính"
      >
        {REPORT_TYPES.map((type) => {
          const tabMeta = REPORT_TYPE_META[type];
          const isActive = report.type === type;
          const qs = buildReportQueryString({
            type,
            from: filter.fromDate,
            to: filter.toDate,
            orgId: scope === "admin" ? filter.organizationId : null,
          });
          return (
            <Link
              key={type}
              href={`${basePath}?${qs}`}
              aria-current={isActive ? "page" : undefined}
              className={`tc-buyer-filter-tab${isActive ? " is-active" : ""}`}
            >
              {tabMeta.shortLabel}
            </Link>
          );
        })}
      </nav>

      {/* Filter Bar (VN Date Pickers + Optional Admin Org Filter + Export CSV) */}
      <section className="tc-panel p-3 p-md-4 mb-3" aria-labelledby="report-filter-heading">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h2 id="report-filter-heading" className="h6 fw-bold mb-0">
            Bộ lọc báo cáo
          </h2>
          <span className="tc-pill">Giờ Việt Nam (UTC+7) · VND</span>
        </div>

        <form
          key={`${filter.type}-${filter.fromDate}-${filter.toDate}-${filter.organizationId ?? ""}`}
          method="GET"
          action={basePath}
          className="row g-3 align-items-end"
        >
          <input type="hidden" name="type" value={report.type} />

          <div className="col-12 col-sm-6 col-md-3 col-xl-2">
            <label htmlFor="report-from" className="form-label small fw-semibold mb-1">
              Từ ngày
            </label>
            <input
              id="report-from"
              name="from"
              type="date"
              className="form-control tc-tabular"
              defaultValue={filter.fromDate}
              required
            />
          </div>

          <div className="col-12 col-sm-6 col-md-3 col-xl-2">
            <label htmlFor="report-to" className="form-label small fw-semibold mb-1">
              Đến ngày
            </label>
            <input
              id="report-to"
              name="to"
              type="date"
              className="form-control tc-tabular"
              defaultValue={filter.toDate}
              required
            />
          </div>

          {scope === "admin" ? (
            <div className="col-12 col-md-6 col-xl-3">
              <label htmlFor="report-org" className="form-label small fw-semibold mb-1">
                Tổ chức
              </label>
              <select
                id="report-org"
                name="orgId"
                className="form-select"
                defaultValue={filter.organizationId ?? ""}
              >
                <option value="">Tất cả tổ chức</option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="col-12 col-xl-auto d-flex flex-wrap gap-2 ms-xl-auto">
            <button type="submit" className="btn btn-tc-dark px-4">
              <i className="fa-solid fa-filter me-2" aria-hidden="true" />
              Lọc báo cáo
            </button>
            <a
              href={exportHref}
              className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
              title="Tải tệp CSV theo bộ lọc đang hiển thị (chống chèn công thức bảng tính)"
              download
            >
              <i className="fa-solid fa-file-csv me-2" aria-hidden="true" />
              Xuất CSV an toàn
            </a>
          </div>
        </form>

        <p className="small text-secondary mb-0 mt-3 pt-3 border-top">
          <strong className="text-dark">
            {meta.label} ({formatDateKeyToVnDisplay(filter.fromDate)} –{" "}
            {formatDateKeyToVnDisplay(filter.toDate)}
            {selectedOrgName ? ` · ${selectedOrgName}` : ""}):
          </strong>{" "}
          {meta.basisDescription}
        </p>
      </section>

      {/* KPI Summary Strip */}
      <section aria-label="Tổng hợp theo bộ lọc" className="mb-3">
        {report.type === "COHORT_REVENUE" ? (
          <div className="row g-3">
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Đơn đã thanh toán"
                value={report.summary.totalPaidOrders.toLocaleString("vi-VN")}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Doanh thu gộp (Gross)"
                value={formatCurrencyVnd(report.summary.totalGrossRevenue)}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Hoàn vé khách (Cohort)"
                value={formatCurrencyVnd(report.summary.totalCompletedRefunds)}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Doanh thu ròng (Net)"
                value={formatCurrencyVnd(report.summary.totalNetRevenue)}
                accent
                valueClassName={
                  report.summary.totalNetRevenue < 0 ? "text-danger" : "text-dark"
                }
              />
            </div>
          </div>
        ) : null}

        {report.type === "CASH_FLOW" ? (
          <div className="row g-3">
            <div className="col-6 col-lg-4 col-xl">
              <KpiCard
                label="Thu bán vé"
                value={formatCurrencyVnd(report.summary.totalTicketInflow)}
              />
            </div>
            <div className="col-6 col-lg-4 col-xl">
              <KpiCard
                label="Thu bồi hoàn / trùng"
                value={formatCurrencyVnd(report.summary.totalCompensationInflow)}
              />
            </div>
            <div className="col-6 col-lg-4 col-xl">
              <KpiCard
                label="Chi hoàn vé khách"
                value={formatCurrencyVnd(report.summary.totalCustomerRefundOutflow)}
              />
            </div>
            <div className="col-6 col-lg-6 col-xl">
              <KpiCard
                label="Chi bồi hoàn"
                value={formatCurrencyVnd(report.summary.totalCompensationOutflow)}
              />
            </div>
            <div className="col-12 col-lg-6 col-xl">
              <KpiCard
                label="Dòng tiền ròng"
                value={formatCurrencyVnd(report.summary.totalNetCashFlow)}
                accent
                valueClassName={
                  report.summary.totalNetCashFlow < 0 ? "text-danger" : "text-dark"
                }
              />
            </div>
          </div>
        ) : null}

        {report.type === "EVENT_SALES" ? (
          <div className="row g-3">
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Sự kiện / Đơn đã thanh toán"
                value={report.summary.totalEvents.toLocaleString("vi-VN")}
                sublabel={`${report.summary.totalPaidOrders.toLocaleString("vi-VN")} đơn đã thanh toán`}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Tình trạng vé"
                value={(
                  report.summary.totalActiveTickets +
                  report.summary.totalUsedTickets
                ).toLocaleString("vi-VN")}
                sublabel={`${report.summary.totalActiveTickets.toLocaleString("vi-VN")} hoạt động · ${report.summary.totalUsedTickets.toLocaleString("vi-VN")} đã soát · ${report.summary.totalRefundedTickets.toLocaleString("vi-VN")} hoàn`}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Doanh thu gộp / Hoàn"
                value={formatCurrencyVnd(report.summary.totalGrossRevenue)}
                sublabel={`Hoàn tiền: ${formatCurrencyVnd(report.summary.totalCompletedRefunds)}`}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Doanh thu ròng sau hoa hồng"
                value={formatCurrencyVnd(report.summary.totalNetRevenue)}
                sublabel={`Hoa hồng: ${formatCurrencyVnd(report.summary.totalCommissionAmount)}`}
                accent
                valueClassName={
                  report.summary.totalNetRevenue < 0 ? "text-danger" : "text-dark"
                }
              />
            </div>
          </div>
        ) : null}

        {report.type === "SETTLEMENT_BALANCE" ? (
          <div className="row g-3">
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Bảng kê quyết toán"
                value={report.summary.totalSettlements.toLocaleString("vi-VN")}
                sublabel={`Hoa hồng: ${formatCurrencyVnd(report.summary.totalCommission)}`}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Tổng phải trả"
                value={formatCurrencyVnd(report.summary.totalNetPayable)}
                sublabel={`Doanh thu gộp: ${formatCurrencyVnd(report.summary.totalGrossRevenue)}`}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Đã chi trả thành công"
                value={formatCurrencyVnd(report.summary.totalPaid)}
                sublabel={`Tổng hoàn: ${formatCurrencyVnd(report.summary.totalRefund)}`}
              />
            </div>
            <div className="col-6 col-xl-3">
              <KpiCard
                label="Còn phải trả"
                value={formatCurrencyVnd(report.summary.totalAvailableToPay)}
                accent
                valueClassName={
                  report.summary.totalAvailableToPay > 0 ? "text-danger" : "text-dark"
                }
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* Detail Table */}
      <section className="tc-panel p-0" aria-labelledby="report-table-heading">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 p-3 p-md-4 border-bottom">
          <h2 id="report-table-heading" className="h6 fw-bold mb-0">
            Chi tiết {meta.label.toLowerCase()}
          </h2>
          <span className="small text-secondary tc-tabular">
            {report.rows.length.toLocaleString("vi-VN")} dòng
          </span>
        </div>

        {report.type === "COHORT_REVENUE" ? (
          report.rows.length === 0 ? (
            <EmptyReportState description="Chưa ghi nhận đơn hàng đã thanh toán nào trong khoảng ngày lọc." />
          ) : (
            <div className="table-responsive" tabIndex={0} aria-label="Bảng chi tiết doanh thu Cohort">
              <table className="table table-hover align-middle mb-0 small tc-tabular">
                <thead className="table-light">
                  <tr>
                    <th scope="col">Ngày thanh toán (VN)</th>
                    <th scope="col" className="text-end">
                      Số đơn đã thanh toán
                    </th>
                    <th scope="col" className="text-end">
                      Doanh thu gộp
                    </th>
                    <th scope="col" className="text-end">
                      Hoàn tiền hoàn tất
                    </th>
                    <th scope="col" className="text-end">
                      Doanh thu ròng
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={row.date}>
                      <td className="fw-semibold text-nowrap">
                        {formatDateKeyToVnDisplay(row.date)}
                      </td>
                      <td className="text-end">{row.paidOrders.toLocaleString("vi-VN")}</td>
                      <td className="text-end">{formatCurrencyVnd(row.grossRevenue)}</td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.completedRefunds)}
                      </td>
                      <td
                        className={`text-end fw-bold ${getNetTextClass(row.netRevenue)}`}
                      >
                        {formatCurrencyVnd(row.netRevenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="table-light fw-bold">
                  <tr>
                    <th scope="row">Tổng cộng</th>
                    <td className="text-end">
                      {report.summary.totalPaidOrders.toLocaleString("vi-VN")}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalGrossRevenue)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalCompletedRefunds)}
                    </td>
                    <td className={`text-end ${getNetTextClass(report.summary.totalNetRevenue)}`}>
                      {formatCurrencyVnd(report.summary.totalNetRevenue)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : null}

        {report.type === "CASH_FLOW" ? (
          report.rows.length === 0 ? (
            <EmptyReportState description="Không có giao dịch thu tiền hoặc hoàn tiền hoàn tất nào trong khoảng ngày lọc." />
          ) : (
            <div className="table-responsive" tabIndex={0} aria-label="Bảng chi tiết dòng tiền thực">
              <table className="table table-hover align-middle mb-0 small tc-tabular">
                <thead className="table-light">
                  <tr>
                    <th scope="col">Ngày giao dịch (VN)</th>
                    <th scope="col" className="text-end">
                      Thu bán vé
                    </th>
                    <th scope="col" className="text-end">
                      Thu bồi hoàn / trùng
                    </th>
                    <th scope="col" className="text-end">
                      Chi hoàn vé khách
                    </th>
                    <th scope="col" className="text-end">
                      Chi bồi hoàn
                    </th>
                    <th scope="col" className="text-end">
                      Dòng tiền ròng
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={row.date}>
                      <td className="fw-semibold text-nowrap">
                        {formatDateKeyToVnDisplay(row.date)}
                      </td>
                      <td className="text-end">{formatCurrencyVnd(row.ticketInflow)}</td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.compensationInflow)}
                      </td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.customerRefundOutflow)}
                      </td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.compensationOutflow)}
                      </td>
                      <td
                        className={`text-end fw-bold ${getNetTextClass(row.netCashFlow)}`}
                      >
                        {formatCurrencyVnd(row.netCashFlow)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="table-light fw-bold">
                  <tr>
                    <th scope="row">Tổng cộng</th>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalTicketInflow)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalCompensationInflow)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalCustomerRefundOutflow)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalCompensationOutflow)}
                    </td>
                    <td className={`text-end ${getNetTextClass(report.summary.totalNetCashFlow)}`}>
                      {formatCurrencyVnd(report.summary.totalNetCashFlow)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : null}

        {report.type === "EVENT_SALES" ? (
          report.rows.length === 0 ? (
            <EmptyReportState description="Không có sự kiện đã xuất bản hoặc đã hủy nào kết thúc trong khoảng ngày lọc." />
          ) : (
            <div className="table-responsive" tabIndex={0} aria-label="Bảng chi tiết bán vé theo sự kiện">
              <table className="table table-hover align-middle mb-0 small tc-tabular">
                <thead className="table-light">
                  <tr>
                    <th scope="col">Sự kiện</th>
                    <th scope="col">Kết thúc (VN)</th>
                    <th scope="col" className="text-end">
                      Đơn
                    </th>
                    <th scope="col" className="text-end">
                      Vé (Hoạt động / Soát / Hoàn)
                    </th>
                    <th scope="col" className="text-end">
                      Doanh thu gộp
                    </th>
                    <th scope="col" className="text-end">
                      Hoàn tiền
                    </th>
                    <th scope="col" className="text-end">
                      Hoa hồng
                    </th>
                    <th scope="col" className="text-end">
                      Doanh thu ròng
                    </th>
                    <th scope="col">Quyết toán</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={row.eventId}>
                      <td>
                        <div className="fw-bold">{row.eventTitle}</div>
                        <div className="d-flex flex-wrap align-items-center gap-2 mt-1">
                          {scope === "admin" ? (
                            <span className="text-secondary">{row.organizationName}</span>
                          ) : null}
                          <StatusPill status={row.eventStatus} />
                        </div>
                      </td>
                      <td className="text-nowrap text-secondary">
                        {formatVnDateTime(row.endTime)}
                      </td>
                      <td className="text-end">{row.paidOrders.toLocaleString("vi-VN")}</td>
                      <td className="text-end text-nowrap">
                        {row.activeTickets.toLocaleString("vi-VN")} /{" "}
                        {row.usedTickets.toLocaleString("vi-VN")} /{" "}
                        {row.refundedTickets.toLocaleString("vi-VN")}
                      </td>
                      <td className="text-end">{formatCurrencyVnd(row.grossRevenue)}</td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.completedRefunds)}
                      </td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.commissionAmount)}
                      </td>
                      <td
                        className={`text-end fw-bold ${getNetTextClass(row.netRevenue)}`}
                      >
                        {formatCurrencyVnd(row.netRevenue)}
                      </td>
                      <td>
                        <StatusPill
                          status={row.settlementStatus}
                          label={SETTLEMENT_STATUS_LABELS[row.settlementStatus]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="table-light fw-bold">
                  <tr>
                    <th scope="row" colSpan={2}>
                      Tổng cộng ({report.summary.totalEvents.toLocaleString("vi-VN")} sự kiện)
                    </th>
                    <td className="text-end">
                      {report.summary.totalPaidOrders.toLocaleString("vi-VN")}
                    </td>
                    <td className="text-end text-nowrap">
                      {report.summary.totalActiveTickets.toLocaleString("vi-VN")} /{" "}
                      {report.summary.totalUsedTickets.toLocaleString("vi-VN")} /{" "}
                      {report.summary.totalRefundedTickets.toLocaleString("vi-VN")}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalGrossRevenue)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalCompletedRefunds)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalCommissionAmount)}
                    </td>
                    <td className={`text-end ${getNetTextClass(report.summary.totalNetRevenue)}`}>
                      {formatCurrencyVnd(report.summary.totalNetRevenue)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : null}

        {report.type === "SETTLEMENT_BALANCE" ? (
          report.rows.length === 0 ? (
            <EmptyReportState description="Chưa có bảng kê quyết toán nào cho các sự kiện kết thúc trong khoảng ngày lọc." />
          ) : (
            <div className="table-responsive" tabIndex={0} aria-label="Bảng chi tiết công nợ quyết toán">
              <table className="table table-hover align-middle mb-0 small tc-tabular">
                <thead className="table-light">
                  <tr>
                    <th scope="col">Sự kiện</th>
                    <th scope="col">Kết thúc (VN)</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col" className="text-end">
                      Doanh thu gộp
                    </th>
                    <th scope="col" className="text-end">
                      Hoàn tiền
                    </th>
                    <th scope="col" className="text-end">
                      Hoa hồng
                    </th>
                    <th scope="col" className="text-end">
                      Phải trả
                    </th>
                    <th scope="col" className="text-end">
                      Đã chi trả
                    </th>
                    <th scope="col" className="text-end">
                      Còn phải trả
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={row.settlementId}>
                      <td>
                        <div className="fw-bold">{row.eventTitle}</div>
                        {scope === "admin" ? (
                          <div className="text-secondary">{row.organizationName}</div>
                        ) : null}
                      </td>
                      <td className="text-nowrap text-secondary">
                        {formatVnDateTime(row.endTime)}
                      </td>
                      <td>
                        <StatusPill
                          status={row.status}
                          label={SETTLEMENT_STATUS_LABELS[row.status]}
                        />
                      </td>
                      <td className="text-end">{formatCurrencyVnd(row.grossRevenue)}</td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.totalRefund)}
                      </td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.totalCommission)}
                      </td>
                      <td className="text-end fw-semibold">
                        {formatCurrencyVnd(row.netPayable)}
                      </td>
                      <td className="text-end text-secondary">
                        {formatCurrencyVnd(row.paidAmount)}
                      </td>
                      <td
                        className={`text-end fw-bold ${
                          row.availableToPay > 0 ? "text-danger" : ""
                        }`}
                      >
                        {formatCurrencyVnd(row.availableToPay)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="table-light fw-bold">
                  <tr>
                    <th scope="row" colSpan={3}>
                      Tổng cộng ({report.summary.totalSettlements.toLocaleString("vi-VN")} bảng kê)
                    </th>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalGrossRevenue)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalRefund)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalCommission)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalNetPayable)}
                    </td>
                    <td className="text-end">
                      {formatCurrencyVnd(report.summary.totalPaid)}
                    </td>
                    <td
                      className={`text-end ${
                        report.summary.totalAvailableToPay > 0 ? "text-danger" : ""
                      }`}
                    >
                      {formatCurrencyVnd(report.summary.totalAvailableToPay)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : null}
      </section>
    </div>
  );
}
