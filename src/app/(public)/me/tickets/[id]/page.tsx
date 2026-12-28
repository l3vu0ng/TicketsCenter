import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";
import {
  getBuyerTicketDetail,
  type TicketStatus,
} from "@/features/purchase/buyer-queries";
import { BuyerNavTabs } from "@/features/purchase/components/BuyerNavTabs";
import { PrintTicketButton } from "@/features/purchase/components/PrintTicketButton";
import { formatVnd } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { formatVnDate, formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vé điện tử",
};

interface TicketDetailPageProps {
  params: Promise<{ id: string }>;
}

const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  ACTIVE: "Hiệu lực",
  USED: "Đã sử dụng",
  REFUND_PENDING: "Chờ hoàn",
  REFUNDED: "Đã hoàn",
  INVALIDATED: "Vô hiệu",
};

export default async function BuyerTicketDetailPage({ params }: TicketDetailPageProps) {
  const user = await requireUser({ redirectOnFail: true });
  const { id } = await params;

  const ticket = await getBuyerTicketDetail(user.id, id, user.platformRole === "ADMIN");
  if (!ticket) {
    notFound();
  }

  const qrUrl = `/api/tickets/${ticket.id}/qr?size=320`;
  const qrDownloadUrl = `/api/tickets/${ticket.id}/qr?size=600`;

  return (
    <div className="container py-5" style={{ maxWidth: 820 }}>
      <BuyerNavTabs active="tickets" />

      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4 tc-no-print">
        <Link
          href="/me/tickets"
          className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center gap-2"
        >
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          <span>Danh sách vé</span>
        </Link>
        <Link
          href={`/me/orders/${ticket.orderId}`}
          className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center gap-2"
        >
          <i className="fa-solid fa-receipt" aria-hidden="true" />
          <span>
            Đơn hàng <span className="tc-mono">{ticket.orderCode}</span>
          </span>
        </Link>
      </div>

      <article className="tc-ticket-pass">
        <header className="tc-ticket-pass-header">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <span className="tc-ticket-pass-eyebrow mb-0">Vé điện tử · TicketsCenter</span>
            <StatusPill
              status={ticket.status}
              label={TICKET_STATUS_LABEL[ticket.status]}
            />
          </div>
          <h1 className="h3 fw-bold mb-2 text-white">{ticket.event.title}</h1>
          <p className="mb-1 small" style={{ color: "#e5e5e5" }}>
            <i className="fa-solid fa-location-dot me-2" aria-hidden="true" />
            {ticket.event.venueName}
          </p>
          <p className="mb-0 small" style={{ color: "#cfcfcf" }}>
            Ban tổ chức: {ticket.event.organizationName}
          </p>
        </header>

        <div className="tc-ticket-pass-qr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrUrl}
            alt={`Mã QR vé ${ticket.ticketCode}`}
            width={260}
            height={260}
            className="tc-ticket-qr-img"
          />
          <p className="tc-mono fw-bold fs-5 mt-3 mb-1 text-dark">{ticket.ticketCode}</p>
          <p className="small text-secondary mb-0">
            Xuất trình mã QR này tại cổng soát vé của sự kiện.
          </p>

          {ticket.event.status === "CANCELLED" ? (
            <div className="tc-callout text-start mt-3" role="alert">
              Sự kiện này đã bị hủy. Vui lòng theo dõi trạng thái hoàn tiền tại trang chi tiết
              đơn hàng.
            </div>
          ) : ticket.status === "USED" ? (
            <div className="alert alert-secondary small text-start mt-3 mb-0" role="status">
              Vé này đã được sử dụng
              {ticket.usedAt ? ` vào lúc ${formatVnDateTime(ticket.usedAt)}` : ""}.
            </div>
          ) : ticket.status !== "ACTIVE" ? (
            <div className="tc-callout text-start mt-3" role="alert">
              Vé hiện ở trạng thái <strong>{TICKET_STATUS_LABEL[ticket.status]}</strong> và
              không còn hiệu lực check-in.
            </div>
          ) : null}
        </div>

        <div className="tc-ticket-pass-body">
          <dl className="row g-3 small mb-0">
            <dt className="col-sm-4 text-secondary fw-normal">Ngày diễn ra</dt>
            <dd className="col-sm-8 fw-semibold tc-tabular mb-0">
              {formatVnDate(ticket.event.startTime)}
            </dd>

            <dt className="col-sm-4 text-secondary fw-normal">Thời gian</dt>
            <dd className="col-sm-8 fw-semibold tc-tabular mb-0">
              {formatVnDateTime(ticket.event.startTime)} –{" "}
              {formatVnDateTime(ticket.event.endTime)}
            </dd>

            <dt className="col-sm-4 text-secondary fw-normal">Địa điểm</dt>
            <dd className="col-sm-8 fw-semibold mb-0">
              {ticket.event.venueAddress || ticket.event.venueName}
            </dd>

            <dt className="col-sm-4 text-secondary fw-normal">Khu vực</dt>
            <dd className="col-sm-8 fw-bold mb-0">{ticket.zoneName}</dd>

            <dt className="col-sm-4 text-secondary fw-normal">Chỗ ngồi</dt>
            <dd className="col-sm-8 fw-bold text-danger tc-mono mb-0">
              {ticket.seatLabel ?? "Vé tự do / Standing"}
            </dd>

            <dt className="col-sm-4 text-secondary fw-normal">Người sở hữu</dt>
            <dd className="col-sm-8 mb-0">
              <strong className="d-block">{ticket.buyerName}</strong>
              <span className="text-secondary">{ticket.buyerEmail}</span>
            </dd>

            <dt className="col-sm-4 text-secondary fw-normal">Mã đơn hàng</dt>
            <dd className="col-sm-8 mb-0">
              <Link
                href={`/me/orders/${ticket.orderId}`}
                className="tc-mono fw-semibold text-dark text-decoration-underline"
              >
                {ticket.orderCode}
              </Link>
            </dd>

            <dt className="col-sm-4 text-secondary fw-normal">Phát hành lúc</dt>
            <dd className="col-sm-8 tc-tabular mb-0">{formatVnDateTime(ticket.issuedAt)}</dd>

            {ticket.usedAt ? (
              <>
                <dt className="col-sm-4 text-secondary fw-normal">Check-in lúc</dt>
                <dd className="col-sm-8 tc-tabular fw-semibold mb-0">
                  {formatVnDateTime(ticket.usedAt)}
                </dd>
              </>
            ) : null}

            <dt className="col-sm-4 text-secondary fw-bold pt-3 border-top">
              Giá vé thanh toán
            </dt>
            <dd className="col-sm-8 pt-3 border-top mb-0">
              <span className="tc-price fs-4 tc-tabular">{formatVnd(ticket.paidAmount)}</span>
            </dd>
          </dl>

          <div className="d-grid gap-2 mt-4 pt-3 border-top tc-no-print">
            <div className="d-flex flex-wrap gap-2">
              <PrintTicketButton />
              <a
                href={qrDownloadUrl}
                download={`ticket-${ticket.ticketCode}-qr.png`}
                className="btn btn-tc-outline px-4 d-inline-flex align-items-center justify-content-center gap-2"
              >
                <i className="fa-solid fa-download" aria-hidden="true" />
                <span>Tải ảnh mã QR</span>
              </a>
            </div>
            <div className="d-flex flex-wrap gap-3 pt-2 small">
              <Link
                href={`/me/orders/${ticket.orderId}`}
                className="text-dark fw-semibold text-decoration-underline"
              >
                Xem chi tiết đơn hàng
              </Link>
              <Link
                href="/me/tickets"
                className="text-secondary text-decoration-underline"
              >
                Quay lại ví vé
              </Link>
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}
