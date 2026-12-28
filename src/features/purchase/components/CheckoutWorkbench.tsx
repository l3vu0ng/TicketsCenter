"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import {
  applyCouponAction,
  initiatePaymentAction,
  removeCouponAction,
} from "@/features/payment/actions";
import { formatVnd } from "@/lib/money";
import { isSafeCheckoutRedirectUrl } from "@/lib/redirect";
import { cancelHoldAction } from "../actions";
import { HoldCountdownBar } from "./HoldCountdownBar";

export interface CheckoutWorkbenchItem {
  id: string;
  zoneName: string;
  seatLabel: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface CheckoutWorkbenchSuggestedCoupon {
  id: string;
  code: string;
  discountAmount: number;
  remainingUses: number;
}

export interface CheckoutWorkbenchProps {
  orderId: string;
  orderCode: string;
  holdId: string;
  holdExpiresAtIso: string;
  serverNowIso: string;
  eventId: string;
  eventTitle: string;
  eventStartLabel: string;
  eventEndLabel: string;
  venueName: string;
  venueAddress: string;
  organizationName: string;
  items: CheckoutWorkbenchItem[];
  totalQuantity: number;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  appliedCouponCode: string | null;
  suggestedCoupons: CheckoutWorkbenchSuggestedCoupon[];
  hasPendingPayment: boolean;
  pendingPaymentProvider: "PAYOS" | "MOCK" | null;
  activeProvider: "payos" | "mock";
}

export function CheckoutWorkbench({
  orderId,
  orderCode,
  holdId,
  holdExpiresAtIso,
  serverNowIso,
  eventId,
  eventTitle,
  eventStartLabel,
  eventEndLabel,
  venueName,
  venueAddress,
  organizationName,
  items,
  totalQuantity,
  subtotalAmount,
  discountAmount,
  totalAmount,
  appliedCouponCode,
  suggestedCoupons,
  hasPendingPayment,
  pendingPaymentProvider,
  activeProvider,
}: CheckoutWorkbenchProps) {
  const router = useRouter();
  const [couponInput, setCouponInput] = useState(appliedCouponCode ?? "");
  const [couponMessage, setCouponMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [isCouponPending, startCouponTransition] = useTransition();
  const [isPaymentPending, startPaymentTransition] = useTransition();
  const [isCancelPending, startCancelTransition] = useTransition();

  const couponControlsDisabled =
    hasPendingPayment || isCouponPending || isPaymentPending || subtotalAmount === 0;

  function applyCode(rawCode: string) {
    const trimmed = rawCode.trim();
    if (!trimmed) {
      setCouponMessage({ type: "error", text: "Vui lòng nhập mã giảm giá." });
      return;
    }
    setCouponMessage(null);
    setPaymentError(null);
    startCouponTransition(async () => {
      const res = await applyCouponAction({ orderId, couponCode: trimmed });
      if (!res.ok) {
        setCouponMessage({ type: "error", text: res.error });
        if (res.code === "ORDER_LOCKED_BY_PAYMENT" || res.code === "HOLD_EXPIRED") {
          router.refresh();
        }
        return;
      }
      setCouponInput(res.data.appliedCouponCode ?? trimmed.toUpperCase());
      setCouponMessage({
        type: "success",
        text: `Đã áp dụng mã ${res.data.appliedCouponCode ?? trimmed.toUpperCase()} — giảm ${formatVnd(res.data.discountAmount)}.`,
      });
      router.refresh();
    });
  }

  function handleCouponSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    applyCode(couponInput);
  }

  function handleRemoveCoupon() {
    setCouponMessage(null);
    setPaymentError(null);
    startCouponTransition(async () => {
      const res = await removeCouponAction({ orderId });
      if (!res.ok) {
        setCouponMessage({ type: "error", text: res.error });
        if (res.code === "ORDER_LOCKED_BY_PAYMENT" || res.code === "HOLD_EXPIRED") {
          router.refresh();
        }
        return;
      }
      setCouponInput("");
      setCouponMessage({ type: "success", text: "Đã gỡ mã giảm giá khỏi đơn hàng." });
      router.refresh();
    });
  }

  function handleInitiatePayment() {
    setPaymentError(null);
    startPaymentTransition(async () => {
      const res = await initiatePaymentAction({ orderId });
      if (!res.ok) {
        setPaymentError(res.error);
        router.refresh();
        return;
      }

      if (res.data.mode === "FREE_COMPLETED") {
        router.push(`/payments/result?orderId=${encodeURIComponent(res.data.orderId)}`);
        return;
      }

      if (!isSafeCheckoutRedirectUrl(res.data.checkoutUrl, window.location.origin)) {
        setPaymentError("Đường dẫn cổng thanh toán không hợp lệ hoặc không an toàn.");
        return;
      }

      window.location.assign(res.data.checkoutUrl);
    });
  }

  function handleConfirmCancelHold() {
    setCancelError(null);
    startCancelTransition(async () => {
      const res = await cancelHoldAction({ holdId });
      if (!res.ok) {
        setCancelError(res.error);
        return;
      }
      setCancelModalOpen(false);
      router.push(`/events/${eventId}`);
      router.refresh();
    });
  }

  const displayProvider =
    pendingPaymentProvider ?? (activeProvider === "payos" ? "PAYOS" : "MOCK");

  return (
    <>
      <HoldCountdownBar
        holdId={holdId}
        eventId={eventId}
        currentEventId={eventId}
        eventTitle={eventTitle}
        expiresAtIso={holdExpiresAtIso}
        serverNowIso={serverNowIso}
        totalQuantity={totalQuantity}
        subtotalAmount={subtotalAmount}
        hideCheckoutLink
      />

      <div className="container py-4 py-md-5">
        <nav aria-label="Đường dẫn trang" className="mb-3">
          <ol className="breadcrumb small mb-0">
            <li className="breadcrumb-item">
              <Link href="/" className="text-secondary text-decoration-none">
                Trang chủ
              </Link>
            </li>
            <li className="breadcrumb-item">
              <Link
                href={`/events/${eventId}`}
                className="text-secondary text-decoration-none"
              >
                {eventTitle}
              </Link>
            </li>
            <li className="breadcrumb-item active text-dark fw-semibold" aria-current="page">
              Thanh toán
            </li>
          </ol>
        </nav>

        <header className="mb-4">
          <h1 className="h2 fw-bold mb-1">Xác nhận &amp; Thanh toán</h1>
          <p className="text-secondary mb-0">
            Kiểm tra chi tiết vé, chọn mã ưu đãi và hoàn tất thanh toán trước khi hết thời gian
            giữ chỗ.
          </p>
        </header>

        <div className="row g-4 align-items-start">
          {/* Left column: Event & Itemized Order Summary */}
          <section className="col-lg-7" aria-labelledby="checkout-items-heading">
            <div className="tc-panel mb-4">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom">
                <div>
                  <span className="small text-secondary text-uppercase fw-bold d-block">
                    Mã đơn hàng
                  </span>
                  <span className="font-monospace fw-bold fs-5">{orderCode}</span>
                </div>
                <StatusPill status="PENDING_PAYMENT" />
              </div>

              <h2 id="checkout-items-heading" className="h5 fw-bold mb-2">
                {eventTitle}
              </h2>

              <dl className="row g-1 small text-secondary mb-4">
                <dt className="col-sm-3 fw-semibold text-dark">Thời gian</dt>
                <dd className="col-sm-9 mb-1 tc-tabular">
                  {eventStartLabel} — {eventEndLabel}
                </dd>
                <dt className="col-sm-3 fw-semibold text-dark">Địa điểm</dt>
                <dd className="col-sm-9 mb-1">
                  <strong className="text-dark">{venueName}</strong> — {venueAddress}
                </dd>
                <dt className="col-sm-3 fw-semibold text-dark">Ban tổ chức</dt>
                <dd className="col-sm-9 mb-0">{organizationName}</dd>
              </dl>

              <div className="table-responsive">
                <table className="table table-sm align-middle mb-0">
                  <thead className="table-light">
                    <tr>
                      <th scope="col" className="py-2">
                        Khu vực
                      </th>
                      <th scope="col" className="py-2">
                        Ghế / Số lượng
                      </th>
                      <th scope="col" className="py-2 text-end">
                        Đơn giá
                      </th>
                      <th scope="col" className="py-2 text-end">
                        Thành tiền
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 fw-semibold">{item.zoneName}</td>
                        <td className="py-2 tc-tabular">
                          {item.seatLabel ? (
                            <span className="font-monospace fw-semibold">
                              Ghế {item.seatLabel}
                            </span>
                          ) : (
                            <span>{item.quantity} vé đứng</span>
                          )}
                        </td>
                        <td className="py-2 text-end tc-tabular">
                          {formatVnd(item.unitPrice)}
                        </td>
                        <td className="py-2 text-end fw-semibold tc-tabular">
                          {formatVnd(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-3 mt-3 border-top">
                <Link
                  href={`/events/${eventId}`}
                  className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
                >
                  <i className="fa-solid fa-arrow-left me-2" aria-hidden="true" />
                  Xem lại sự kiện
                </Link>
                <button
                  type="button"
                  className="btn btn-outline-danger px-3"
                  disabled={isPaymentPending || isCancelPending}
                  onClick={() => {
                    setCancelError(null);
                    setCancelModalOpen(true);
                  }}
                >
                  <i className="fa-regular fa-trash-can me-2" aria-hidden="true" />
                  Hủy giữ chỗ
                </button>
              </div>
            </div>
          </section>

          {/* Right column: Coupon & Payment Box */}
          <aside className="col-lg-5" aria-labelledby="checkout-payment-heading">
            <div className="tc-panel tc-panel-accent">
              <h2 id="checkout-payment-heading" className="h5 fw-bold mb-3">
                Ưu đãi &amp; Thanh toán
              </h2>

              {/* Coupon Lock Banner */}
              {hasPendingPayment ? (
                <div className="tc-callout mb-3" role="status">
                  <i className="fa-solid fa-lock me-2" aria-hidden="true" />
                  Đơn hàng đang có giao dịch thanh toán chờ xử lý. Thay đổi hoặc gỡ mã giảm giá
                  tạm thời bị khóa để đảm bảo khớp số tiền.
                </div>
              ) : null}

              {/* Coupon Application Section */}
              {subtotalAmount > 0 ? (
                <div className="mb-4 pb-3 border-bottom">
                  <label
                    htmlFor="checkout-coupon-input"
                    className="form-label small fw-bold text-uppercase mb-2"
                  >
                    Mã giảm giá (tối đa 30%)
                  </label>

                  {suggestedCoupons.length > 0 ? (
                    <div className="mb-3">
                      <div className="small text-secondary mb-2">
                        Gợi ý mã giảm nhiều nhất cho đơn của bạn:
                      </div>
                      <div className="d-flex flex-wrap gap-2">
                        {suggestedCoupons.map((coupon) => {
                          const isApplied = appliedCouponCode === coupon.code;
                          return (
                            <button
                              key={coupon.id}
                              type="button"
                              className={`tc-coupon-chip${isApplied ? " is-active" : ""}`}
                              disabled={couponControlsDisabled}
                              onClick={() => applyCode(coupon.code)}
                            >
                              <span className="font-monospace">{coupon.code}</span>
                              <span className="tc-tabular small">
                                -{formatVnd(coupon.discountAmount)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <form onSubmit={handleCouponSubmit} className="d-flex gap-2">
                    <input
                      id="checkout-coupon-input"
                      type="text"
                      className="form-control font-monospace text-uppercase"
                      placeholder="Nhập mã giảm giá..."
                      value={couponInput}
                      disabled={couponControlsDisabled}
                      maxLength={64}
                      onChange={(e) => setCouponInput(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn btn-tc-dark px-3 text-nowrap"
                      disabled={couponControlsDisabled}
                    >
                      {isCouponPending ? "Đang áp..." : "Áp dụng"}
                    </button>
                  </form>

                  {appliedCouponCode ? (
                    <div className="d-flex align-items-center justify-content-between gap-2 bg-light border px-3 py-2 mt-2">
                      <div className="small">
                        <i
                          className="fa-solid fa-tag text-danger me-2"
                          aria-hidden="true"
                        />
                        Đang áp dụng:{" "}
                        <strong className="font-monospace">{appliedCouponCode}</strong>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-link text-danger text-decoration-none fw-semibold px-2"
                        style={{ minHeight: 44 }}
                        disabled={hasPendingPayment || isCouponPending || isPaymentPending}
                        onClick={handleRemoveCoupon}
                      >
                        Gỡ mã
                      </button>
                    </div>
                  ) : null}

                  {couponMessage ? (
                    <div
                      className={`small mt-2 ${
                        couponMessage.type === "error" ? "text-danger" : "text-success"
                      }`}
                      role={couponMessage.type === "error" ? "alert" : "status"}
                    >
                      {couponMessage.text}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Totals Breakdown */}
              <dl className="row g-2 mb-3 tc-tabular">
                <dt className="col-6 fw-normal text-secondary">
                  Tạm tính ({totalQuantity} vé)
                </dt>
                <dd className="col-6 text-end fw-semibold mb-1">
                  {formatVnd(subtotalAmount)}
                </dd>

                <dt className="col-6 fw-normal text-secondary">Giảm giá</dt>
                <dd className="col-6 text-end fw-semibold text-success mb-1">
                  {discountAmount > 0 ? `-${formatVnd(discountAmount)}` : "0 ₫"}
                </dd>

                <dt className="col-6 fw-bold border-top pt-2 mt-2">Tổng thanh toán</dt>
                <dd className="col-6 text-end border-top pt-2 mt-2 mb-0">
                  <span className="tc-price fs-4">{formatVnd(totalAmount)}</span>
                </dd>
              </dl>

              {/* Payment Method Summary */}
              <div className="border bg-light p-3 mb-3">
                <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                  <span className="small fw-bold text-uppercase">Phương thức thanh toán</span>
                  {totalAmount === 0 ? (
                    <StatusPill status="ACTIVE" label="Miễn phí 0 ₫" variant="success" />
                  ) : displayProvider === "PAYOS" ? (
                    <StatusPill status="PAID" label="VietQR / payOS" variant="neutral" />
                  ) : (
                    <StatusPill status="PENDING" label="MOCK (Thử nghiệm)" variant="amber" />
                  )}
                </div>
                <p className="small text-secondary mb-0">
                  {totalAmount === 0
                    ? "Đơn hàng 0 ₫ sẽ được xác nhận và phát hành vé điện tử ngay lập tức."
                    : displayProvider === "PAYOS"
                      ? "Quét mã VietQR qua ứng dụng ngân hàng hoặc ví điện tử trên cổng payOS."
                      : "Môi trường thử nghiệm sử dụng cổng mô phỏng thanh toán nội bộ (MOCK)."}
                </p>
              </div>

              {paymentError ? (
                <div className="alert alert-danger py-2 small mb-3" role="alert">
                  {paymentError}
                </div>
              ) : null}

              <button
                type="button"
                className="btn btn-tc-primary w-100 fw-bold"
                disabled={isPaymentPending || isCouponPending || isCancelPending}
                onClick={handleInitiatePayment}
              >
                {isPaymentPending
                  ? "Đang xử lý..."
                  : totalAmount === 0
                    ? "Hoàn tất đơn miễn phí"
                    : hasPendingPayment
                      ? "Tiếp tục thanh toán"
                      : "Thanh toán ngay"}
              </button>
            </div>
          </aside>
        </div>
      </div>

      <ConfirmModal
        open={cancelModalOpen}
        title="Hủy lượt giữ chỗ hiện tại?"
        description="Toàn bộ ghế và số lượng vé bạn đang giữ sẽ được giải phóng ngay lập tức và đơn hàng chưa thanh toán sẽ bị hủy."
        confirmLabel="Xác nhận hủy giữ chỗ"
        cancelLabel="Tiếp tục thanh toán"
        variant="danger"
        loading={isCancelPending}
        onConfirm={handleConfirmCancelHold}
        onClose={() => {
          if (!isCancelPending) {
            setCancelError(null);
            setCancelModalOpen(false);
          }
        }}
      >
        {cancelError ? (
          <div className="alert alert-danger py-2 small mb-0" role="alert">
            {cancelError}
          </div>
        ) : null}
      </ConfirmModal>
    </>
  );
}
