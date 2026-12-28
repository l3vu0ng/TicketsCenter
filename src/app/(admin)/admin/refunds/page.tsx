import type { Metadata } from "next";
import { parsePageParam } from "@/features/purchase/buyer-queries";
import { AdminRefundsList } from "@/features/refund/components/AdminRefundsList";
import { listAdminRefunds } from "@/features/refund/queries";
import {
  normalizeAdminRefundPageSize,
  parseRefundPurposeFilter,
  parseRefundStatusFilter,
} from "@/features/refund/validators";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Yêu cầu hoàn tiền",
};

interface AdminRefundsPageProps {
  searchParams: Promise<{
    status?: string | string[];
    purpose?: string | string[];
    page?: string | string[];
    pageSize?: string | string[];
  }>;
}

export default async function AdminRefundsPage({ searchParams }: AdminRefundsPageProps) {
  await requireAdmin({ redirectOnFail: true });
  const sp = await searchParams;

  const statusFilter = parseRefundStatusFilter(sp.status);
  const purposeFilter = parseRefundPurposeFilter(sp.purpose);
  const page = parsePageParam(sp.page);
  const pageSize = normalizeAdminRefundPageSize(sp.pageSize);

  const result = await listAdminRefunds({
    status: statusFilter,
    purpose: purposeFilter,
    page,
    pageSize,
  });

  const serializedItems = result.items.map((item) => ({
    ...item,
    createdAt: item.createdAt.toISOString(),
    processedAt: item.processedAt ? item.processedAt.toISOString() : null,
  }));

  return (
    <div>
      <div className="mb-4 pb-3 border-bottom">
        <h1 className="tc-section-title mb-2">Yêu cầu hoàn tiền</h1>
        <p className="small text-secondary mb-0">
          Duyệt hồ sơ hoàn vé khách hàng, xử lý bồi hoàn thanh toán đến muộn/trùng lặp và theo dõi
          từng lần chuyển tiền qua cổng hoàn tiền mô phỏng.
        </p>
      </div>

      <AdminRefundsList
        items={serializedItems}
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
        totalPages={result.totalPages}
        statusFilter={statusFilter ?? ""}
        purposeFilter={purposeFilter ?? ""}
      />
    </div>
  );
}
