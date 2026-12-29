import type { Metadata } from "next";
import Link from "next/link";
import { BuyerNavTabs } from "@/features/purchase/components/BuyerNavTabs";
import { RefundRequestForm } from "@/features/refund/components/RefundRequestForm";
import { listRefundEligibleOrdersForBuyer } from "@/features/refund/queries";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gửi yêu cầu hoàn vé",
};

interface NewRefundPageProps {
  searchParams: Promise<{ orderId?: string | string[] }>;
}

export default async function NewBuyerRefundPage({ searchParams }: NewRefundPageProps) {
  const user = await requireUser({ redirectOnFail: true });
  const sp = await searchParams;
  const rawOrderId = Array.isArray(sp.orderId) ? sp.orderId[0] : sp.orderId;

  const { orders, selectedOrderId } = await listRefundEligibleOrdersForBuyer(user.id, rawOrderId);

  const serializedOrders = orders.map((order) => ({
    ...order,
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    eventStartTime: order.eventStartTime.toISOString(),
  }));

  return (
    <div className="container py-4 py-md-5 tc-buyer-shell">
      <BuyerNavTabs active="refunds" />

      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Gửi yêu cầu hoàn vé</h1>
          <p className="small text-secondary mb-0">
            Áp dụng trước giờ bắt đầu sự kiện với vé chưa sử dụng (tối đa 8 vé mỗi yêu cầu, hoàn theo số tiền thực trả).
          </p>
        </div>
        <Link href="/me/refunds" className="btn btn-tc-outline px-3">
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          <span>Yêu cầu của tôi</span>
        </Link>
      </div>

      {serializedOrders.length === 0 ? (
        <div className="tc-panel text-center py-5">
          <i
            className="fa-solid fa-ticket fa-2x text-secondary mb-3 opacity-50"
            aria-hidden="true"
          />
          <h2 className="h5 fw-bold mb-2">Không có đơn hàng đủ điều kiện hoàn vé</h2>
          <p className="text-secondary mb-4">
            Hiện bạn không có đơn hàng đã thanh toán nào có vé hoạt động trước giờ bắt đầu của sự
            kiện đang mở.
          </p>
          <div className="d-flex flex-wrap justify-content-center gap-2">
            <Link
              href="/me/orders"
              className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
            >
              Xem đơn hàng của tôi
            </Link>
            <Link
              href="/"
              className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
            >
              Khám phá sự kiện
            </Link>
          </div>
        </div>
      ) : (
        <RefundRequestForm orders={serializedOrders} initialOrderId={selectedOrderId} />
      )}
    </div>
  );
}
