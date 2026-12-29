import { formatCurrencyVnd } from "@/lib/money";
import type { OrganizerFunnelMetrics } from "../funnel-queries";

export interface OrganizerFunnelPanelProps {
  metrics: OrganizerFunnelMetrics;
}

export function OrganizerFunnelPanel({ metrics }: OrganizerFunnelPanelProps) {
  return (
    <section className="mt-4" aria-labelledby="funnel-analytics-heading">
      <div className="d-flex flex-wrap align-items-end justify-content-between gap-2 mb-3">
        <div>
          <h2 id="funnel-analytics-heading" className="h5 fw-bold mb-1">
            Phễu chuyển đổi &amp; Nhu cầu chờ vé
          </h2>
          <p className="small text-secondary mb-0">
            Theo dõi tỷ lệ chuyển đổi từ giữ chỗ sang thanh toán và hiệu quả mã giảm giá trong
            khoảng thời gian đã chọn.
          </p>
        </div>
      </div>

      <div className="row g-3 mb-4">
        <div className="col-sm-6 col-xl-3">
          <div className="tc-panel tc-panel-accent h-100 p-3">
            <div className="tc-kpi-label mb-1">Tỷ lệ Hold → Paid</div>
            <div className="h4 fw-bold mb-0 tc-tabular">{metrics.holdToPaidRate}%</div>
            <div className="small text-secondary tc-tabular mt-1">
              {metrics.paidOrders} đơn thành công / {metrics.totalHolds} lượt giữ chỗ
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-xl-3">
          <div className="tc-panel h-100 p-3">
            <div className="tc-kpi-label mb-1">Lượt giữ chỗ bị rớt</div>
            <div className="h4 fw-bold mb-0 tc-tabular">{metrics.releasedHolds}</div>
            <div className="small text-secondary tc-tabular mt-1">
              Hết hạn 10 phút hoặc khách hủy · {metrics.expiredOrCancelledOrders} đơn chưa trả
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-xl-3">
          <div className="tc-panel h-100 p-3">
            <div className="tc-kpi-label mb-1">Đang giữ chỗ trực tiếp</div>
            <div className="h4 fw-bold mb-0 tc-tabular">{metrics.activeHolds}</div>
            <div className="small text-secondary tc-tabular mt-1">
              {metrics.consumedHolds} lượt đã hoàn tất chuyển sang đơn hàng
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-xl-3">
          <div className="tc-panel h-100 p-3">
            <div className="tc-kpi-label mb-1">Danh sách chờ (Waitlist)</div>
            <div className="h4 fw-bold mb-0 tc-tabular text-danger">
              {metrics.waitingSubscribers}
            </div>
            <div className="small text-secondary mt-1">
              Khách đang chờ thông báo mở lại vé trống
            </div>
          </div>
        </div>
      </div>

      <div className="tc-panel p-0">
        <div className="px-4 py-3 border-bottom d-flex flex-wrap justify-content-between align-items-center gap-2">
          <h3 className="h6 fw-bold text-uppercase mb-0">Hiệu quả mã giảm giá (Coupon ROI)</h3>
          <span className="small text-secondary tc-tabular">
            {metrics.couponRoi.length} mã phát sinh đơn thanh toán
          </span>
        </div>

        {metrics.couponRoi.length === 0 ? (
          <div className="px-4 py-4 small text-secondary">
            Chưa có đơn hàng thanh toán thành công nào sử dụng mã giảm giá trong khoảng thời gian
            này.
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-bordered align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col" className="ps-4">
                    Mã giảm giá
                  </th>
                  <th scope="col" className="text-end">
                    Đơn thành công
                  </th>
                  <th scope="col" className="text-end">
                    Tổng tiền giảm
                  </th>
                  <th scope="col" className="pe-4 text-end">
                    Doanh thu thu về
                  </th>
                </tr>
              </thead>
              <tbody>
                {metrics.couponRoi.map((item) => (
                  <tr key={item.code}>
                    <td className="ps-4 tc-mono fw-bold">{item.code}</td>
                    <td className="text-end tc-tabular">{item.paidOrderCount}</td>
                    <td className="text-end tc-tabular text-danger">
                      -{formatCurrencyVnd(item.totalDiscount)}
                    </td>
                    <td className="pe-4 text-end tc-tabular fw-bold">
                      {formatCurrencyVnd(item.grossRevenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
