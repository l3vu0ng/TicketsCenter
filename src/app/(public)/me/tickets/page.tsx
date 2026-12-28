import type { Metadata } from "next";
import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import { StatusPill } from "@/components/StatusPill";
import {
  DEFAULT_TICKET_PAGE_SIZE,
  listBuyerTickets,
  parseTicketStatusFilter,
  type TicketStatus,
} from "@/features/purchase/buyer-queries";
import { BuyerNavTabs } from "@/features/purchase/components/BuyerNavTabs";
import { formatVnd } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vé của tôi",
};

interface TicketsPageProps {
  searchParams: Promise<{ status?: string | string[]; page?: string | string[] }>;
}

const TICKET_FILTER_TABS: Array<{ key: TicketStatus | "ALL"; label: string }> = [
  { key: "ALL", label: "Tất cả" },
  { key: "ACTIVE", label: "Hiệu lực" },
  { key: "USED", label: "Đã sử dụng" },
  { key: "REFUND_PENDING", label: "Chờ hoàn" },
  { key: "REFUNDED", label: "Đã hoàn" },
  { key: "INVALIDATED", label: "Vô hiệu" },
];

const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  ACTIVE: "Hiệu lực",
  USED: "Đã sử dụng",
  REFUND_PENDING: "Chờ hoàn",
  REFUNDED: "Đã hoàn",
  INVALIDATED: "Vô hiệu",
};

function buildTicketsHref(status?: TicketStatus, page?: number): string {
  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  if (page && page > 1) qs.set("page", String(page));
  const query = qs.toString();
  return query ? `/me/tickets?${query}` : "/me/tickets";
}

export default async function BuyerTicketsPage({ searchParams }: TicketsPageProps) {
  const user = await requireUser({ redirectOnFail: true });
  const sp = await searchParams;

  const rawStatus = Array.isArray(sp.status) ? sp.status[0] : sp.status;
  const rawPage = Array.isArray(sp.page) ? sp.page[0] : sp.page;
  const activeStatus = parseTicketStatusFilter(rawStatus);
  const parsedPage = Number(rawPage);
  const page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const result = await listBuyerTickets(user.id, {
    status: activeStatus,
    page,
    pageSize: DEFAULT_TICKET_PAGE_SIZE,
  });

  return (
    <div className="container py-5" style={{ maxWidth: 1120 }}>
      <BuyerNavTabs active="tickets" />

      <div className="mb-4">
        <h1 className="tc-section-title mb-2">Vé của tôi</h1>
        <p className="text-secondary mb-0">
          Quản lý ví vé điện tử và mở mã QR được ký bảo mật khi check-in tại cổng sự kiện.
        </p>
      </div>

      <nav className="tc-buyer-filter mb-3" aria-label="Lọc vé theo trạng thái">
        {TICKET_FILTER_TABS.map((tab) => {
          const isCurrent = tab.key === "ALL" ? !activeStatus : activeStatus === tab.key;
          const href = tab.key === "ALL" ? buildTicketsHref() : buildTicketsHref(tab.key);
          return (
            <Link
              key={tab.key}
              href={href}
              aria-current={isCurrent ? "page" : undefined}
              className={`tc-buyer-filter-tab${isCurrent ? " is-active" : ""}`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <p className="small text-secondary mb-3 tc-tabular">{result.total} vé</p>

      {result.items.length === 0 ? (
        <div className="tc-panel text-center py-5">
          <i
            className="fa-solid fa-ticket fa-2x text-secondary mb-3 opacity-50"
            aria-hidden="true"
          />
          <h2 className="h5 fw-bold mb-2">Chưa có vé nào</h2>
          <p className="text-secondary mb-4">
            {activeStatus
              ? "Không có vé nào ở trạng thái đã chọn."
              : "Các vé điện tử sau khi thanh toán thành công sẽ xuất hiện tại đây."}
          </p>
          <div className="d-flex flex-wrap justify-content-center gap-2">
            {activeStatus ? (
              <Link
                href="/me/tickets"
                className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
              >
                Xem tất cả vé
              </Link>
            ) : null}
            <Link
              href="/"
              className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
            >
              Khám phá sự kiện
            </Link>
          </div>
        </div>
      ) : (
        <div className="row g-4">
          {result.items.map((ticket) => (
            <div key={ticket.id} className="col-md-6 col-lg-4">
              <article
                className={`tc-ticket-card${
                  ticket.status === "ACTIVE" ? " tc-ticket-card-active" : ""
                }`}
              >
                <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
                  <span className="tc-mono small text-secondary fw-semibold">
                    {ticket.ticketCode}
                  </span>
                  <StatusPill
                    status={ticket.status}
                    label={TICKET_STATUS_LABEL[ticket.status]}
                  />
                </div>

                <h2 className="h5 fw-bold mb-2 lh-sm">
                  <Link
                    href={`/me/tickets/${ticket.id}`}
                    className="text-dark text-decoration-none"
                  >
                    {ticket.eventTitle}
                  </Link>
                </h2>

                <p className="small text-secondary mb-1 tc-tabular">
                  <i className="fa-regular fa-clock me-2" aria-hidden="true" />
                  {formatVnDateTime(ticket.startTime)}
                </p>
                <p
                  className="small text-secondary mb-3 text-truncate"
                  title={ticket.venueName}
                >
                  <i className="fa-solid fa-location-dot me-2" aria-hidden="true" />
                  {ticket.venueName}
                </p>

                <div className="bg-light border p-3 mb-3 small">
                  <div className="d-flex justify-content-between gap-2 mb-1">
                    <span className="text-secondary">Khu vực</span>
                    <strong className="text-dark text-end">{ticket.zoneName}</strong>
                  </div>
                  <div className="d-flex justify-content-between gap-2">
                    <span className="text-secondary">Chỗ ngồi</span>
                    <strong className="text-dark text-end tc-mono">
                      {ticket.seatLabel ?? "Vé tự do"}
                    </strong>
                  </div>
                </div>

                <div className="mt-auto pt-3 border-top d-flex align-items-center justify-content-between gap-2">
                  <div>
                    <span className="small text-secondary d-block">Giá vé</span>
                    <span className="tc-price tc-tabular">{formatVnd(ticket.paidAmount)}</span>
                  </div>
                  <Link
                    href={`/me/tickets/${ticket.id}`}
                    className="btn btn-tc-dark btn-sm px-3 d-inline-flex align-items-center gap-2 text-nowrap"
                  >
                    <i className="fa-solid fa-qrcode" aria-hidden="true" />
                    <span>Xem vé &amp; Mã QR</span>
                  </Link>
                </div>
              </article>
            </div>
          ))}
        </div>
      )}

      <Pagination
        currentPage={result.page}
        totalPages={result.totalPages}
        buildHref={(targetPage) => buildTicketsHref(activeStatus, targetPage)}
        className="mt-4"
      />
    </div>
  );
}
