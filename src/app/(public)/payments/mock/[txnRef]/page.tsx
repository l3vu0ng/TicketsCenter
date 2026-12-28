import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MockPaymentPanel } from "@/features/payment/components/MockPaymentPanel";
import { getMockPaymentViewForUser } from "@/features/payment/service";
import { getEnv } from "@/lib/env";
import { requireUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Giả lập thanh toán (MOCK)",
};

interface MockPaymentPageProps {
  params: Promise<{ txnRef: string }>;
}

export default async function MockPaymentPage({ params }: MockPaymentPageProps) {
  if (getEnv().PAYMENT_PROVIDER !== "mock") {
    notFound();
  }

  const user = await requireUser({ redirectOnFail: true });
  const { txnRef } = await params;
  const view = await getMockPaymentViewForUser(user.id, txnRef);

  if (!view) {
    notFound();
  }

  return (
    <div className="container py-5" style={{ maxWidth: 640 }}>
      <MockPaymentPanel
        txnRef={view.txnRef}
        orderId={view.orderId}
        orderCode={view.orderCode}
        eventTitle={view.eventTitle}
        eventStartLabel={formatVnDateTime(view.eventStartTime)}
        venueName={view.venueName}
        amount={view.amount}
        paymentStatus={view.paymentStatus}
        orderStatus={view.orderStatus}
        holdExpiresAtLabel={formatVnDateTime(view.holdExpiresAt)}
      />
    </div>
  );
}
