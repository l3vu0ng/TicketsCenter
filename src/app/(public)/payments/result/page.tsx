import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";
import { getPaymentResultForUser } from "@/features/payment/service";
import { uuidSchema } from "@/features/purchase/validators";
import { formatVnd } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kết quả thanh toán",
};

interface PaymentResultPageProps {
  searchParams: Promise<{ orderId?: string | string[] }>;
}

export default async function PaymentResultPage({ searchParams }: PaymentResultPageProps) {
  const user = await requireUser({ redirectOnFail: true });
  const sp = await searchParams;
  const rawOrderId = Array.isArray(sp.orderId) ? sp.orderId[0] : sp.orderId;

  if (!rawOrderId || !uuidSchema.safeParse(rawOrderId).success) {
    return (
      <div className="container py-5" style={{ maxWidth: 640 }}>
        <div className="tc-panel tc-panel-accent text-center py-5">
          <div className="mb-3 text-danger">
            <i className="fa-solid fa-circle-exclamation fa-3x" aria-hidden="true" />
          </div>
          <h1 className="h3 fw-bold mb-2">Không tìm thấy thông tin đơn hàng</h1>
          <p className="text-secondary mb-4">
            Liên kết kết quả thanh toán thiếu mã đơn hàng hoặc mã đơn hàng không hợp lệ.
          </p>
          <div className="d-flex flex-wrap justify-content-center gap-2">
            <Link
              href="/me/orders"
              className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
            >
              Đơn hàng của tôi
            </Link>
            <Link
              href="/"
              className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
            >
              Về trang chủ
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const result = await getPaymentResultForUser(user.id, rawOrderId);
  if (!result) {
    notFound();
  }

  const isPaid = result.orderStatus === "PAID";
  const isPending = result.orderStatus === "PENDING_PAYMENT";
  const hasCompensation = result.compensationRefund !== null;

  const bannerClass = isPaid
    ? "tc-result-banner tc-result-banner-success"
    : isPending || hasCompensation
      ? "tc-result-banner tc-result-banner-warning"
      : "tc-result-banner tc-result-banner-danger";

  return (
    <div className="container py-5" style={{ maxWidth: 680 }}>
      <div className="tc-panel p-0">
        <header className={bannerClass}>
          {isPaid ? (
            <>
              <div className="text-success mb-2">
                <i className="fa-solid fa-circle-check fa-3x" aria-hidden="true" />
              </div>
              <h1 className="h3 fw-bold mb-1">Thanh toán thành công</h1>
              <p className="text-secondary mb-0">
                Đơn hàng đã được xác nhận và {result.ticketCount} vé điện tử đã sẵn sàng trong
                tài khoản của bạn.
              </p>
            </>
          ) : hasCompensation ? (
            <>
              <div className="text-warning mb-2">
                <i className="fa-solid fa-triangle-exclamation fa-3x" aria-hidden="true" />
              </div>
              <h1 className="h3 fw-bold mb-1">Thanh toán đến trễ — Đang bồi hoàn</h1>
              <p className="text-secondary mb-0">
                Khoản tiền của bạn được ghi nhận sau khi đơn hàng đã hết hạn giữ chỗ. Hệ thống
                không phát hành vé và đã tự động tạo lệnh hoàn tiền bồi hoàn.
              </p>
            </>
          ) : isPending ? (
            <>
              <div className="text-warning mb-2">
                <i className="fa-regular fa-clock fa-3x" aria-hidden="true" />
              </div>
              <h1 className="h3 fw-bold mb-1">Đang chờ xác nhận thanh toán</h1>
              <p className="text-secondary mb-0">
                Hệ thống chưa nhận được xác nhận hoàn tất từ cổng thanh toán. Bạn có thể kiểm
                tra lại trạng thái hoặc tiếp tục thanh toán nếu còn hạn giữ chỗ.
              </p>
            </>
          ) : (
            <>
              <div className="text-danger mb-2">
                <i className="fa-solid fa-circle-xmark fa-3x" aria-hidden="true" />
              </div>
              <h1 className="h3 fw-bold mb-1">
                {result.orderStatus === "EXPIRED"
                  ? "Đơn hàng đã hết hạn"
                  : "Giao dịch đã bị hủy"}
              </h1>
              <p className="text-secondary mb-0">
                Đơn hàng chưa được thanh toán thành công và vé đã được giải phóng.
              </p>
            </>
          )}
        </header>

        <div className="p-4">
          {result.compensationRefund ? (
            <div className="tc-callout mb-4" role="status">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-1">
                <strong>Yêu cầu bồi hoàn tự động (PAYMENT_COMPENSATION)</strong>
                <StatusPill status={result.compensationRefund.status} />
              </div>
              <div className="tc-tabular">
                Số tiền bồi hoàn: <strong>{formatVnd(result.compensationRefund.amount)}</strong>{" "}
                · Ghi nhận lúc {formatVnDateTime(result.compensationRefund.createdAt)}
              </div>
            </div>
          ) : null}

          <h2 className="h6 text-uppercase fw-bold text-secondary mb-3">
            Chi tiết giao dịch &amp; đơn hàng
          </h2>

          <dl className="row g-2 small mb-4">
            <dt className="col-sm-4 text-secondary">Mã đơn hàng</dt>
            <dd className="col-sm-8 font-monospace fw-bold mb-1">{result.orderCode}</dd>

            <dt className="col-sm-4 text-secondary">Trạng thái đơn</dt>
            <dd className="col-sm-8 mb-1">
              <StatusPill status={result.orderStatus} />
            </dd>

            <dt className="col-sm-4 text-secondary">Sự kiện</dt>
            <dd className="col-sm-8 fw-semibold mb-1">{result.eventTitle}</dd>

            <dt className="col-sm-4 text-secondary">Thời gian &amp; Địa điểm</dt>
            <dd className="col-sm-8 mb-1 tc-tabular">
              {formatVnDateTime(result.eventStartTime)} · {result.venueName}
            </dd>

            {result.latestPayment ? (
              <>
                <dt className="col-sm-4 text-secondary">Mã giao dịch</dt>
                <dd className="col-sm-8 font-monospace mb-1">
                  {result.latestPayment.txnRef}
                </dd>

                <dt className="col-sm-4 text-secondary">Cổng thanh toán</dt>
                <dd className="col-sm-8 mb-1">
                  {result.latestPayment.provider === "PAYOS" ? "payOS (VietQR)" : "MOCK"}
                  {" · "}
                  <StatusPill status={result.latestPayment.status} />
                </dd>
              </>
            ) : null}

            {result.paidAt ? (
              <>
                <dt className="col-sm-4 text-secondary">Thời điểm thanh toán</dt>
                <dd className="col-sm-8 mb-1 tc-tabular">
                  {formatVnDateTime(result.paidAt)}
                </dd>
              </>
            ) : null}

            {result.discountAmount > 0 ? (
              <>
                <dt className="col-sm-4 text-secondary">Giảm giá đã áp dụng</dt>
                <dd className="col-sm-8 text-success fw-semibold mb-1 tc-tabular">
                  -{formatVnd(result.discountAmount)}
                </dd>
              </>
            ) : null}

            <dt className="col-sm-4 text-secondary fw-bold pt-2 border-top mt-2">
              Tổng thanh toán
            </dt>
            <dd className="col-sm-8 pt-2 border-top mt-2 mb-0">
              <span className="tc-price fs-4 tc-tabular">{formatVnd(result.totalAmount)}</span>
            </dd>
          </dl>

          <div className="d-flex flex-wrap gap-2">
            {isPaid ? (
              <>
                <Link
                  href="/me/tickets"
                  className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
                >
                  <i className="fa-solid fa-ticket me-2" aria-hidden="true" />
                  Xem vé của tôi
                </Link>
                <Link
                  href={`/me/orders/${result.orderId}`}
                  className="btn btn-tc-dark px-4 d-inline-flex align-items-center"
                >
                  Chi tiết đơn hàng
                </Link>
              </>
            ) : isPending ? (
              <>
                <Link
                  href={`/payments/result?orderId=${encodeURIComponent(result.orderId)}`}
                  className="btn btn-tc-dark px-4 d-inline-flex align-items-center"
                >
                  <i className="fa-solid fa-rotate me-2" aria-hidden="true" />
                  Kiểm tra lại trạng thái
                </Link>
                {result.holdActive ? (
                  <Link
                    href="/checkout"
                    className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
                  >
                    Quay lại thanh toán
                  </Link>
                ) : null}
              </>
            ) : (
              <Link
                href={`/events/${result.eventId}`}
                className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
              >
                Đặt lại vé sự kiện
              </Link>
            )}

            <Link
              href="/"
              className="btn btn-tc-outline px-4 d-inline-flex align-items-center"
            >
              Về trang chủ
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
