import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminRefundReviewPanel } from "@/features/refund/components/AdminRefundReviewPanel";
import { getAdminRefundDetail } from "@/features/refund/queries";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Xử lý yêu cầu hoàn tiền",
};

interface AdminRefundDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function AdminRefundDetailPage({ params }: AdminRefundDetailPageProps) {
  await requireAdmin({ redirectOnFail: true });
  const { id } = await params;

  const detail = await getAdminRefundDetail(id);
  if (!detail) {
    notFound();
  }

  const serialized = {
    ...detail,
    createdAt: detail.createdAt.toISOString(),
    updatedAt: detail.updatedAt.toISOString(),
    decidedAt: detail.decidedAt ? detail.decidedAt.toISOString() : null,
    processedAt: detail.processedAt ? detail.processedAt.toISOString() : null,
    order: {
      ...detail.order,
      paidAt: detail.order.paidAt ? detail.order.paidAt.toISOString() : null,
      createdAt: detail.order.createdAt.toISOString(),
    },
    payment: detail.payment
      ? {
          ...detail.payment,
          capturedAt: detail.payment.capturedAt ? detail.payment.capturedAt.toISOString() : null,
        }
      : null,
    event: {
      ...detail.event,
      startTime: detail.event.startTime.toISOString(),
      endTime: detail.event.endTime.toISOString(),
      archivedAt: detail.event.archivedAt ? detail.event.archivedAt.toISOString() : null,
    },
    transfers: detail.transfers.map((tr) => ({
      ...tr,
      createdAt: tr.createdAt.toISOString(),
      processedAt: tr.processedAt ? tr.processedAt.toISOString() : null,
    })),
  };

  return (
    <div>
      <div className="mb-3">
        <Link
          href="/admin/refunds"
          className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center gap-2"
          style={{ minHeight: 44 }}
        >
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          <span>Danh sách hoàn tiền</span>
        </Link>
      </div>

      <div className="mb-4 pb-3 border-bottom">
        <h1 className="tc-section-title mb-2">Xử lý yêu cầu hoàn tiền</h1>
        <p className="small text-secondary mb-0">
          Kiểm tra thông tin đơn hàng, hạn mức thanh toán gốc, danh sách vé và lịch sử chuyển tiền
          trước khi phê duyệt, từ chối hoặc thử lại.
        </p>
      </div>

      <AdminRefundReviewPanel detail={serialized} />
    </div>
  );
}
