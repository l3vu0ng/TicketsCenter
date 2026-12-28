import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";
import {
  getBuyerOrderDetail,
  type TicketStatus,
} from "@/features/purchase/buyer-queries";
import { BuyerNavTabs } from "@/features/purchase/components/BuyerNavTabs";
import { formatVnd } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chi tiết đơn hàng",
};

interface OrderDetailPageProps {
  params: Promise<{ id: string }>;
}

const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  ACTIVE: "Hiệu lực",
  USED: "Đã sử dụng",
  REFUND_PENDING: "Chờ hoàn",
  REFUNDED: "Đã hoàn",
  INVALIDATED: "Vô hiệu",
};

function getProviderLabel(provider: "PAYOS" | "MOCK"): string {
  return provider === "PAYOS" ? "payOS (VietQR)" : "MOCK";
}

export default async function BuyerOrderDetailPage({ params }: OrderDetailPageProps) {
  const user = await requireUser({ redirectOnFail: true });
  const { id } = await params;

  const order = await getBuyerOrderDetail(user.id, id, user.platformRole === "ADMIN");
  if (!order) {
    notFound();
  }

  const compensationRefunds = order.refunds.filter(
    (r) => r.purpose === "PAYMENT_COMPENSATION",
  );
  const customerRefunds = order.refunds.filter((r) => r.purpose === "CUSTOMER_REFUND");

  return (
    <div className="container py-5" style={{ maxWidth: 960 }}>
      <BuyerNavTabs active="orders" />

      <div className="mb-3">
        <Link
          href="/me/orders"
          className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center gap-2"
        >
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          <span>Danh sách đơn hàng</span>
        </Link>
      </div>

      <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4">
        <div>
          <p className="small text-secondary text-uppercase fw-bold mb-1">Chi tiết đơn hàng</p>
          <h1 className="tc-section-title mb-2">
            Đơn hàng <span className="tc-mono">{order.orderCode}</span>
          </h1>
          <p className="small text-secondary mb-0 tc-tabular">
            Tạo lúc {formatVnDateTime(order.createdAt)}
            {order.paidAt ? ` · Thanh toán lúc ${formatVnDateTime(order.paidAt)}` : ""}
          </p>
        </div>
        <StatusPill status={order.status} />
      </div>

      {compensationRefunds.length > 0 ? (
        <section className="tc-callout mb-4" role="status">
          <h2 className="h6 fw-bold mb-2">
            <i className="fa-solid fa-triangle-exclamation me-2" aria-hidden="true" />
            Thông báo bồi hoàn tự động (PAYMENT_COMPENSATION)
          </h2>
          <p className="mb-2">
            Hệ thống ghi nhận thanh toán sau khi lượt giữ chỗ đã hết hạn nên không phát hành vé
            và đã tự động khởi tạo yêu cầu hoàn tiền bồi hoàn.
          </p>
          <div className="d-flex flex-column gap-2">
            {compensationRefunds.map((refund) => (
              <div
                key={refund.id}
                className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-2 border-top"
              >
                <div className="tc-tabular">
                  Số tiền: <strong>{formatVnd(refund.amount)}</strong> · Ghi nhận lúc{" "}
                  {formatVnDateTime(refund.createdAt)}
                  {refund.processedAt
                    ? ` · Hoàn tất lúc ${formatVnDateTime(refund.processedAt)}`
                    : ""}
                </div>
                <StatusPill status={refund.status} />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Event Info */}
      <section className="tc-panel tc-panel-accent mb-4">
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
          <h2 className="h6 fw-bold text-uppercase mb-0">Thông tin sự kiện</h2>
          {order.event.status !== "PUBLISHED" ? (
            <StatusPill status={order.event.status} />
          ) : null}
        </div>
        <p className="h5 fw-bold mb-1">
          <Link href={`/events/${order.event.id}`} className="text-dark text-decoration-none">
            {order.event.title}
          </Link>
        </p>
        <p className="small text-secondary mb-1">
          Ban tổ chức: <strong className="text-dark">{order.organization.name}</strong>
        </p>
        <p className="small text-secondary mb-1">
          <i className="fa-solid fa-location-dot me-2" aria-hidden="true" />
          {order.event.venueName}
          {order.event.venueAddress ? ` — ${order.event.venueAddress}` : ""}
        </p>
        <p className="small text-secondary mb-0 tc-tabular">
          <i className="fa-regular fa-clock me-2" aria-hidden="true" />
          {formatVnDateTime(order.event.startTime)} – {formatVnDateTime(order.event.endTime)}
        </p>
      </section>

      {/* Order Items & Breakdown */}
      <section className="tc-panel mb-4">
        <h2 className="h6 fw-bold text-uppercase mb-3">Danh sách hạng mục vé</h2>
        <div className="table-responsive">
          <table className="table table-bordered align-middle mb-0 small">
            <thead className="table-light">
              <tr>
                <th scope="col">Khu vực / Chỗ ngồi</th>
                <th scope="col" className="text-center">
                  Số lượng
                </th>
                <th scope="col" className="text-end">
                  Đơn giá
                </th>
                <th scope="col" className="text-end">
                  Thành tiền
                </th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong className="d-block">{item.zoneName}</strong>
                    <span className="text-secondary">
                      {item.seatLabel ?? "Vé tự do / Standing"}
                    </span>
                  </td>
                  <td className="text-center tc-tabular">{item.quantity}</td>
                  <td className="text-end tc-tabular">{formatVnd(item.unitPrice)}</td>
                  <td className="text-end fw-semibold tc-tabular">
                    {formatVnd(item.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 pt-3 border-top" style={{ maxWidth: 420, marginLeft: "auto" }}>
          <div className="d-flex justify-content-between mb-2 small">
            <span className="text-secondary">Tạm tính</span>
            <span className="tc-tabular fw-semibold">{formatVnd(order.subtotalAmount)}</span>
          </div>
          {order.discountAmount > 0 ? (
            <div className="d-flex justify-content-between mb-2 small text-success">
              <span>
                Giảm giá
                {order.couponCode ? (
                  <>
                    {" "}
                    (<span className="tc-mono">{order.couponCode}</span>)
                  </>
                ) : null}
              </span>
              <span className="tc-tabular fw-semibold">
                -{formatVnd(order.discountAmount)}
              </span>
            </div>
          ) : null}
          <div className="d-flex justify-content-between align-items-baseline pt-2 border-top">
            <span className="fw-bold">Tổng cộng</span>
            <span className="tc-price fs-4 tc-tabular">{formatVnd(order.totalAmount)}</span>
          </div>
        </div>
      </section>

      {/* Issued Tickets */}
      {order.tickets.length > 0 ? (
        <section className="tc-panel mb-4">
          <h2 className="h6 fw-bold text-uppercase mb-3">
            Vé điện tử đã phát hành ({order.tickets.length})
          </h2>
          <div className="table-responsive">
            <table className="table table-bordered align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Mã vé</th>
                  <th scope="col">Khu vực / Ghế</th>
                  <th scope="col" className="text-end">
                    Giá vé
                  </th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col" className="text-end">
                    Mã QR
                  </th>
                </tr>
              </thead>
              <tbody>
                {order.tickets.map((ticket) => (
                  <tr key={ticket.id}>
                    <td className="tc-mono fw-semibold">{ticket.ticketCode}</td>
                    <td>
                      <strong className="d-block">{ticket.zoneName}</strong>
                      <span className="text-secondary">
                        {ticket.seatLabel ?? "Vé tự do / Standing"}
                      </span>
                    </td>
                    <td className="text-end tc-tabular">{formatVnd(ticket.paidAmount)}</td>
                    <td>
                      <StatusPill
                        status={ticket.status}
                        label={TICKET_STATUS_LABEL[ticket.status]}
                      />
                      {ticket.usedAt ? (
                        <span className="d-block text-secondary mt-1 tc-tabular">
                          Check-in: {formatVnDateTime(ticket.usedAt)}
                        </span>
                      ) : null}
                    </td>
                    <td className="text-end">
                      <Link
                        href={`/me/tickets/${ticket.id}`}
                        className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center gap-2 text-nowrap"
                      >
                        <i className="fa-solid fa-qrcode" aria-hidden="true" />
                        <span>Xem vé &amp; QR</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Payment Attempts History */}
      <section className="tc-panel mb-4">
        <h2 className="h6 fw-bold text-uppercase mb-3">Lịch sử giao dịch thanh toán</h2>
        {order.payments.length === 0 ? (
          <p className="small text-secondary mb-0">
            {order.totalAmount === 0
              ? "Đơn hàng miễn phí — không phát sinh giao dịch qua cổng thanh toán."
              : "Chưa có lần khởi tạo thanh toán nào cho đơn hàng này."}
          </p>
        ) : (
          <div className="table-responsive">
            <table className="table table-bordered align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Mã giao dịch</th>
                  <th scope="col">Cổng</th>
                  <th scope="col" className="text-end">
                    Số tiền
                  </th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Thời gian</th>
                </tr>
              </thead>
              <tbody>
                {order.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>
                      <span className="tc-mono fw-semibold d-block">{payment.txnRef}</span>
                      {payment.providerReference ? (
                        <span className="text-secondary tc-mono">
                          Ref: {payment.providerReference}
                        </span>
                      ) : null}
                    </td>
                    <td>{getProviderLabel(payment.provider)}</td>
                    <td className="text-end tc-tabular fw-semibold">
                      {formatVnd(payment.amount)}
                    </td>
                    <td>
                      <StatusPill status={payment.status} />
                    </td>
                    <td className="tc-tabular text-secondary">
                      {formatVnDateTime(payment.capturedAt ?? payment.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Customer Refund History */}
      {customerRefunds.length > 0 ? (
        <section className="tc-panel mb-4">
          <h2 className="h6 fw-bold text-uppercase mb-3">Yêu cầu hoàn vé</h2>
          <div className="d-flex flex-column gap-2 small">
            {customerRefunds.map((refund) => (
              <div
                key={refund.id}
                className="border p-3 d-flex flex-wrap justify-content-between align-items-center gap-2"
              >
                <div>
                  <div className="fw-semibold tc-tabular">
                    Số tiền hoàn: {formatVnd(refund.amount)}
                  </div>
                  <div className="text-secondary tc-tabular">
                    Gửi lúc {formatVnDateTime(refund.createdAt)}
                    {refund.processedAt
                      ? ` · Xử lý lúc ${formatVnDateTime(refund.processedAt)}`
                      : ""}
                  </div>
                  {refund.reason ? (
                    <div className="text-secondary mt-1">Lý do: {refund.reason}</div>
                  ) : null}
                  {refund.status === "REJECTED" && refund.rejectionReason ? (
                    <div className="text-danger mt-1">
                      Lý do từ chối: {refund.rejectionReason}
                    </div>
                  ) : null}
                </div>
                <StatusPill status={refund.status} />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Contextual Buyer-Only Actions */}
      {order.userId === user.id ? (
        order.status === "PENDING_PAYMENT" ? (
          <section className="tc-panel tc-panel-accent">
            <h2 className="h5 fw-bold mb-2">Hoàn tất thanh toán đơn hàng</h2>
            <p className="text-secondary mb-3">
              {order.holdActive && order.holdExpiresAt
                ? `Lượt giữ chỗ hiện còn hiệu lực đến ${formatVnDateTime(order.holdExpiresAt)}. Vui lòng hoàn tất thanh toán trước khi hết hạn.`
                : "Kiểm tra lại trạng thái thanh toán hoặc phiên giữ chỗ của bạn."}
            </p>
            <div className="d-flex flex-wrap gap-2">
              {order.holdActive ? (
                <Link
                  href="/checkout"
                  className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
                >
                  Tiếp tục thanh toán
                </Link>
              ) : null}
              <Link
                href={`/payments/result?orderId=${encodeURIComponent(order.id)}`}
                className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
              >
                Kiểm tra trạng thái thanh toán
              </Link>
            </div>
          </section>
        ) : order.status === "PAID" ? (
          <div className="d-flex flex-wrap gap-2">
            <Link
              href="/me/tickets"
              className="btn btn-tc-dark px-4 d-inline-flex align-items-center gap-2"
            >
              <i className="fa-solid fa-ticket" aria-hidden="true" />
              <span>Mở ví vé điện tử</span>
            </Link>
            <Link
              href={`/me/refunds?orderId=${encodeURIComponent(order.id)}`}
              className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
            >
              Yêu cầu hoàn vé
            </Link>
          </div>
        ) : null
      ) : null}
    </div>
  );
}
