"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import { formatVnDateTime } from "@/lib/time";
import { submitCancellationRequestAction } from "../actions";
import {
  type CancellationRequestStatus,
  getCancellationStatusLabel,
} from "../validators";

export interface SerializedOrganizerEligibleEvent {
  id: string;
  title: string;
  venueName: string;
  startTime: string;
  archivedAt: string | null;
  soldTicketCount: number;
  activeTicketCount: number;
  usedTicketCount: number;
  requestStatus: CancellationRequestStatus | null;
  rejectionReason: string | null;
}

export interface SerializedOrganizerCancellationRequest {
  eventId: string;
  eventTitle: string;
  eventStatus: string;
  startTime: string;
  reason: string;
  status: CancellationRequestStatus;
  rejectionReason: string | null;
  requestedByName: string;
  reviewerName: string | null;
  requestedAt: string;
  decidedAt: string | null;
  soldTicketCount: number;
}

export interface SerializedOrganizerCancelledEvent {
  id: string;
  title: string;
  venueName: string;
  startTime: string;
  updatedAt: string;
  hadRequest: boolean;
}

interface OrganizerCancellationsViewProps {
  orgId: string;
  orgName: string;
  eligibleEvents: SerializedOrganizerEligibleEvent[];
  requests: SerializedOrganizerCancellationRequest[];
  cancelledEvents: SerializedOrganizerCancelledEvent[];
}

interface ModalTarget {
  eventId: string;
  eventTitle: string;
  soldTicketCount: number;
  isResubmit: boolean;
  previousRejectionReason: string | null;
}

export function OrganizerCancellationsView({
  orgId,
  orgName,
  eligibleEvents,
  requests,
  cancelledEvents,
}: OrganizerCancellationsViewProps) {
  const router = useRouter();
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);
  const [reason, setReason] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const eligibleEventById = new Map(eligibleEvents.map((ev) => [ev.id, ev]));

  function openRequestModal(target: ModalTarget) {
    setModalTarget(target);
    setReason("");
    setModalError(null);
    setFeedback(null);
  }

  function closeModal() {
    if (busy) return;
    setModalTarget(null);
    setModalError(null);
  }

  async function handleSubmit() {
    if (!modalTarget) return;
    const trimmed = reason.trim();
    if (trimmed.length < 10 || trimmed.length > 500) {
      setModalError("Lý do yêu cầu hủy sự kiện phải từ 10 đến 500 ký tự.");
      return;
    }

    setBusy(true);
    setModalError(null);
    try {
      const res = await submitCancellationRequestAction({
        orgId,
        eventId: modalTarget.eventId,
        reason: trimmed,
      });

      if (!res.ok) {
        setModalError(res.error);
        setBusy(false);
        return;
      }

      const submittedTitle = modalTarget.eventTitle;
      const wasResubmit = res.data.resubmitted;
      setModalTarget(null);
      setReason("");
      setFeedback(
        wasResubmit
          ? `Đã gửi lại yêu cầu hủy cho sự kiện "${submittedTitle}". Quản trị viên sẽ xem xét lại sớm nhất.`
          : `Đã gửi yêu cầu hủy cho sự kiện "${submittedTitle}". Trạng thái hiện tại: Chờ duyệt.`,
      );
      router.refresh();
    } catch {
      setModalError("Đã xảy ra lỗi khi gửi yêu cầu hủy. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  const trimmedLen = reason.trim().length;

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
          <i className="fa-solid fa-circle-check me-2" aria-hidden="true" />
          {feedback}
        </div>
      ) : null}

      <div className="tc-callout mb-4">
        <i className="fa-solid fa-circle-info me-2" aria-hidden="true" />
        Mọi yêu cầu hủy sự kiện của <strong>{orgName}</strong> đều được quản trị viên xem xét trước
        khi áp dụng. Khi được duyệt hủy, hệ thống sẽ tự động giải phóng lượt giữ chỗ, hủy đơn chờ
        thanh toán và hoàn tiền toàn bộ vé còn hiệu lực.
      </div>

      {/* Section 1: Eligible Upcoming Published Events */}
      <section className="tc-panel tc-panel-accent mb-4">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3 pb-2 border-bottom">
          <div>
            <h2 className="h5 fw-bold mb-1">Sự kiện sắp diễn ra có thể gửi yêu cầu hủy</h2>
            <p className="small text-secondary mb-0">
              Chỉ áp dụng cho sự kiện ở trạng thái Đã xuất bản và chưa tới giờ bắt đầu.
            </p>
          </div>
          <span className="tc-pill tc-tabular">{eligibleEvents.length} sự kiện</span>
        </div>

        {eligibleEvents.length === 0 ? (
          <div className="text-center py-4 text-secondary small">
            <i className="fa-regular fa-calendar-xmark fa-2x mb-2 opacity-50 d-block" aria-hidden="true" />
            Hiện chưa có sự kiện Đã xuất bản sắp diễn ra nào của tổ chức.
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Sự kiện</th>
                  <th scope="col">Thời gian bắt đầu</th>
                  <th scope="col" className="text-end">
                    Vé đã bán
                  </th>
                  <th scope="col">Trạng thái yêu cầu</th>
                  <th scope="col" className="text-end">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {eligibleEvents.map((ev) => {
                  const isPending = ev.requestStatus === "PENDING";
                  const isRejected = ev.requestStatus === "REJECTED";
                  return (
                    <tr key={ev.id}>
                      <td>
                        <div className="d-flex flex-wrap align-items-center gap-2">
                          <strong className="text-dark">{ev.title}</strong>
                          {ev.archivedAt ? <StatusPill status="ARCHIVED" /> : null}
                        </div>
                        <span className="text-secondary d-block">{ev.venueName}</span>
                      </td>
                      <td className="tc-tabular text-nowrap">{formatVnDateTime(ev.startTime)}</td>
                      <td className="text-end tc-tabular">
                        <strong>{ev.soldTicketCount.toLocaleString("vi-VN")}</strong>
                        {ev.usedTicketCount > 0 ? (
                          <span className="text-secondary d-block">
                            ({ev.usedTicketCount} đã soát vé)
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {ev.requestStatus ? (
                          <StatusPill
                            status={ev.requestStatus}
                            label={getCancellationStatusLabel(ev.requestStatus)}
                          />
                        ) : (
                          <span className="text-secondary">Chưa có yêu cầu</span>
                        )}
                      </td>
                      <td className="text-end">
                        {isPending ? (
                          <span className="small text-secondary fw-semibold">Đang chờ duyệt</span>
                        ) : (
                          <button
                            type="button"
                            className={`btn px-3 text-nowrap ${isRejected ? "btn-tc-dark" : "btn-tc-outline"}`}
                            style={{ minHeight: 44 }}
                            onClick={() =>
                              openRequestModal({
                                eventId: ev.id,
                                eventTitle: ev.title,
                                soldTicketCount: ev.soldTicketCount,
                                isResubmit: isRejected,
                                previousRejectionReason: ev.rejectionReason,
                              })
                            }
                          >
                            {isRejected ? "Gửi lại yêu cầu" : "Gửi yêu cầu hủy"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section 2: Submitted Requests History */}
      <section className="tc-panel mb-4">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3 pb-2 border-bottom">
          <h2 className="h5 fw-bold mb-0">Lịch sử yêu cầu hủy đã gửi</h2>
          <span className="tc-pill tc-tabular">{requests.length} yêu cầu</span>
        </div>

        {requests.length === 0 ? (
          <div className="text-center py-4 text-secondary small">
            Tổ chức chưa gửi yêu cầu hủy sự kiện nào.
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Sự kiện</th>
                  <th scope="col">Lý do &amp; Phản hồi</th>
                  <th scope="col">Người gửi / Ngày gửi</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Người duyệt / Ngày duyệt</th>
                  <th scope="col" className="text-end">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {requests.map((req) => {
                  const eligibleMatch = eligibleEventById.get(req.eventId);
                  const canResubmit = req.status === "REJECTED" && Boolean(eligibleMatch);

                  return (
                    <tr key={req.eventId}>
                      <td style={{ minWidth: 200 }}>
                        <strong className="d-block">{req.eventTitle}</strong>
                        <div className="d-flex flex-wrap align-items-center gap-2 mt-1">
                          <StatusPill status={req.eventStatus} />
                          <span className="text-secondary tc-tabular">
                            {formatVnDateTime(req.startTime)}
                          </span>
                        </div>
                      </td>
                      <td style={{ minWidth: 240 }}>
                        <p className="mb-0">{req.reason}</p>
                        {req.rejectionReason ? (
                          <div className="tc-callout mt-2 py-2 px-3 mb-0">
                            <strong>Lý do từ chối:</strong> {req.rejectionReason}
                          </div>
                        ) : null}
                      </td>
                      <td className="text-nowrap">
                        <strong className="d-block">{req.requestedByName}</strong>
                        <span className="text-secondary tc-tabular">
                          {formatVnDateTime(req.requestedAt)}
                        </span>
                      </td>
                      <td>
                        <StatusPill
                          status={req.status}
                          label={getCancellationStatusLabel(req.status)}
                        />
                      </td>
                      <td className="text-nowrap">
                        {req.reviewerName ? (
                          <>
                            <strong className="d-block">{req.reviewerName}</strong>
                            <span className="text-secondary tc-tabular">
                              {req.decidedAt ? formatVnDateTime(req.decidedAt) : "—"}
                            </span>
                          </>
                        ) : (
                          <span className="text-secondary">—</span>
                        )}
                      </td>
                      <td className="text-end">
                        {canResubmit ? (
                          <button
                            type="button"
                            className="btn btn-tc-dark px-3 text-nowrap"
                            style={{ minHeight: 44 }}
                            onClick={() =>
                              openRequestModal({
                                eventId: req.eventId,
                                eventTitle: req.eventTitle,
                                soldTicketCount: req.soldTicketCount,
                                isResubmit: true,
                                previousRejectionReason: req.rejectionReason,
                              })
                            }
                          >
                            Gửi lại
                          </button>
                        ) : (
                          <span className="text-secondary">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section 3: Already Cancelled Events */}
      {cancelledEvents.length > 0 ? (
        <section className="tc-panel">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3 pb-2 border-bottom">
            <h2 className="h5 fw-bold mb-0">Sự kiện đã hủy</h2>
            <span className="tc-pill tc-pill-red tc-tabular">
              {cancelledEvents.length} sự kiện
            </span>
          </div>
          <div className="table-responsive">
            <table className="table align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Sự kiện</th>
                  <th scope="col">Lịch diễn gốc</th>
                  <th scope="col">Nguồn hủy</th>
                  <th scope="col">Cập nhật lúc</th>
                </tr>
              </thead>
              <tbody>
                {cancelledEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      <strong className="d-block">{ev.title}</strong>
                      <span className="text-secondary">{ev.venueName}</span>
                    </td>
                    <td className="tc-tabular text-nowrap">{formatVnDateTime(ev.startTime)}</td>
                    <td>
                      <span className="tc-pill">
                        {ev.hadRequest ? "Qua yêu cầu BTC" : "Quản trị viên hủy trực tiếp"}
                      </span>
                    </td>
                    <td className="tc-tabular text-secondary text-nowrap">
                      {formatVnDateTime(ev.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Request / Resubmit Modal */}
      <ConfirmModal
        open={modalTarget !== null}
        title={modalTarget?.isResubmit ? "Gửi lại yêu cầu hủy sự kiện" : "Gửi yêu cầu hủy sự kiện"}
        confirmLabel={modalTarget?.isResubmit ? "Gửi lại yêu cầu" : "Gửi yêu cầu hủy"}
        cancelLabel="Đóng"
        variant="danger"
        loading={busy}
        onConfirm={handleSubmit}
        onClose={closeModal}
        description={
          modalTarget ? (
            <div className="small">
              <p className="mb-2">
                Sự kiện: <strong className="text-dark">{modalTarget.eventTitle}</strong>
              </p>
              <p className="mb-0">
                Hiện có <strong className="tc-tabular">{modalTarget.soldTicketCount}</strong> vé đã
                bán. Nếu quản trị viên phê duyệt, toàn bộ vé còn hiệu lực sẽ được hoàn tiền tự động
                và các lượt giữ chỗ sẽ bị hủy bỏ.
              </p>
            </div>
          ) : null
        }
      >
        {modalTarget?.previousRejectionReason ? (
          <div className="tc-callout mb-3 py-2 px-3">
            <strong>Phản hồi lần trước:</strong> {modalTarget.previousRejectionReason}
          </div>
        ) : null}

        <div className="mb-2">
          <label htmlFor="cancel-request-reason" className="form-label small fw-semibold">
            Lý do yêu cầu hủy sự kiện (10–500 ký tự)
          </label>
          <textarea
            id="cancel-request-reason"
            className="form-control"
            style={{ borderRadius: 0, minHeight: 112 }}
            minLength={10}
            maxLength={500}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (modalError) setModalError(null);
            }}
            placeholder="Nêu rõ nguyên nhân buộc phải hủy sự kiện để quản trị viên xem xét..."
          />
          <div className="d-flex justify-content-end mt-1">
            <span
              className={`small tc-tabular ${trimmedLen > 0 && trimmedLen < 10 ? "text-danger" : "text-secondary"}`}
            >
              {trimmedLen}/500 ký tự
            </span>
          </div>
        </div>

        {modalError ? (
          <div className="tc-callout mt-2 mb-0" role="alert">
            {modalError}
          </div>
        ) : null}
      </ConfirmModal>
    </div>
  );
}
