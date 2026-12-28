"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { StatusPill } from "@/components/StatusPill";
import { formatVnd } from "@/lib/money";
import { completeMockPaymentAction } from "../actions";

export interface MockPaymentPanelProps {
  txnRef: string;
  orderId: string;
  orderCode: string;
  eventTitle: string;
  eventStartLabel: string;
  venueName: string;
  amount: number;
  paymentStatus: "PENDING" | "CAPTURED" | "FAILED" | "UNKNOWN";
  orderStatus: "PENDING_PAYMENT" | "PAID" | "CANCELLED" | "EXPIRED";
  holdExpiresAtLabel: string;
}

export function MockPaymentPanel({
  txnRef,
  orderId,
  orderCode,
  eventTitle,
  eventStartLabel,
  venueName,
  amount,
  paymentStatus,
  orderStatus,
  holdExpiresAtLabel,
}: MockPaymentPanelProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const canSimulate = paymentStatus === "PENDING" || paymentStatus === "UNKNOWN";

  function handleSimulate(outcome: "SUCCESS" | "FAIL") {
    setError(null);
    startTransition(async () => {
      const res = await completeMockPaymentAction({ txnRef, outcome });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.push(`/payments/result?orderId=${encodeURIComponent(res.data.orderId)}`);
      router.refresh();
    });
  }

  return (
    <div className="tc-panel tc-panel-accent">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom">
        <div>
          <span className="small text-uppercase fw-bold text-secondary d-block">
            Cổng thanh toán mô phỏng
          </span>
          <h1 className="h4 fw-bold mb-0 mt-1">Giả lập giao dịch MOCK</h1>
        </div>
        <StatusPill status="PENDING" label="MOCK" variant="amber" />
      </div>

      <p className="small text-secondary mb-4">
        Trang này chỉ hiển thị trong môi trường phát triển/thử nghiệm (<code>PAYMENT_PROVIDER=mock</code>)
        và gọi cùng luồng xác nhận thanh toán idempotent như webhook payOS thật.
      </p>

      <dl className="row g-2 small mb-4">
        <dt className="col-sm-4 text-secondary">Mã đơn hàng</dt>
        <dd className="col-sm-8 font-monospace fw-bold mb-1">{orderCode}</dd>

        <dt className="col-sm-4 text-secondary">Mã giao dịch</dt>
        <dd className="col-sm-8 font-monospace mb-1">{txnRef}</dd>

        <dt className="col-sm-4 text-secondary">Sự kiện</dt>
        <dd className="col-sm-8 fw-semibold mb-1">{eventTitle}</dd>

        <dt className="col-sm-4 text-secondary">Thời gian &amp; Địa điểm</dt>
        <dd className="col-sm-8 mb-1 tc-tabular">
          {eventStartLabel} · {venueName}
        </dd>

        <dt className="col-sm-4 text-secondary">Hạn giữ chỗ</dt>
        <dd className="col-sm-8 mb-1 tc-tabular">{holdExpiresAtLabel}</dd>

        <dt className="col-sm-4 text-secondary">Trạng thái giao dịch</dt>
        <dd className="col-sm-8 mb-1">
          <StatusPill status={paymentStatus} />{" "}
          <span className="text-secondary ms-2 me-1">Đơn hàng:</span>
          <StatusPill status={orderStatus} />
        </dd>

        <dt className="col-sm-4 text-secondary fw-bold pt-2 border-top mt-2">
          Số tiền thanh toán
        </dt>
        <dd className="col-sm-8 pt-2 border-top mt-2 mb-0">
          <span className="tc-price fs-4 tc-tabular">{formatVnd(amount)}</span>
        </dd>
      </dl>

      {error ? (
        <div className="alert alert-danger py-2 small mb-3" role="alert">
          {error}
        </div>
      ) : null}

      {canSimulate ? (
        <div className="d-grid gap-2">
          <button
            type="button"
            className="btn btn-tc-primary fw-bold"
            disabled={isPending}
            onClick={() => handleSimulate("SUCCESS")}
          >
            {isPending ? "Đang xác nhận..." : "Giả lập thanh toán thành công"}
          </button>
          <button
            type="button"
            className="btn btn-tc-outline"
            disabled={isPending}
            onClick={() => handleSimulate("FAIL")}
          >
            Giả lập hủy / thất bại
          </button>
        </div>
      ) : (
        <div className="d-grid gap-2">
          <div className="alert alert-secondary small mb-2">
            Giao dịch này đã kết thúc và không thể mô phỏng lại.
          </div>
          <Link
            href={`/payments/result?orderId=${encodeURIComponent(orderId)}`}
            className="btn btn-tc-dark d-inline-flex align-items-center justify-content-center"
          >
            Xem kết quả thanh toán
          </Link>
        </div>
      )}
    </div>
  );
}
