"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { formatCurrencyVnd, formatVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import { requestRefundAction } from "../actions";

export interface SerializedEligibleTicket {
  id: string;
  ticketCode: string;
  zoneName: string;
  seatLabel: string | null;
  paidAmount: number;
}

export interface SerializedEligibleOrder {
  orderId: string;
  orderCode: string;
  paidAt: string | null;
  totalAmount: number;
  eventId: string;
  eventTitle: string;
  venueName: string;
  eventStartTime: string;
  tickets: SerializedEligibleTicket[];
}

interface RefundRequestFormProps {
  orders: SerializedEligibleOrder[];
  initialOrderId: string | null;
}

const MAX_TICKETS_PER_REQUEST = 8;

export function RefundRequestForm({ orders, initialOrderId }: RefundRequestFormProps) {
  const router = useRouter();
  const [selectedOrderId, setSelectedOrderId] = useState<string>(initialOrderId ?? "");
  const [selectedTicketIds, setSelectedTicketIds] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.orderId === selectedOrderId) ?? null,
    [orders, selectedOrderId],
  );

  const selectedTickets = useMemo(() => {
    if (!selectedOrder) return [];
    const set = new Set(selectedTicketIds);
    return selectedOrder.tickets.filter((t) => set.has(t.id));
  }, [selectedOrder, selectedTicketIds]);

  const totalRefundAmount = useMemo(
    () => selectedTickets.reduce((sum, t) => sum + t.paidAmount, 0),
    [selectedTickets],
  );

  const trimmedReason = reason.trim();
  const canOpenConfirm =
    selectedOrder !== null &&
    selectedTicketIds.length >= 1 &&
    selectedTicketIds.length <= MAX_TICKETS_PER_REQUEST &&
    trimmedReason.length >= 10 &&
    trimmedReason.length <= 500;

  function handleOrderChange(nextOrderId: string) {
    setSelectedOrderId(nextOrderId);
    setSelectedTicketIds([]);
    setFormError(null);
  }

  function toggleTicket(ticketId: string) {
    setFormError(null);
    setSelectedTicketIds((prev) => {
      if (prev.includes(ticketId)) {
        return prev.filter((id) => id !== ticketId);
      }
      if (prev.length >= MAX_TICKETS_PER_REQUEST) {
        setFormError(`Mỗi yêu cầu hoàn vé chỉ được chọn tối đa ${MAX_TICKETS_PER_REQUEST} vé.`);
        return prev;
      }
      return [...prev, ticketId];
    });
  }

  function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setModalError(null);

    if (!selectedOrder) {
      setFormError("Vui lòng chọn đơn hàng đã thanh toán.");
      return;
    }
    if (selectedTicketIds.length === 0) {
      setFormError("Vui lòng chọn ít nhất 1 vé cần hoàn.");
      return;
    }
    if (selectedTicketIds.length > MAX_TICKETS_PER_REQUEST) {
      setFormError(`Mỗi yêu cầu chỉ được chọn tối đa ${MAX_TICKETS_PER_REQUEST} vé.`);
      return;
    }
    if (trimmedReason.length < 10 || trimmedReason.length > 500) {
      setFormError("Lý do hoàn vé phải từ 10 đến 500 ký tự.");
      return;
    }

    setConfirmOpen(true);
  }

  async function handleConfirmSend() {
    if (!selectedOrder) return;
    setSubmitting(true);
    setModalError(null);

    try {
      const res = await requestRefundAction({
        orderId: selectedOrder.orderId,
        ticketIds: selectedTicketIds,
        reason: trimmedReason,
      });

      if (!res.ok) {
        setModalError(res.error);
        setSubmitting(false);
        return;
      }

      setConfirmOpen(false);
      router.push("/me/refunds?submitted=1");
      router.refresh();
    } catch {
      setModalError("Không thể gửi yêu cầu hoàn vé. Vui lòng thử lại.");
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleFormSubmit} className="tc-panel tc-panel-accent" noValidate>
      <div className="mb-4">
        <label htmlFor="refund-order-select" className="form-label fw-semibold">
          Chọn đơn hàng đã thanh toán
        </label>
        <select
          id="refund-order-select"
          className="form-select"
          style={{ minHeight: 44, borderRadius: 0 }}
          value={selectedOrderId}
          onChange={(e) => handleOrderChange(e.target.value)}
        >
          <option value="">-- Chọn đơn hàng --</option>
          {orders.map((order) => (
            <option key={order.orderId} value={order.orderId}>
              {order.orderCode} · {order.eventTitle} ({order.tickets.length} vé khả dụng)
            </option>
          ))}
        </select>
      </div>

      {selectedOrder ? (
        <div className="mb-4">
          <div className="d-flex flex-wrap justify-content-between align-items-baseline gap-2 mb-2">
            <div>
              <h2 className="h6 fw-bold text-uppercase mb-1">
                Chọn vé cần hoàn (tối đa {MAX_TICKETS_PER_REQUEST} vé)
              </h2>
              <p className="small text-secondary mb-0 tc-tabular">
                {selectedOrder.venueName} · Bắt đầu {formatVnDateTime(selectedOrder.eventStartTime)}
              </p>
            </div>
            <span className="tc-pill tc-tabular">
              Đã chọn {selectedTicketIds.length} / {MAX_TICKETS_PER_REQUEST} vé
            </span>
          </div>

          <div className="border">
            {selectedOrder.tickets.map((ticket, idx) => {
              const checked = selectedTicketIds.includes(ticket.id);
              const disabled = !checked && selectedTicketIds.length >= MAX_TICKETS_PER_REQUEST;
              return (
                <label
                  key={ticket.id}
                  htmlFor={`ticket-${ticket.id}`}
                  className={`d-flex flex-wrap align-items-center justify-content-between gap-3 px-3 py-2 mb-0 ${
                    idx > 0 ? "border-top" : ""
                  } ${checked ? "bg-light" : "bg-white"}`}
                  style={{ minHeight: 44, cursor: disabled ? "not-allowed" : "pointer" }}
                >
                  <div className="d-flex align-items-center gap-3">
                    <input
                      id={`ticket-${ticket.id}`}
                      type="checkbox"
                      className="form-check-input mt-0"
                      style={{ width: 20, height: 20, borderRadius: 0 }}
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggleTicket(ticket.id)}
                    />
                    <div>
                      <span className="tc-mono fw-semibold d-block">{ticket.ticketCode}</span>
                      <span className="small text-secondary">
                        {ticket.zoneName} · {ticket.seatLabel ?? "Vé tự do / Standing"}
                      </span>
                    </div>
                  </div>
                  <span className="fw-semibold tc-tabular">{formatVnd(ticket.paidAmount)}</span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="d-flex flex-wrap justify-content-between align-items-center border bg-light px-3 py-3 mb-4">
        <span className="fw-semibold">Số tiền dự kiến hoàn lại</span>
        <span className="tc-price fs-4 tc-tabular">{formatCurrencyVnd(totalRefundAmount)}</span>
      </div>

      <div className="mb-3">
        <div className="d-flex justify-content-between align-items-baseline">
          <label htmlFor="refund-reason" className="form-label fw-semibold">
            Lý do hoàn vé (10–500 ký tự)
          </label>
          <span className="small text-secondary tc-tabular">{trimmedReason.length} / 500</span>
        </div>
        <textarea
          id="refund-reason"
          className="form-control"
          style={{ borderRadius: 0 }}
          rows={4}
          minLength={10}
          maxLength={500}
          required
          placeholder="Nhập lý do bạn cần hoàn vé (tối thiểu 10 ký tự)..."
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            if (formError) setFormError(null);
          }}
        />
        <p className="small text-secondary mt-2 mb-0">
          Hệ thống sẽ kiểm tra lại trạng thái vé và thời gian bắt đầu sự kiện tại thời điểm gửi.
        </p>
      </div>

      {formError ? (
        <div className="tc-callout mb-3" role="alert">
          {formError}
        </div>
      ) : null}

      <div className="d-flex flex-wrap justify-content-end gap-2">
        <button
          type="submit"
          className="btn btn-tc-primary px-4"
          style={{ minHeight: 44 }}
          disabled={!canOpenConfirm || submitting}
        >
          Kiểm tra và gửi yêu cầu
        </button>
      </div>

      <ConfirmModal
        open={confirmOpen}
        title="Xác nhận gửi yêu cầu hoàn vé"
        confirmLabel="Đồng ý gửi"
        cancelLabel="Quay lại"
        variant="danger"
        loading={submitting}
        onConfirm={handleConfirmSend}
        onClose={() => {
          if (!submitting) {
            setConfirmOpen(false);
            setModalError(null);
          }
        }}
        description={
          selectedOrder ? (
            <div className="small">
              <p className="mb-2">
                Bạn đang gửi yêu cầu hoàn <strong>{selectedTickets.length} vé</strong> của đơn hàng{" "}
                <span className="tc-mono fw-semibold">{selectedOrder.orderCode}</span> (
                {selectedOrder.eventTitle}).
              </p>
              <p className="mb-2 tc-tabular">
                Tổng tiền dự kiến hoàn:{" "}
                <strong className="text-danger">{formatCurrencyVnd(totalRefundAmount)}</strong>
              </p>
              <p className="mb-0">
                Những vé này sẽ chuyển sang trạng thái chờ hoàn tiền và không thể check-in ngay sau
                khi gửi yêu cầu.
              </p>
            </div>
          ) : null
        }
      >
        {modalError ? (
          <div className="tc-callout mt-2 mb-0" role="alert">
            {modalError}
          </div>
        ) : null}
      </ConfirmModal>
    </form>
  );
}
