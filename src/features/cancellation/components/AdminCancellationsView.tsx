"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import { formatCurrencyVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import {
  adminCancelEventDirectlyAction,
  approveCancellationRequestAction,
  rejectCancellationRequestAction,
} from "../actions";
import {
  type CancellationRequestStatus,
  type CancellationStatusFilter,
  getCancellationStatusLabel,
} from "../validators";

export interface SerializedAdminCancellationRequest {
  eventId: string;
  eventTitle: string;
  eventStatus: string;
  eventArchivedAt: string | null;
  organizationId: string;
  organizationName: string;
  startTime: string;
  reason: string;
  status: CancellationRequestStatus;
  rejectionReason: string | null;
  requestedByName: string;
  requestedByEmail: string;
  reviewerName: string | null;
  requestedAt: string;
  decidedAt: string | null;
  activeTicketCount: number;
  usedTicketCount: number;
  refundPendingTicketCount: number;
  totalPaidRevenue: number;
  canApprove: boolean;
}

export interface SerializedAdminDirectCancelCandidate {
  id: string;
  title: string;
  organizationName: string;
  venueName: string;
  startTime: string;
  archivedAt: string | null;
  activeTicketCount: number;
  usedTicketCount: number;
  refundPendingTicketCount: number;
  totalPaidRevenue: number;
  requestStatus: CancellationRequestStatus | null;
}

interface AdminCancellationsViewProps {
  statusFilter: CancellationStatusFilter;
  counts: {
    all: number;
    pending: number;
    approved: number;
    rejected: number;
  };
  requests: SerializedAdminCancellationRequest[];
  directCancelCandidates: SerializedAdminDirectCancelCandidate[];
}

type ModalState =
  | { kind: "approve"; req: SerializedAdminCancellationRequest }
  | { kind: "reject"; req: SerializedAdminCancellationRequest }
  | { kind: "direct"; candidate: SerializedAdminDirectCancelCandidate }
  | null;

const FILTER_TABS: Array<{ key: CancellationStatusFilter; label: string }> = [
  { key: "PENDING", label: "Chờ duyệt" },
  { key: "APPROVED", label: "Đã duyệt" },
  { key: "REJECTED", label: "Đã từ chối" },
  { key: "ALL", label: "Tất cả" },
];

function buildFilterHref(status: CancellationStatusFilter): string {
  return status === "PENDING" ? "/admin/cancellations" : `/admin/cancellations?status=${status}`;
}

export function AdminCancellationsView({
  statusFilter,
  counts,
  requests,
  directCancelCandidates,
}: AdminCancellationsViewProps) {
  const router = useRouter();
  const [modal, setModal] = useState<ModalState>(null);
  const [adminNote, setAdminNote] = useState("");
  const [reasonText, setReasonText] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    message: string;
    retryableRefunds?: number;
  } | null>(null);
  const [selectedDirectEventId, setSelectedDirectEventId] = useState(
    directCancelCandidates[0]?.id ?? "",
  );

  const selectedCandidate =
    directCancelCandidates.find((c) => c.id === selectedDirectEventId) ??
    directCancelCandidates[0] ??
    null;

  function tabCount(key: CancellationStatusFilter): number {
    switch (key) {
      case "PENDING":
        return counts.pending;
      case "APPROVED":
        return counts.approved;
      case "REJECTED":
        return counts.rejected;
      case "ALL":
        return counts.all;
    }
  }

  function openModal(next: ModalState) {
    setModal(next);
    setAdminNote("");
    setReasonText("");
    setModalError(null);
    setFeedback(null);
  }

  function closeModal() {
    if (busy) return;
    setModal(null);
    setModalError(null);
  }

  async function handleConfirm() {
    if (!modal) return;
    setModalError(null);

    if (modal.kind === "reject" || modal.kind === "direct") {
      const trimmed = reasonText.trim();
      if (trimmed.length < 10 || trimmed.length > 500) {
        setModalError(
          modal.kind === "reject"
            ? "Lý do từ chối phải từ 10 đến 500 ký tự."
            : "Lý do hủy trực tiếp phải từ 10 đến 500 ký tự.",
        );
        return;
      }
    }

    if ((modal.kind === "approve" || modal.kind === "direct") && adminNote.trim().length > 1000) {
      setModalError("Ghi chú nội bộ tối đa 1.000 ký tự.");
      return;
    }

    setBusy(true);
    try {
      if (modal.kind === "approve") {
        const res = await approveCancellationRequestAction({
          eventId: modal.req.eventId,
          adminNote: adminNote.trim() || undefined,
        });
        if (!res.ok) {
          setModalError(res.error);
          setBusy(false);
          return;
        }
        const s = res.data;
        setModal(null);
        setFeedback({
          message: `Đã duyệt hủy sự kiện "${modal.req.eventTitle}": giải phóng ${s.releasedHolds} giữ chỗ, hủy ${s.cancelledPendingOrders} đơn chờ thanh toán, tự động hoàn tất ${s.autoApprovedRefunds} yêu cầu hoàn có sẵn, hoàn tất ${s.createdCancellationRefunds} hoàn tiền tự động${s.retryableRefunds > 0 ? `, ${s.retryableRefunds} khoản hoàn đang ở trạng thái cần thử lại` : ""}${s.usedTicketExceptions > 0 ? `, ghi nhận ${s.usedTicketExceptions} vé đã sử dụng vào nhật ký ngoại lệ` : ""}.`,
          retryableRefunds: s.retryableRefunds,
        });
        router.refresh();
      } else if (modal.kind === "reject") {
        const res = await rejectCancellationRequestAction({
          eventId: modal.req.eventId,
          rejectionReason: reasonText.trim(),
        });
        if (!res.ok) {
          setModalError(res.error);
          setBusy(false);
          return;
        }
        setModal(null);
        setFeedback({
          message: `Đã từ chối yêu cầu hủy của sự kiện "${modal.req.eventTitle}".`,
        });
        router.refresh();
      } else if (modal.kind === "direct") {
        const res = await adminCancelEventDirectlyAction({
          eventId: modal.candidate.id,
          reason: reasonText.trim(),
          adminNote: adminNote.trim() || undefined,
        });
        if (!res.ok) {
          setModalError(res.error);
          setBusy(false);
          return;
        }
        const s = res.data;
        setModal(null);
        setSelectedDirectEventId("");
        setFeedback({
          message: `Đã hủy trực tiếp sự kiện "${modal.candidate.title}": giải phóng ${s.releasedHolds} giữ chỗ, hủy ${s.cancelledPendingOrders} đơn chờ thanh toán, tự động hoàn tất ${s.autoApprovedRefunds} yêu cầu hoàn có sẵn, hoàn tất ${s.createdCancellationRefunds} hoàn tiền tự động${s.retryableRefunds > 0 ? `, ${s.retryableRefunds} khoản hoàn đang ở trạng thái cần thử lại` : ""}${s.usedTicketExceptions > 0 ? `, ghi nhận ${s.usedTicketExceptions} vé đã sử dụng vào nhật ký ngoại lệ` : ""}.`,
          retryableRefunds: s.retryableRefunds,
        });
        router.refresh();
      }
    } catch {
      setModalError("Đã xảy ra lỗi khi xử lý thao tác. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  const trimmedReasonLen = reasonText.trim().length;

  return (
    <div>
      {feedback ? (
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
          <div>
            <i className="fa-solid fa-circle-check me-2" aria-hidden="true" />
            {feedback.message}
          </div>
          {feedback.retryableRefunds && feedback.retryableRefunds > 0 ? (
            <div className="mt-2">
              Có <span className="tc-tabular">{feedback.retryableRefunds}</span> khoản hoàn tiền
              chưa thể chuyển tự động.{" "}
              <Link
                href="/admin/refunds?status=RETRYABLE"
                className="text-decoration-underline"
                style={{ color: "inherit" }}
              >
                Xử lý tại Hoàn tiền cần thử lại
              </Link>
              .
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="tc-callout mb-4">
        <i className="fa-solid fa-triangle-exclamation me-2" aria-hidden="true" />
        Phê duyệt hủy hoặc hủy trực tiếp sự kiện là thao tác <strong>không thể hoàn tác</strong>: hệ
        thống tự động giải phóng mọi lượt giữ chỗ, hủy đơn chờ thanh toán, hoàn tất yêu cầu hoàn
        đang mở và tạo hoàn tiền tự động cho toàn bộ vé còn hiệu lực (qua cổng hoàn tiền mô phỏng).
        Vé đã soát (<code>USED</code>) không tự động hoàn mà được ghi nhận ngoại lệ trong nhật ký
        kiểm toán.
      </div>

      {/* Status Filter Tabs */}
      <nav className="tc-buyer-filter mb-3" aria-label="Lọc yêu cầu hủy sự kiện theo trạng thái">
        {FILTER_TABS.map((tab) => {
          const isActive = statusFilter === tab.key;
          return (
            <Link
              key={tab.key}
              href={buildFilterHref(tab.key)}
              aria-current={isActive ? "page" : undefined}
              className={`tc-buyer-filter-tab${isActive ? " is-active" : ""}`}
            >
              <span>{tab.label}</span>
              <span className="ms-2 tc-tabular opacity-75">({tabCount(tab.key)})</span>
            </Link>
          );
        })}
      </nav>

      {/* Requests Review Table */}
      <div className="tc-panel p-0 mb-4">
        {requests.length === 0 ? (
          <div className="text-center py-5 px-3">
            <i className="fa-solid fa-ban fa-2x text-secondary mb-3 opacity-50" aria-hidden="true" />
            <h2 className="h5 fw-bold mb-2">Không có yêu cầu hủy phù hợp</h2>
            <p className="small text-secondary mb-0">
              Chọn bộ lọc trạng thái khác để xem các yêu cầu hủy đã xử lý.
            </p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Sự kiện &amp; Tổ chức</th>
                  <th scope="col">Người gửi / Lý do</th>
                  <th scope="col">Thời gian diễn</th>
                  <th scope="col" className="text-end">
                    Vé / Doanh thu
                  </th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col" className="text-end">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {requests.map((req) => (
                  <tr key={req.eventId}>
                    <td style={{ minWidth: 220 }}>
                      <strong className="d-block">{req.eventTitle}</strong>
                      <span className="text-secondary d-block">{req.organizationName}</span>
                      <div className="d-flex flex-wrap gap-1 mt-1">
                        <StatusPill status={req.eventStatus} />
                        {req.eventArchivedAt ? <StatusPill status="ARCHIVED" /> : null}
                      </div>
                    </td>
                    <td style={{ minWidth: 240 }}>
                      <div className="mb-1">
                        <strong className="text-dark">{req.requestedByName}</strong>
                        <span className="text-secondary ms-1 tc-tabular">
                          · {formatVnDateTime(req.requestedAt)}
                        </span>
                      </div>
                      <p className="mb-0">{req.reason}</p>
                      {req.rejectionReason ? (
                        <div className="tc-callout mt-2 py-2 px-3 mb-0">
                          <strong>Từ chối:</strong> {req.rejectionReason}
                        </div>
                      ) : null}
                    </td>
                    <td className="tc-tabular text-nowrap">{formatVnDateTime(req.startTime)}</td>
                    <td className="text-end tc-tabular text-nowrap">
                      <strong className="d-block">{formatCurrencyVnd(req.totalPaidRevenue)}</strong>
                      <span className="text-secondary d-block">
                        {req.activeTicketCount} hiệu lực
                        {req.refundPendingTicketCount > 0
                          ? ` · ${req.refundPendingTicketCount} chờ hoàn`
                          : ""}
                      </span>
                      {req.usedTicketCount > 0 ? (
                        <span className="text-danger d-block fw-semibold">
                          {req.usedTicketCount} đã soát vé
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <StatusPill
                        status={req.status}
                        label={getCancellationStatusLabel(req.status)}
                      />
                      {req.reviewerName && req.decidedAt ? (
                        <span className="d-block text-secondary mt-1 tc-tabular text-nowrap">
                          {req.reviewerName} · {formatVnDateTime(req.decidedAt)}
                        </span>
                      ) : null}
                    </td>
                    <td className="text-end" style={{ minWidth: 220 }}>
                      {req.status === "PENDING" ? (
                        <div className="d-flex flex-column align-items-end gap-2">
                          {req.canApprove ? (
                            <button
                              type="button"
                              className="btn btn-tc-primary px-3 text-nowrap"
                              style={{ minHeight: 44 }}
                              onClick={() => openModal({ kind: "approve", req })}
                            >
                              Duyệt hủy &amp; Hoàn vé tự động
                            </button>
                          ) : (
                            <span className="small text-danger fw-semibold">
                              Đã quá giờ bắt đầu
                            </span>
                          )}
                          <button
                            type="button"
                            className="btn btn-tc-outline px-3 text-nowrap"
                            style={{ minHeight: 44 }}
                            onClick={() => openModal({ kind: "reject", req })}
                          >
                            Từ chối
                          </button>
                        </div>
                      ) : (
                        <span className="text-secondary">Đã xử lý</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Direct Admin Cancellation Card */}
      <section className="tc-panel tc-panel-accent">
        <div className="mb-3 pb-2 border-bottom">
          <h2 className="h5 fw-bold mb-1">Hủy trực tiếp sự kiện</h2>
          <p className="small text-secondary mb-0">
            Dành cho tình huống khẩn cấp hoặc vi phạm chính sách khi ban tổ chức chưa gửi yêu cầu
            hủy. Chỉ áp dụng cho sự kiện Đã xuất bản và chưa bắt đầu.
          </p>
        </div>

        {directCancelCandidates.length === 0 ? (
          <p className="small text-secondary mb-0">
            Hiện không có sự kiện Đã xuất bản sắp diễn ra nào đủ điều kiện hủy trực tiếp.
          </p>
        ) : (
          <div className="row g-3 align-items-end">
            <div className="col-lg-8">
              <label htmlFor="direct-cancel-event" className="form-label small fw-semibold">
                Chọn sự kiện cần hủy trực tiếp
              </label>
              <select
                id="direct-cancel-event"
                className="form-select"
                style={{ minHeight: 44, borderRadius: 0 }}
                value={selectedCandidate?.id ?? ""}
                onChange={(e) => setSelectedDirectEventId(e.target.value)}
              >
                {directCancelCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} — {c.organizationName} ({formatVnDateTime(c.startTime)})
                  </option>
                ))}
              </select>
            </div>
            <div className="col-lg-4 d-flex justify-content-lg-end">
              <button
                type="button"
                className="btn btn-tc-primary px-4 text-nowrap"
                style={{ minHeight: 44 }}
                disabled={!selectedCandidate}
                onClick={() => {
                  if (selectedCandidate) {
                    openModal({ kind: "direct", candidate: selectedCandidate });
                  }
                }}
              >
                Hủy trực tiếp sự kiện
              </button>
            </div>

            {selectedCandidate ? (
              <div className="col-12">
                <div className="bg-light border p-3 small">
                  <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                    <strong>{selectedCandidate.title}</strong>
                    {selectedCandidate.archivedAt ? <StatusPill status="ARCHIVED" /> : null}
                    {selectedCandidate.requestStatus === "PENDING" ? (
                      <StatusPill status="PENDING" label="Đang có yêu cầu chờ duyệt" />
                    ) : null}
                  </div>
                  <div className="row g-2 tc-tabular text-secondary">
                    <div className="col-sm-6 col-lg-3">
                      Địa điểm: <strong className="text-dark">{selectedCandidate.venueName}</strong>
                    </div>
                    <div className="col-sm-6 col-lg-3">
                      Vé hiệu lực:{" "}
                      <strong className="text-dark">{selectedCandidate.activeTicketCount}</strong>
                      {selectedCandidate.refundPendingTicketCount > 0
                        ? ` (+${selectedCandidate.refundPendingTicketCount} chờ hoàn)`
                        : ""}
                    </div>
                    <div className="col-sm-6 col-lg-3">
                      Vé đã soát:{" "}
                      <strong
                        className={
                          selectedCandidate.usedTicketCount > 0 ? "text-danger" : "text-dark"
                        }
                      >
                        {selectedCandidate.usedTicketCount}
                      </strong>
                    </div>
                    <div className="col-sm-6 col-lg-3">
                      Doanh thu đã thu:{" "}
                      <strong className="text-dark">
                        {formatCurrencyVnd(selectedCandidate.totalPaidRevenue)}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Approve / Reject / Direct Cancel Modal */}
      <ConfirmModal
        open={modal !== null}
        title={
          modal?.kind === "approve"
            ? "Duyệt hủy & Hoàn vé tự động"
            : modal?.kind === "reject"
              ? "Từ chối yêu cầu hủy sự kiện"
              : "Xác nhận hủy trực tiếp sự kiện"
        }
        confirmLabel={
          modal?.kind === "approve"
            ? "Xác nhận hủy & hoàn vé"
            : modal?.kind === "reject"
              ? "Xác nhận từ chối"
              : "Hủy sự kiện ngay"
        }
        cancelLabel="Đóng"
        variant={modal?.kind === "reject" ? "dark" : "danger"}
        loading={busy}
        onConfirm={handleConfirm}
        onClose={closeModal}
        description={
          modal?.kind === "approve" ? (
            <div className="small">
              <p className="mb-2">
                Sự kiện: <strong className="text-dark">{modal.req.eventTitle}</strong> (
                {modal.req.organizationName})
              </p>
              <div className="tc-callout py-2 px-3 mb-2">
                Thao tác này sẽ <strong>hủy vĩnh viễn sự kiện</strong>, giải phóng toàn bộ lượt giữ
                chỗ, hủy đơn chờ thanh toán, hoàn tất yêu cầu hoàn đang mở và hoàn tiền tự động cho{" "}
                <strong className="tc-tabular">{modal.req.activeTicketCount}</strong> vé đang hiệu
                lực (tổng đã thu{" "}
                <strong className="tc-tabular">
                  {formatCurrencyVnd(modal.req.totalPaidRevenue)}
                </strong>
                ).
                {modal.req.usedTicketCount > 0 ? (
                  <>
                    {" "}
                    <strong className="tc-tabular">{modal.req.usedTicketCount}</strong> vé đã soát
                    sẽ không tự động hoàn và được ghi nhận ngoại lệ kiểm toán.
                  </>
                ) : null}
              </div>
            </div>
          ) : modal?.kind === "reject" ? (
            <p className="small mb-0">
              Từ chối yêu cầu hủy của sự kiện{" "}
              <strong className="text-dark">{modal.req.eventTitle}</strong>. Sự kiện vẫn tiếp tục
              trạng thái Đã xuất bản và ban tổ chức có thể gửi lại yêu cầu sau khi bổ sung thông
              tin.
            </p>
          ) : modal?.kind === "direct" ? (
            <div className="small">
              <p className="mb-2">
                Sự kiện: <strong className="text-dark">{modal.candidate.title}</strong> (
                {modal.candidate.organizationName})
              </p>
              <div className="tc-callout py-2 px-3 mb-2">
                Hủy trực tiếp sẽ <strong>tự động hoàn tiền</strong> cho toàn bộ{" "}
                <strong className="tc-tabular">{modal.candidate.activeTicketCount}</strong> vé còn
                hiệu lực (doanh thu đã thu{" "}
                <strong className="tc-tabular">
                  {formatCurrencyVnd(modal.candidate.totalPaidRevenue)}
                </strong>
                ) và giải phóng mọi lượt giữ chỗ.
                {modal.candidate.usedTicketCount > 0 ? (
                  <>
                    {" "}
                    <strong className="tc-tabular">{modal.candidate.usedTicketCount}</strong> vé đã
                    soát sẽ được ghi nhận ngoại lệ kiểm toán.
                  </>
                ) : null}
              </div>
            </div>
          ) : null
        }
      >
        {modal?.kind === "reject" || modal?.kind === "direct" ? (
          <div className="mb-3">
            <label htmlFor="cancel-modal-reason" className="form-label small fw-semibold">
              {modal.kind === "reject"
                ? "Lý do từ chối gửi ban tổ chức (10–500 ký tự)"
                : "Lý do hủy trực tiếp sự kiện (10–500 ký tự)"}
            </label>
            <textarea
              id="cancel-modal-reason"
              className="form-control"
              style={{ borderRadius: 0, minHeight: 100 }}
              minLength={10}
              maxLength={500}
              value={reasonText}
              onChange={(e) => {
                setReasonText(e.target.value);
                if (modalError) setModalError(null);
              }}
              placeholder={
                modal.kind === "reject"
                  ? "Nêu rõ lý do chưa thể phê duyệt yêu cầu hủy..."
                  : "Nêu rõ nguyên nhân quản trị viên hủy trực tiếp sự kiện..."
              }
            />
            <div className="d-flex justify-content-end mt-1">
              <span
                className={`small tc-tabular ${trimmedReasonLen > 0 && trimmedReasonLen < 10 ? "text-danger" : "text-secondary"}`}
              >
                {trimmedReasonLen}/500 ký tự
              </span>
            </div>
          </div>
        ) : null}

        {modal?.kind === "approve" || modal?.kind === "direct" ? (
          <div className="mb-2">
            <label htmlFor="cancel-modal-admin-note" className="form-label small fw-semibold">
              Ghi chú nội bộ (không bắt buộc, tối đa 1.000 ký tự)
            </label>
            <textarea
              id="cancel-modal-admin-note"
              className="form-control"
              style={{ borderRadius: 0 }}
              rows={2}
              maxLength={1000}
              value={adminNote}
              onChange={(e) => {
                setAdminNote(e.target.value);
                if (modalError) setModalError(null);
              }}
              placeholder="Ghi chú vận hành nội bộ..."
            />
          </div>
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
