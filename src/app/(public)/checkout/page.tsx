import type { Metadata } from "next";
import Link from "next/link";
import { CheckoutWorkbench } from "@/features/purchase/components/CheckoutWorkbench";
import { ensureOrderForActiveHold } from "@/features/purchase/order-service";
import { getEnv } from "@/lib/env";
import { requireVerifiedUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Xác nhận & Thanh toán",
};

export default async function CheckoutPage() {
  const user = await requireVerifiedUser({ redirectOnFail: true });
  const order = await ensureOrderForActiveHold(user.id);

  if (!order) {
    return (
      <div className="container py-5" style={{ maxWidth: 680 }}>
        <div className="tc-panel tc-panel-accent text-center py-5">
          <div className="mb-3 text-secondary">
            <i className="fa-regular fa-clock fa-3x" aria-hidden="true" />
          </div>
          <h1 className="h3 fw-bold mb-2">Không có lượt giữ chỗ đang hoạt động</h1>
          <p className="text-secondary mb-4">
            Lượt giữ chỗ của bạn có thể đã hết hạn sau 10 phút, đã được thanh toán hoặc đã bị
            hủy. Hãy chọn lại sự kiện và vị trí bạn muốn đặt.
          </p>
          <div className="d-flex flex-wrap justify-content-center gap-2">
            <Link
              href="/"
              className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
            >
              Khám phá sự kiện
            </Link>
            <Link
              href="/me/orders"
              className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
            >
              Đơn hàng của tôi
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const env = getEnv();
  const serverNowIso = new Date().toISOString();

  return (
    <CheckoutWorkbench
      orderId={order.orderId}
      orderCode={order.orderCode}
      holdId={order.holdId}
      holdExpiresAtIso={order.holdExpiresAt.toISOString()}
      serverNowIso={serverNowIso}
      eventId={order.eventId}
      eventTitle={order.eventTitle}
      eventStartLabel={formatVnDateTime(order.eventStartTime)}
      eventEndLabel={formatVnDateTime(order.eventEndTime)}
      venueName={order.venueName}
      venueAddress={order.venueAddress}
      organizationName={order.organizationName}
      items={order.items.map((item) => ({
        id: item.id,
        zoneName: item.zoneName,
        seatLabel: item.seatLabel,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
      }))}
      totalQuantity={order.totalQuantity}
      subtotalAmount={order.subtotalAmount}
      discountAmount={order.discountAmount}
      totalAmount={order.totalAmount}
      appliedCouponCode={order.appliedCoupon?.code ?? null}
      suggestedCoupons={order.suggestedCoupons.map((c) => ({
        id: c.id,
        code: c.code,
        discountAmount: c.discountAmount,
        remainingUses: c.remainingUses,
      }))}
      hasPendingPayment={order.hasPendingPayment}
      pendingPaymentProvider={order.pendingPayment?.provider ?? null}
      activeProvider={env.PAYMENT_PROVIDER}
    />
  );
}
