import type { Metadata } from "next";
import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import { StatusPill } from "@/components/StatusPill";
import {
  DEFAULT_BUYER_PAGE_SIZE,
  listBuyerOrders,
  parseOrderStatusFilter,
  parsePageParam,
  type OrderStatus,
} from "@/features/purchase/buyer-queries";
import { BuyerNavTabs } from "@/features/purchase/components/BuyerNavTabs";
import { formatVnd } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Đơn hàng của tôi",
};

interface OrdersPageProps {
  searchParams: Promise<{ status?: string | string[]; page?: string | string[] }>;
}

const ORDER_FILTER_TABS: Array<{ key: OrderStatus | "ALL"; label: string }> = [
  { key: "ALL", label: "Tất cả" },
  { key: "PENDING_PAYMENT", label: "Chờ thanh toán" },
  { key: "PAID", label: "Đã thanh toán" },
  { key: "CANCELLED", label: "Đã hủy" },
  { key: "EXPIRED", label: "Hết hạn" },
];

function buildOrdersHref(status?: OrderStatus, page?: number): string {
  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  if (page && page > 1) qs.set("page", String(page));
  const query = qs.toString();
  return query ? `/me/orders?${query}` : "/me/orders";
}

function getProviderLabel(provider: "PAYOS" | "MOCK"): string {
  return provider === "PAYOS" ? "payOS (VietQR)" : "Thanh toán thử nghiệm";
}

export default async function BuyerOrdersPage({ searchParams }: OrdersPageProps) {
  const user = await requireUser({ redirectOnFail: true });
  const sp = await searchParams;

  const rawStatus = Array.isArray(sp.status) ? sp.status[0] : sp.status;
  const activeStatus = parseOrderStatusFilter(rawStatus);
  const page = parsePageParam(sp.page);

  const result = await listBuyerOrders(user.id, {
    status: activeStatus,
    page,
    pageSize: DEFAULT_BUYER_PAGE_SIZE,
  });

  return (
    <div className="container py-5" style={{ maxWidth: 960 }}>
      <BuyerNavTabs active="orders" />

      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
        <div>
          <h1 className="tc-section-title mb-2">Đơn hàng của tôi</h1>
          <p className="text-secondary mb-0">
            Theo dõi trạng thái thanh toán, lịch sử giao dịch và vé đã phát hành.
          </p>
        </div>
        <Link
          href="/me/tickets"
          className="btn btn-tc-outline px-3 d-inline-flex align-items-center gap-2"
        >
          <i className="fa-solid fa-ticket" aria-hidden="true" />
          <span>Vé của tôi</span>
        </Link>
      </div>

      <nav className="tc-buyer-filter mb-3" aria-label="Lọc đơn hàng theo trạng thái">
        {ORDER_FILTER_TABS.map((tab) => {
          const isCurrent = tab.key === "ALL" ? !activeStatus : activeStatus === tab.key;
          const href = tab.key === "ALL" ? buildOrdersHref() : buildOrdersHref(tab.key);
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

      <p className="small text-secondary mb-3 tc-tabular">{result.total} đơn hàng</p>

      {result.items.length === 0 ? (
        <div className="tc-panel text-center py-5">
          <i
            className="fa-solid fa-receipt fa-2x text-secondary mb-3 opacity-50"
            aria-hidden="true"
          />
          <h2 className="h5 fw-bold mb-2">Chưa có đơn hàng phù hợp</h2>
          <p className="text-secondary mb-4">
            {activeStatus
              ? "Không tìm thấy đơn hàng nào ở trạng thái đã chọn."
              : "Sau khi giữ chỗ và đặt vé thành công, đơn hàng của bạn sẽ hiển thị tại đây."}
          </p>
          <div className="d-flex flex-wrap justify-content-center gap-2">
            {activeStatus ? (
              <Link
                href="/me/orders"
                className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
              >
                Xem tất cả đơn hàng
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
        <div className="d-flex flex-column gap-3">
          {result.items.map((order) => (
            <article key={order.id} className="tc-order-card">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pb-3 mb-3 border-bottom">
                <div className="d-flex flex-wrap align-items-center gap-3 small">
                  <span className="tc-mono fw-semibold text-dark">{order.orderCode}</span>
                  <span className="text-secondary tc-tabular">
                    <i className="fa-regular fa-clock me-1" aria-hidden="true" />
                    {formatVnDateTime(order.createdAt)}
                  </span>
                </div>
                <StatusPill status={order.status} />
              </div>

              <div className="row g-3 align-items-center">
                <div className="col-md-7">
                  <h2 className="h5 fw-bold mb-1">
                    <Link
                      href={`/me/orders/${order.id}`}
                      className="text-dark text-decoration-none"
                    >
                      {order.eventTitle}
                    </Link>
                  </h2>
                  <p className="small text-secondary mb-1">
                    <i className="fa-solid fa-location-dot me-2" aria-hidden="true" />
                    {order.venueName}
                  </p>
                  <p className="small text-secondary mb-2 tc-tabular">
                    <i className="fa-regular fa-calendar me-2" aria-hidden="true" />
                    {formatVnDateTime(order.startTime)}
                  </p>

                  <div className="d-flex flex-wrap align-items-center gap-2 small">
                    <span className="text-secondary fw-semibold tc-tabular">
                      {order.itemCount} vé
                    </span>
                    {order.couponCode ? (
                      <>
                        <span className="text-secondary" aria-hidden="true">·</span>
                        <span className="tc-mono text-dark">
                          <i className="fa-solid fa-tag text-secondary me-1" aria-hidden="true" />
                          {order.couponCode}
                        </span>
                      </>
                    ) : null}
                    {order.latestPayment ? (
                      <>
                        <span className="text-secondary" aria-hidden="true">·</span>
                        <span className="text-secondary">
                          {getProviderLabel(order.latestPayment.provider)}{" "}
                          <StatusPill status={order.latestPayment.status} />
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="col-md-5 text-md-end">
                  <div className="mb-3">
                    <span className="small text-secondary d-block">Tổng thanh toán</span>
                    <span className="tc-price fs-4 tc-tabular">
                      {formatVnd(order.totalAmount)}
                    </span>
                    {order.discountAmount > 0 ? (
                      <span className="small text-success d-block tc-tabular">
                        Đã giảm {formatVnd(order.discountAmount)}
                      </span>
                    ) : null}
                  </div>

                  <div className="d-flex flex-wrap justify-content-md-end gap-2">
                    {order.status === "PENDING_PAYMENT" ? (
                      order.holdActive ? (
                        <Link
                          href="/checkout"
                          className="btn btn-tc-primary px-3 d-inline-flex align-items-center"
                        >
                          Tiếp tục thanh toán
                        </Link>
                      ) : (
                        <Link
                          href={`/payments/result?orderId=${encodeURIComponent(order.id)}`}
                          className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
                        >
                          Kiểm tra trạng thái
                        </Link>
                      )
                    ) : null}
                    <Link
                      href={`/me/orders/${order.id}`}
                      className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
                    >
                      Chi tiết đơn hàng
                    </Link>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Pagination
        currentPage={result.page}
        totalPages={result.totalPages}
        buildHref={(targetPage) => buildOrdersHref(activeStatus, targetPage)}
        className="mt-4"
      />
    </div>
  );
}
