"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pagination } from "@/components/Pagination";
import { StatusPill } from "@/components/StatusPill";
import { formatCurrencyVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import {
  ADMIN_REFUND_PAGE_SIZES,
  type AdminRefundPageSize,
  getRefundPurposeLabel,
  getRefundStatusLabel,
  type RefundPurpose,
  type RefundStatus,
} from "../validators";

export interface SerializedAdminRefundListItem {
  id: string;
  orderId: string;
  orderCode: string;
  purpose: RefundPurpose;
  reasonType: string | null;
  amount: number;
  status: RefundStatus;
  createdAt: string;
  processedAt: string | null;
  buyerName: string;
  buyerEmail: string;
  requesterName: string | null;
  requesterEmail: string | null;
  eventId: string;
  eventTitle: string;
  ticketCount: number;
  attemptCount: number;
}

interface AdminRefundsListProps {
  items: SerializedAdminRefundListItem[];
  total: number;
  page: number;
  pageSize: AdminRefundPageSize;
  totalPages: number;
  statusFilter: RefundStatus | "";
  purposeFilter: RefundPurpose | "";
}

const STATUS_TABS: Array<{ key: RefundStatus | ""; label: string }> = [
  { key: "", label: "Tất cả" },
  { key: "REQUESTED", label: "Chờ duyệt" },
  { key: "RETRYABLE", label: "Thử lại" },
  { key: "PROCESSING", label: "Đang xử lý" },
  { key: "NEEDS_RECONCILIATION", label: "Cần đối soát" },
  { key: "COMPLETED", label: "Hoàn tất" },
  { key: "REJECTED", label: "Từ chối" },
];

function buildAdminRefundsHref(params: {
  status?: string;
  purpose?: string;
  pageSize?: number;
  page?: number;
}): string {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.purpose) qs.set("purpose", params.purpose);
  if (params.pageSize && params.pageSize !== 20) qs.set("pageSize", String(params.pageSize));
  if (params.page && params.page > 1) qs.set("page", String(params.page));
  const query = qs.toString();
  return query ? `/admin/refunds?${query}` : "/admin/refunds";
}

export function AdminRefundsList({
  items,
  total,
  page,
  pageSize,
  totalPages,
  statusFilter,
  purposeFilter,
}: AdminRefundsListProps) {
  const router = useRouter();

  function applyFilters(nextPurpose: string, nextPageSize: number) {
    router.push(
      buildAdminRefundsHref({
        status: statusFilter,
        purpose: nextPurpose,
        pageSize: nextPageSize,
        page: 1,
      }),
    );
  }

  return (
    <div>
      {/* Status Tabs */}
      <nav className="tc-buyer-filter mb-3" aria-label="Lọc yêu cầu hoàn tiền theo trạng thái">
        {STATUS_TABS.map((tab) => {
          const isActive = statusFilter === tab.key;
          return (
            <Link
              key={tab.key || "ALL"}
              href={buildAdminRefundsHref({
                status: tab.key,
                purpose: purposeFilter,
                pageSize,
                page: 1,
              })}
              aria-current={isActive ? "page" : undefined}
              className={`tc-buyer-filter-tab${isActive ? " is-active" : ""}`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {/* Secondary Filters: Purpose + Unified PageSize (20/50/100) */}
      <div className="tc-panel p-3 mb-3 d-flex flex-wrap align-items-end justify-content-between gap-3">
        <div className="d-flex flex-wrap align-items-end gap-3">
          <div>
            <label htmlFor="admin-refund-purpose" className="form-label small fw-semibold mb-1">
              Loại hoàn tiền
            </label>
            <select
              id="admin-refund-purpose"
              className="form-select"
              style={{ minHeight: 44, minWidth: 210, borderRadius: 0 }}
              value={purposeFilter}
              onChange={(e) => applyFilters(e.target.value, pageSize)}
            >
              <option value="">Tất cả loại</option>
              <option value="CUSTOMER_REFUND">Hoàn vé khách</option>
              <option value="PAYMENT_COMPENSATION">Bồi hoàn thanh toán</option>
            </select>
          </div>

          <div>
            <label htmlFor="admin-refund-pagesize" className="form-label small fw-semibold mb-1">
              Số dòng / trang
            </label>
            <select
              id="admin-refund-pagesize"
              className="form-select tc-tabular"
              style={{ minHeight: 44, minWidth: 120, borderRadius: 0 }}
              value={pageSize}
              onChange={(e) => applyFilters(purposeFilter, Number(e.target.value))}
            >
              {ADMIN_REFUND_PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size} dòng
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="small text-secondary mb-0 tc-tabular">
          <strong>{total.toLocaleString("vi-VN")}</strong> hồ sơ · Trang {page}/{totalPages}
        </p>
      </div>

      {/* Table */}
      <div className="tc-panel p-0">
        {items.length === 0 ? (
          <div className="text-center py-5 px-3">
            <i
              className="fa-solid fa-rotate-left fa-2x text-secondary mb-3 opacity-50"
              aria-hidden="true"
            />
            <h2 className="h5 fw-bold mb-2">Không có hồ sơ hoàn tiền phù hợp</h2>
            <p className="small text-secondary mb-3">
              Thử đổi bộ lọc trạng thái hoặc loại hoàn tiền để xem thêm hồ sơ.
            </p>
            {statusFilter || purposeFilter ? (
              <Link
                href="/admin/refunds"
                className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
              >
                Xóa bộ lọc
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Mã hoàn / Đơn</th>
                  <th scope="col">Loại</th>
                  <th scope="col">Người mua</th>
                  <th scope="col">Sự kiện</th>
                  <th scope="col" className="text-center">
                    Số vé
                  </th>
                  <th scope="col" className="text-end">
                    Số tiền
                  </th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Ngày yêu cầu</th>
                  <th scope="col" className="text-end">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <span className="tc-mono fw-semibold d-block">
                        REF-{item.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span className="tc-mono text-secondary">{item.orderCode}</span>
                    </td>
                    <td>
                      <span className="text-dark">{getRefundPurposeLabel(item.purpose)}</span>
                    </td>
                    <td>
                      <strong className="d-block">{item.buyerName}</strong>
                      <span className="text-secondary">{item.buyerEmail}</span>
                    </td>
                    <td>{item.eventTitle}</td>
                    <td className="text-center tc-tabular">
                      {item.purpose === "PAYMENT_COMPENSATION" ? "—" : item.ticketCount}
                    </td>
                    <td className="text-end fw-semibold tc-tabular">
                      {formatCurrencyVnd(item.amount)}
                    </td>
                    <td>
                      <StatusPill
                        status={item.status}
                        label={getRefundStatusLabel(item.status)}
                      />
                    </td>
                    <td className="tc-tabular text-secondary text-nowrap">
                      {formatVnDateTime(item.createdAt)}
                    </td>
                    <td className="text-end">
                      <Link
                        href={`/admin/refunds/${item.id}`}
                        className="btn btn-tc-outline px-3 d-inline-flex align-items-center text-nowrap"
                        style={{ minHeight: 44 }}
                      >
                        Xem &amp; xử lý
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Pagination
        currentPage={page}
        totalPages={totalPages}
        buildHref={(targetPage) =>
          buildAdminRefundsHref({
            status: statusFilter,
            purpose: purposeFilter,
            pageSize,
            page: targetPage,
          })
        }
        className="mt-4"
      />
    </div>
  );
}
