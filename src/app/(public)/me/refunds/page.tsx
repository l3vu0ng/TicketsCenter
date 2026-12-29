import type { Metadata } from "next";
import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import { BuyerNavTabs } from "@/features/purchase/components/BuyerNavTabs";
import { DEFAULT_BUYER_PAGE_SIZE, parsePageParam } from "@/features/purchase/buyer-queries";
import { BuyerRefundsList } from "@/features/refund/components/BuyerRefundsList";
import { listBuyerRefunds } from "@/features/refund/queries";
import { parseRefundStatusFilter, type RefundStatus } from "@/features/refund/validators";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Yêu cầu hoàn vé của tôi",
};

interface BuyerRefundsPageProps {
  searchParams: Promise<{
    status?: string | string[];
    page?: string | string[];
    submitted?: string | string[];
  }>;
}

const REFUND_FILTER_TABS: Array<{ key: RefundStatus | "ALL"; label: string }> = [
  { key: "ALL", label: "Tất cả" },
  { key: "REQUESTED", label: "Chờ duyệt" },
  { key: "PROCESSING", label: "Đang xử lý" },
  { key: "RETRYABLE", label: "Thử lại" },
  { key: "COMPLETED", label: "Hoàn tất" },
  { key: "REJECTED", label: "Đã từ chối" },
];

function buildRefundsHref(status?: RefundStatus, page?: number): string {
  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  if (page && page > 1) qs.set("page", String(page));
  const query = qs.toString();
  return query ? `/me/refunds?${query}` : "/me/refunds";
}

export default async function BuyerRefundsPage({ searchParams }: BuyerRefundsPageProps) {
  const user = await requireUser({ redirectOnFail: true });
  const sp = await searchParams;

  const activeStatus = parseRefundStatusFilter(sp.status);
  const page = parsePageParam(sp.page);
  const submitted = (Array.isArray(sp.submitted) ? sp.submitted[0] : sp.submitted) === "1";

  const result = await listBuyerRefunds(user.id, {
    status: activeStatus,
    page,
    pageSize: DEFAULT_BUYER_PAGE_SIZE,
  });

  const serializedItems = result.items.map((item) => ({
    ...item,
    eventArchivedAt: item.eventArchivedAt ? item.eventArchivedAt.toISOString() : null,
    eventStartTime: item.eventStartTime.toISOString(),
    createdAt: item.createdAt.toISOString(),
    decidedAt: item.decidedAt ? item.decidedAt.toISOString() : null,
    processedAt: item.processedAt ? item.processedAt.toISOString() : null,
  }));

  return (
    <div className="container py-5" style={{ maxWidth: 960 }}>
      <BuyerNavTabs active="refunds" />

      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
        <div>
          <h1 className="tc-section-title mb-2">Yêu cầu hoàn vé của tôi</h1>
          <p className="text-secondary mb-0">
            Theo dõi trạng thái xử lý yêu cầu hoàn vé và các khoản bồi hoàn tự động từ
            TicketsCenter.
          </p>
        </div>
        <Link
          href="/me/refunds/new"
          className="btn btn-tc-primary px-4 d-inline-flex align-items-center gap-2"
          style={{ minHeight: 44 }}
        >
          <i className="fa-solid fa-plus" aria-hidden="true" />
          <span>Gửi yêu cầu hoàn vé</span>
        </Link>
      </div>

      {submitted ? (
        <div
          className="mb-4 px-3 py-3 small fw-semibold"
          style={{
            background: "var(--status-success-bg)",
            color: "var(--status-success-fg)",
            border: "1px solid var(--status-success-bd)",
            borderRadius: 0,
          }}
          role="status"
        >
          Đã gửi yêu cầu hoàn vé thành công. Vé được chọn đã chuyển sang trạng thái chờ hoàn tiền
          và đang đợi quản trị viên phê duyệt.
        </div>
      ) : null}

      <nav className="tc-buyer-filter mb-3" aria-label="Lọc yêu cầu hoàn vé theo trạng thái">
        {REFUND_FILTER_TABS.map((tab) => {
          const isCurrent = tab.key === "ALL" ? !activeStatus : activeStatus === tab.key;
          const href = tab.key === "ALL" ? buildRefundsHref() : buildRefundsHref(tab.key);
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

      <p className="small text-secondary mb-3 tc-tabular">
        {result.total} yêu cầu · Trang {result.page}/{result.totalPages}
      </p>

      {serializedItems.length === 0 ? (
        <div className="tc-panel text-center py-5">
          <i
            className="fa-solid fa-rotate-left fa-2x text-secondary mb-3 opacity-50"
            aria-hidden="true"
          />
          <h2 className="h5 fw-bold mb-2">Chưa có yêu cầu hoàn vé phù hợp</h2>
          <p className="text-secondary mb-4">
            {activeStatus
              ? "Không tìm thấy yêu cầu nào ở trạng thái đã chọn."
              : "Bạn có thể gửi yêu cầu hoàn vé trước giờ bắt đầu sự kiện đối với các vé chưa sử dụng."}
          </p>
          <div className="d-flex flex-wrap justify-content-center gap-2">
            {activeStatus ? (
              <Link
                href="/me/refunds"
                className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
              >
                Xem tất cả yêu cầu
              </Link>
            ) : null}
            <Link
              href="/me/refunds/new"
              className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
            >
              Gửi yêu cầu hoàn vé
            </Link>
          </div>
        </div>
      ) : (
        <BuyerRefundsList items={serializedItems} />
      )}

      <Pagination
        currentPage={result.page}
        totalPages={result.totalPages}
        buildHref={(targetPage) => buildRefundsHref(activeStatus, targetPage)}
        className="mt-4"
      />
    </div>
  );
}
