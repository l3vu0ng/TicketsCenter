"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import { formatCurrencyVnd, formatVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import {
  approveRefundAction,
  rejectRefundAction,
  retryRefundTransferAction,
} from "../actions";
import {
  getRefundPurposeLabel,
  getRefundStatusLabel,
  type RefundPurpose,
  type RefundStatus,
} from "../validators";

export interface SerializedAdminRefundDetail {
  id: string;
  purpose: RefundPurpose;
  reasonType: string | null;
  reason: string | null;
  adminNote: string | null;
  rejectionReason: string | null;
  amount: number;
  status: RefundStatus;
  providerReference: string | null;
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
  processedAt: string | null;
  otherAllocatedOnPayment: number;
  order: {
    id: string;
    orderCode: string;
    status: string;
    subtotalAmount: number;
    discountAmount: number;
    totalAmount: number;
    paidAt: string | null;
    createdAt: string;
  };
  payment: {
    id: string;
    txnRef: string;
    provider: string;
    amount: number;
    status: string;
    providerReference: string | null;
    capturedAt: string | null;
  } | null;
  event: {
    id: string;
    title: string;
    venueName: string;
    venueAddress: string;
    startTime: string;
    endTime: string;
    status: string;
    archivedAt: string | null;
    organizationName: string;
  };
  buyer: {
    id: string;
    name: string;
    email: string;
  };
  requester: {
    id: string;
    name: string;
    email: string;
  } | null;
  reviewer: {
    id: string;
    name: string;
    email: string;
  } | null;
  tickets: Array<{
    id: string;
    ticketCode: string;
    zoneName: string;
    seatLabel: string | null;
    paidAmount: number;
    status: string;
    isOpen: boolean;
  }>;
  transfers: Array<{
    id: string;
    attemptNo: number;
    status: string;
    providerReference: string | null;
    failureReason: string | null;
    createdAt: string;
    processedAt: string | null;
  }>;
}

type ModalMode = "approve" | "reject" | "retry" | null;

interface Props {
  detail: SerializedAdminRefundDetail;
}

export function AdminRefundReviewPanel({ detail }: Props) {
  const router = useRouter();
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [adminNote, setAdminNote] = useState(detail.adminNote ?? "");
  const [rejectionReason, setRejectionReason] = useState("");
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "warning"; text: string } | null>(
    null,
  );

  const canApprove = detail.status === "REQUESTED";
  const canReject = detail.status === "REQUESTED" && detail.purpose === "CUSTOMER_REFUND";
  const canRetry =
    detail.status === "RETRYABLE" ||
    (detail.purpose === "PAYMENT_COMPENSATION" && detail.status === "PROCESSING");

  const shortRef = `REF-${detail.id.slice(0, 8).toUpperCase()}`;

  function openModal(mode: ModalMode) {
    setModalMode(mode);
    setAdminNote(detail.adminNote ?? "");
    setRejectionReason("");
    setSimulateFailure(false);
    setModalError(null);
  }

  function closeModal() {
    if (busy) return;
    setModalMode(null);
    setModalError(null);
  }

  async function handleConfirm() {
    if (!modalMode) return;
    setModalError(null);
    setFeedback(null);

    if (modalMode === "reject") {
      const trimmedReason = rejectionReason.trim();
      if (!trimmedReason) {
        setModalError("Vui lòng nhập lý do từ chối.");
        return;
      }
      if (trimmedReason.length > 1000) {
        setModalError("Lý do từ chối tối đa 1.000 ký tự.");
        return;
      }
    }

    setBusy(true);
    try {
      if (modalMode === "approve") {
        const res = await approveRefundAction({
          refundId: detail.id,
          adminNote: adminNote.trim() || undefined,
          simulateFailure,
        });
        if (!res.ok) {
          setModalError(res.error);
          setBusy(false);
          return;
        }
        setModalMode(null);
        setFeedback(
          res.data.status === "COMPLETED"
            ? {
                type: "success",
                text: res.data.providerReference
                  ? `Đã phê duyệt và hoàn tiền thành công (${res.data.providerReference}).`
                  : "Đã phê duyệt và hoàn tất yêu cầu hoàn vé miễn phí (0 ₫).",
              }
            : {
                type: "warning",
                text: `Đã duyệt hồ sơ nhưng chuyển tiền mô phỏng thất bại (lần ${res.data.attemptNo ?? 1}). Trạng thái chuyển sang Thử lại.`,
              },
        );
        router.refresh();
      } else if (modalMode === "retry") {
        const res = await retryRefundTransferAction({
          refundId: detail.id,
          adminNote: adminNote.trim() || undefined,
          simulateFailure,
        });
        if (!res.ok) {
          setModalError(res.error);
          setBusy(false);
          return;
        }
        setModalMode(null);
        setFeedback(
          res.data.status === "COMPLETED"
            ? {
                type: "success",
                text: `Chuyển tiền thành công ở lần thử ${res.data.attemptNo ?? 1}${
                  res.data.providerReference ? ` (${res.data.providerReference})` : ""
                }.`,
              }
            : {
                type: "warning",
                text: `Chuyển tiền mô phỏng tiếp tục thất bại ở lần ${res.data.attemptNo ?? 1}. Bạn có thể thử lại sau.`,
              },
        );
        router.refresh();
      } else if (modalMode === "reject") {
        const res = await rejectRefundAction({
          refundId: detail.id,
          rejectionReason: rejectionReason.trim(),
          adminNote: adminNote.trim() || undefined,
        });
        if (!res.ok) {
          setModalError(res.error);
          setBusy(false);
          return;
        }
        setModalMode(null);
        setFeedback({
          type: "success",
          text:
            res.data.restoredTicketStatus === "INVALIDATED"
              ? "Đã từ chối yêu cầu. Do sự kiện đã hủy, vé liên quan được chuyển sang Đã vô hiệu."
              : "Đã từ chối yêu cầu và khôi phục vé liên quan về trạng thái Hoạt động.",
        });
        router.refresh();
      }
    } catch {
      setModalError("Đã xảy ra lỗi khi gửi thao tác. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {feedback ? (
        <div
          className={`mb-4 px-3 py-3 border small fw-semibold ${
            feedback.type === "success"
              ? "bg-light border-success text-success"
              : "tc-callout"
          }`}
          role="status"
        >
          {feedback.text}
        </div>
      ) : null}

      {/* Top Summary Banner */}
      <section className="tc-panel tc-panel-accent mb-4">
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 pb-3 mb-3 border-bottom">
          <div>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
              <span className="tc-mono fw-bold">{shortRef}</span>
              <span className="tc-pill">{getRefundPurposeLabel(detail.purpose)}</span>
              <StatusPill status={detail.status} label={getRefundStatusLabel(detail.status)} />
            </div>
            <p className="small text-secondary mb-0 tc-tabular">
              Tạo lúc {formatVnDateTime(detail.createdAt)}
              {detail.decidedAt ? ` · Quyết định lúc ${formatVnDateTime(detail.decidedAt)}` : ""}
              {detail.processedAt ? ` · Hoàn tất lúc ${formatVnDateTime(detail.processedAt)}` : ""}
            </p>
          </div>
          <div className="text-md-end">
            <span className="small text-secondary d-block">Số tiền hoàn</span>
            <span className="tc-price fs-3 tc-tabular">{formatCurrencyVnd(detail.amount)}</span>
            {detail.providerReference ? (
              <span className="small text-secondary tc-mono d-block">
                Ref: {detail.providerReference}
              </span>
            ) : null}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <p className="small text-secondary mb-0">
            {canApprove
              ? "Hồ sơ đang chờ duyệt. Phê duyệt sẽ thực hiện chuyển tiền ngay lập tức."
              : canRetry
                ? detail.purpose === "PAYMENT_COMPENSATION" && detail.status === "PROCESSING"
                  ? "Khoản bồi hoàn thanh toán đang chờ thực hiện chuyển tiền lần đầu."
                  : "Lần chuyển tiền trước thất bại. Có thể gửi lại lệnh chuyển tiền hoàn."
                : detail.status === "COMPLETED"
                  ? "Khoản hoàn tiền đã hoàn tất."
                  : detail.status === "REJECTED"
                    ? "Hồ sơ đã bị từ chối."
                    : detail.status === "NEEDS_RECONCILIATION"
                      ? "Khoản hoàn tiền đang chờ đối soát giao dịch."
                      : "Không có thao tác khả dụng ở trạng thái hiện tại."}
          </p>

          <div className="d-flex flex-wrap gap-2">
            {canApprove ? (
              <button
                type="button"
                className="btn btn-tc-primary px-4"
                style={{ minHeight: 44 }}
                onClick={() => openModal("approve")}
              >
                Phê duyệt &amp; hoàn tiền
              </button>
            ) : null}
            {canReject ? (
              <button
                type="button"
                className="btn btn-tc-outline px-4"
                style={{ minHeight: 44 }}
                onClick={() => openModal("reject")}
              >
                Từ chối yêu cầu
              </button>
            ) : null}
            {canRetry ? (
              <button
                type="button"
                className="btn btn-tc-primary px-4"
                style={{ minHeight: 44 }}
                onClick={() => openModal("retry")}
              >
                {detail.purpose === "PAYMENT_COMPENSATION" && detail.status === "PROCESSING"
                  ? "Thực hiện bồi hoàn"
                  : "Thử chuyển tiền lại"}
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Details Grid */}
      <div className="row g-4 mb-4">
        <div className="col-lg-6">
          <section className="tc-panel h-100">
            <h2 className="h6 fw-bold text-uppercase mb-3">Đơn hàng &amp; Thanh toán</h2>
            <dl className="row g-2 small mb-0 tc-tabular">
              <dt className="col-5 text-secondary fw-normal">Mã đơn hàng</dt>
              <dd className="col-7 mb-0 tc-mono fw-semibold">{detail.order.orderCode}</dd>
              <dt className="col-5 text-secondary fw-normal">Trạng thái đơn</dt>
              <dd className="col-7 mb-0">
                <StatusPill status={detail.order.status} />
              </dd>
              <dt className="col-5 text-secondary fw-normal">Tổng đơn hàng</dt>
              <dd className="col-7 mb-0 fw-semibold">
                {formatCurrencyVnd(detail.order.totalAmount)}
              </dd>
              <dt className="col-5 text-secondary fw-normal">Người mua</dt>
              <dd className="col-7 mb-0">
                {detail.buyer.name}
                <span className="text-secondary d-block">{detail.buyer.email}</span>
              </dd>
              <dt className="col-5 text-secondary fw-normal">Người gửi yêu cầu</dt>
              <dd className="col-7 mb-0">
                {detail.requester ? (
                  <>
                    {detail.requester.name}
                    <span className="text-secondary d-block">{detail.requester.email}</span>
                  </>
                ) : (
                  <span className="text-secondary">Hệ thống tự động</span>
                )}
              </dd>
              <dt className="col-5 text-secondary fw-normal">Người xử lý</dt>
              <dd className="col-7 mb-0">
                {detail.reviewer ? (
                  <>
                    {detail.reviewer.name}
                    <span className="text-secondary d-block">{detail.reviewer.email}</span>
                  </>
                ) : (
                  <span className="text-secondary">Chưa phân công</span>
                )}
              </dd>
              {detail.payment ? (
                <>
                  <dt className="col-5 text-secondary fw-normal pt-2 border-top">Mã giao dịch</dt>
                  <dd className="col-7 mb-0 pt-2 border-top tc-mono">{detail.payment.txnRef}</dd>
                  <dt className="col-5 text-secondary fw-normal">Cổng / Số tiền gốc</dt>
                  <dd className="col-7 mb-0">
                    {detail.payment.provider} · {formatCurrencyVnd(detail.payment.amount)}
                  </dd>
                  <dt className="col-5 text-secondary fw-normal">Đã phân bổ hoàn khác</dt>
                  <dd className="col-7 mb-0">
                    {formatCurrencyVnd(detail.otherAllocatedOnPayment)}
                  </dd>
                </>
              ) : (
                <>
                  <dt className="col-5 text-secondary fw-normal pt-2 border-top">Thanh toán gốc</dt>
                  <dd className="col-7 mb-0 pt-2 border-top text-secondary">
                    Đơn miễn phí (0 ₫) — không qua cổng thanh toán
                  </dd>
                </>
              )}
            </dl>
          </section>
        </div>

        <div className="col-lg-6">
          <section className="tc-panel h-100">
            <h2 className="h6 fw-bold text-uppercase mb-3">Sự kiện &amp; Lý do</h2>
            <div className="mb-3 pb-3 border-bottom small">
              <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-1">
                {detail.event.status === "PUBLISHED" && !detail.event.archivedAt ? (
                  <Link
                    href={`/events/${detail.event.id}`}
                    className="fw-bold text-dark text-decoration-none fs-6"
                  >
                    {detail.event.title}
                  </Link>
                ) : (
                  <Link
                    href="/admin/events"
                    className="fw-bold text-dark text-decoration-none fs-6"
                  >
                    {detail.event.title}
                  </Link>
                )}
                <StatusPill status={detail.event.status} />
              </div>
              <p className="text-secondary mb-1">
                Ban tổ chức: <strong className="text-dark">{detail.event.organizationName}</strong>
              </p>
              <p className="text-secondary mb-1">
                {detail.event.venueName} — {detail.event.venueAddress}
              </p>
              <p className="text-secondary mb-0 tc-tabular">
                {formatVnDateTime(detail.event.startTime)} –{" "}
                {formatVnDateTime(detail.event.endTime)}
              </p>
            </div>

            <div className="small d-flex flex-column gap-2">
              <div>
                <span className="text-secondary d-block fw-semibold">Lý do hoàn tiền</span>
                <p className="mb-0 mt-1">{detail.reason ?? "Không có mô tả."}</p>
              </div>
              {detail.rejectionReason ? (
                <div className="tc-callout py-2 px-3">
                  <strong>Lý do từ chối:</strong> {detail.rejectionReason}
                </div>
              ) : null}
              {detail.adminNote ? (
                <div className="bg-light border p-2 px-3">
                  <strong className="d-block text-secondary">Ghi chú nội bộ:</strong>
                  <span>{detail.adminNote}</span>
                </div>
              ) : null}
            </div>
          </section>
        </div>
      </div>

      {/* Linked Tickets */}
      <section className="tc-panel mb-4">
        <h2 className="h6 fw-bold text-uppercase mb-3">
          Vé trong yêu cầu ({detail.tickets.length})
        </h2>
        {detail.tickets.length === 0 ? (
          <p className="small text-secondary mb-0">
            Khoản bồi hoàn thanh toán không gắn với vé phát hành và sẽ không thay đổi tồn kho
            ghế hoặc khu vực.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="table table-bordered align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Mã vé</th>
                  <th scope="col">Khu vực / Ghế</th>
                  <th scope="col" className="text-end">
                    Giá đã trả
                  </th>
                  <th scope="col">Trạng thái vé</th>
                  <th scope="col">Khóa hoàn vé</th>
                </tr>
              </thead>
              <tbody>
                {detail.tickets.map((t) => (
                  <tr key={t.id}>
                    <td className="tc-mono fw-semibold">{t.ticketCode}</td>
                    <td>
                      <strong className="d-block">{t.zoneName}</strong>
                      <span className="text-secondary">
                        {t.seatLabel ?? "Vé tự do / Standing"}
                      </span>
                    </td>
                    <td className="text-end tc-tabular">{formatVnd(t.paidAmount)}</td>
                    <td>
                      <StatusPill status={t.status} />
                    </td>
                    <td>{t.isOpen ? "Đang mở" : "Đã đóng"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Transfer Attempts Log */}
      <section className="tc-panel">
        <h2 className="h6 fw-bold text-uppercase mb-3">
          Lịch sử chuyển tiền ({detail.transfers.length})
        </h2>
        {detail.transfers.length === 0 ? (
          <p className="small text-secondary mb-0">Chưa có lần chuyển tiền nào.</p>
        ) : (
          <div className="table-responsive">
            <table className="table table-bordered align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Lần</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Mã tham chiếu</th>
                  <th scope="col">Ghi nhận lỗi</th>
                  <th scope="col">Tạo lúc</th>
                  <th scope="col">Xử lý lúc</th>
                </tr>
              </thead>
              <tbody>
                {detail.transfers.map((tr) => (
                  <tr key={tr.id}>
                    <td className="tc-tabular fw-semibold">#{tr.attemptNo}</td>
                    <td>
                      <StatusPill status={tr.status} />
                    </td>
                    <td className="tc-mono">{tr.providerReference ?? "—"}</td>
                    <td className="text-danger">{tr.failureReason ?? "—"}</td>
                    <td className="tc-tabular text-secondary text-nowrap">
                      {formatVnDateTime(tr.createdAt)}
                    </td>
                    <td className="tc-tabular text-secondary text-nowrap">
                      {tr.processedAt ? formatVnDateTime(tr.processedAt) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Decision Modal */}
      <ConfirmModal
        open={modalMode !== null}
        title={
          modalMode === "approve"
            ? "Phê duyệt yêu cầu hoàn tiền"
            : modalMode === "retry"
              ? "Thực hiện chuyển tiền hoàn"
              : "Từ chối yêu cầu hoàn vé"
        }
        confirmLabel={
          modalMode === "approve"
            ? "Xác nhận phê duyệt"
            : modalMode === "retry"
              ? "Chuyển tiền ngay"
              : "Xác nhận từ chối"
        }
        cancelLabel="Đóng"
        variant={modalMode === "reject" ? "danger" : "dark"}
        loading={busy}
        onConfirm={handleConfirm}
        onClose={closeModal}
        description={
          modalMode === "approve" ? (
            <span className="small">
              Số tiền hoàn: <strong className="tc-tabular">{formatCurrencyVnd(detail.amount)}</strong>.
              Hệ thống sẽ chuyển tiền ngay qua cổng mô phỏng và hoàn trả tồn kho vé nếu thành công.
            </span>
          ) : modalMode === "retry" ? (
            <span className="small">
              Gửi lệnh chuyển tiền mô phỏng{" "}
              <strong className="tc-tabular">{formatCurrencyVnd(detail.amount)}</strong> cho hồ sơ{" "}
              <span className="tc-mono">{shortRef}</span>.
            </span>
          ) : (
            <span className="small">
              Từ chối hồ sơ <span className="tc-mono">{shortRef}</span>. Vé liên quan sẽ được khôi
              phục về Hoạt động (hoặc Đã vô hiệu nếu sự kiện đã hủy).
            </span>
          )
        }
      >
        {modalMode === "reject" ? (
          <div className="mb-3">
            <label htmlFor="reject-reason-input" className="form-label small fw-semibold">
              Lý do từ chối gửi người mua (bắt buộc, 1–1.000 ký tự)
            </label>
            <textarea
              id="reject-reason-input"
              className="form-control"
              style={{ borderRadius: 0 }}
              rows={3}
              maxLength={1000}
              value={rejectionReason}
              onChange={(e) => {
                setRejectionReason(e.target.value);
                if (modalError) setModalError(null);
              }}
              placeholder="Nhập lý do từ chối rõ ràng cho người mua..."
            />
          </div>
        ) : null}

        <div className="mb-3">
          <label htmlFor="admin-note-input" className="form-label small fw-semibold">
            Ghi chú nội bộ (không bắt buộc)
          </label>
          <textarea
            id="admin-note-input"
            className="form-control"
            style={{ borderRadius: 0 }}
            rows={2}
            maxLength={1000}
            value={adminNote}
            onChange={(e) => setAdminNote(e.target.value)}
            placeholder="Ghi chú vận hành nội bộ..."
          />
        </div>

        {(modalMode === "approve" || modalMode === "retry") && detail.amount > 0 ? (
          <label
            htmlFor="simulate-failure-checkbox"
            className="d-flex align-items-center gap-2 small mb-2"
            style={{ minHeight: 44, cursor: "pointer" }}
          >
            <input
              id="simulate-failure-checkbox"
              type="checkbox"
              className="form-check-input mt-0"
              style={{ width: 18, height: 18, borderRadius: 0 }}
              checked={simulateFailure}
              onChange={(e) => setSimulateFailure(e.target.checked)}
            />
            <span>Giả lập chuyển tiền thất bại (test retry)</span>
          </label>
        ) : null}

        {modalError ? (
          <div className="tc-callout mt-2 mb-0" role="alert">
            {modalError}
          </div>
        ) : null}
      </ConfirmModal>
    </div>
  );
}
