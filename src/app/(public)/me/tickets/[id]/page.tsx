import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AddToCalendarActions } from "@/components/AddToCalendarActions";
import { StatusPill, TICKET_STATUS_META } from "@/components/StatusPill";
import { getBuyerTicketDetail } from "@/features/purchase/buyer-queries";
import { BuyerNavTabs } from "@/features/purchase/components/BuyerNavTabs";
import { PrintTicketButton } from "@/features/purchase/components/PrintTicketButton";
import { TicketTransferButton } from "@/features/purchase/components/TicketTransferButton";
import { formatVnd } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vé điện tử",
};

interface TicketDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function BuyerTicketDetailPage({ params }: TicketDetailPageProps) {
  const user = await requireUser({ redirectOnFail: true });
  const { id } = await params;

  const ticket = await getBuyerTicketDetail(user.id, id, user.platformRole === "ADMIN");
  if (!ticket) {
    notFound();
  }

  const qrUrl = `/api/tickets/${ticket.id}/qr?size=320&v=${ticket.qrVersion}`;
  const qrDownloadUrl = `/api/tickets/${ticket.id}/qr?size=600&v=${ticket.qrVersion}`;
  const canTransfer =
    ticket.status === "ACTIVE" &&
    ticket.event.status === "PUBLISHED" &&
    ticket.event.startTime.getTime() > Date.now();

  return (
    <div className="container py-4 py-md-5 tc-buyer-shell">
      <BuyerNavTabs active="tickets" />

      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4 tc-no-print">
        <Link
          href="/me/tickets"
          className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center gap-2"
        >
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          <span>Danh sách vé</span>
        </Link>
        {ticket.isOriginalBuyer ? (
          <Link
            href={`/me/orders/${ticket.orderId}`}
            className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center gap-2"
          >
            <i className="fa-solid fa-receipt" aria-hidden="true" />
            <span>
              Đơn hàng <span className="tc-mono">{ticket.orderCode}</span>
            </span>
          </Link>
        ) : null}
      </div>

      <article className="tc-ticket-pass">
        <header className="tc-ticket-pass-header">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <span className="tc-ticket-pass-eyebrow mb-0">Vé điện tử · TicketsCenter</span>
            <StatusPill status={ticket.status} domain="ticket" />
          </div>
          <h1 className="h3 fw-bold mb-2 text-white">{ticket.event.title}</h1>
          <p className="mb-1 small tc-ticket-pass-sub">
            <i className="fa-solid fa-location-dot me-2" aria-hidden="true" />
            {ticket.event.venueName}
          </p>
          <p className="mb-0 small tc-ticket-pass-org">
            Ban tổ chức:{" "}
            <Link
              href={`/organizers/${ticket.event.organizationId}`}
              className="text-white text-decoration-underline"
            >
              {ticket.event.organizationName}
            </Link>
            {ticket.isTransferred ? " · Vé nhận chuyển nhượng" : ""}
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
          <p className="tc-mono tc-selectable fw-bold fs-5 mt-3 mb-1 text-dark">
            {ticket.ticketCode}
          </p>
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
              Vé hiện ở trạng thái{" "}
              <strong>{TICKET_STATUS_META[ticket.status]?.label ?? ticket.status}</strong> và
              không còn hiệu lực check-in.
            </div>
          ) : null}
        </div>

        <div className="tc-ticket-pass-body">
          <dl className="row g-3 small mb-0">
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
              {ticket.seatLabel ?? "Vé đứng (tự do)"}
            </dd>

            <dt className="col-sm-4 text-secondary fw-normal">Người sở hữu</dt>
            <dd className="col-sm-8 mb-0">
              <strong className="d-block">{ticket.buyerName}</strong>
              <span className="text-secondary">{ticket.buyerEmail}</span>
            </dd>

            <dt className="col-sm-4 text-secondary fw-normal">Mã đơn hàng</dt>
            <dd className="col-sm-8 mb-0">
              {ticket.isOriginalBuyer ? (
                <Link
                  href={`/me/orders/${ticket.orderId}`}
                  className="tc-mono fw-semibold text-dark text-decoration-underline"
                >
                  {ticket.orderCode}
                </Link>
              ) : (
                <span className="tc-mono fw-semibold text-dark">{ticket.orderCode}</span>
              )}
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

          <div className="d-flex flex-wrap gap-2 mt-4 pt-3 border-top tc-no-print">
            <PrintTicketButton />
            <a
              href={qrDownloadUrl}
              download={`ticket-${ticket.ticketCode}-qr.png`}
              className="btn btn-tc-outline px-4 d-inline-flex align-items-center justify-content-center gap-2"
            >
              <i className="fa-solid fa-download" aria-hidden="true" />
              <span>Tải ảnh mã QR</span>
            </a>
            {canTransfer ? (
              <TicketTransferButton
                ticketId={ticket.id}
                ticketCode={ticket.ticketCode}
                eventTitle={ticket.event.title}
              />
            ) : null}
            <AddToCalendarActions
              uid={ticket.id}
              title={ticket.event.title}
              location={ticket.event.venueAddress || ticket.event.venueName}
              description={`Mã vé: ${ticket.ticketCode} · Khu vực: ${ticket.zoneName}${ticket.seatLabel ? ` · Ghế ${ticket.seatLabel}` : ""}`}
              startTimeIso={ticket.event.startTime.toISOString()}
              endTimeIso={ticket.event.endTime.toISOString()}
              filename={`ticket-${ticket.ticketCode}.ics`}
            />
          </div>
        </div>
      </article>
    </div>
  );
}
