"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import {
  confirmSettlementAction,
  executeSettlementPayoutAction,
  recalculateSettlementAction,
} from "@/features/finance/settlement-actions";
import type {
  SettlementOrgOption,
  SettlementStatus,
  SettlementStatusCounts,
  SettlementStatusFilter,
} from "@/features/finance/settlement-queries";
import type { SettlementBlocker, SettlementBlockerCode } from "@/features/finance/validators";
import { formatCurrencyVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";

export interface SerializedSettlementSnapshot {
  id: string;
  orderId: string;
  orderCode: string;
  orderPaidAt: string | null;
  grossAmount: number;
  refundAmount: number;
  commissionAmount: number;
  netAmount: number;
}

export interface SerializedSettlementPayout {
  id: string;
  amount: number;
  bankName: string;
  bankAccountMasked: string;
  accountHolderName: string;
  note: string | null;
  status: string;
  providerReference: string | null;
  processedAt: string;
}

export interface SerializedSettlementItem {
  id: string;
  eventId: string;
  eventTitle: string;
  eventStatus: string;
  eventEndTime: string;
  organizationId: string;
  organizationName: string;
  ratePercent: number | null;
  fixedFee: number | null;
  grossRevenue: number;
  totalRefund: number;
  totalCommission: number;
  netPayable: number;
  status: SettlementStatus;
  confirmedAt: string | null;
  paidAt: string | null;
  updatedAt: string;
  snapshots: SerializedSettlementSnapshot[];
  payout: SerializedSettlementPayout | null;
  blockers: SettlementBlocker[];
}

export interface SerializedUnsettledEvent {
  eventId: string;
  title: string;
  status: string;
  endTime: string;
  organizationId: string;
  organizationName: string;
  ratePercent: number;
  fixedFee: number;
}

export interface SettlementWorkbenchProps {
  settlements: SerializedSettlementItem[];
  counts: SettlementStatusCounts;
  unsettledEvents: SerializedUnsettledEvent[];
  organizations: SettlementOrgOption[];
  selectedStatus: SettlementStatusFilter;
  selectedOrgId: string;
  renderedAtIso: string;
}

const STATUS_TABS: Array<{ key: SettlementStatusFilter; label: string }> = [
  { key: "ALL", label: "Tất cả" },
  { key: "DRAFT", label: "Bản nháp" },
  { key: "CONFIRMED", label: "Đã chốt" },
  { key: "PAID", label: "Đã chi trả" },
];

const BLOCKER_LABELS: Record<SettlementBlockerCode, string> = {
  EVENT_NOT_ENDED: "Sự kiện chưa kết thúc",
  OPEN_ORDERS_OR_PAYMENTS: "Còn đơn/giao dịch mở",
  OPEN_REFUNDS: "Còn hoàn tiền đang xử lý",
};

function buildSettlementsUrl(status: SettlementStatusFilter, orgId: string): string {
  const qs = new URLSearchParams();
  if (status !== "ALL") qs.set("status", status);
  if (orgId !== "") qs.set("orgId", orgId);
  const query = qs.toString();
  return query ? `/admin/settlements?${query}` : "/admin/settlements";
}

function renderSettlementStatusPill(status: SettlementStatus) {
  if (status === "PAID") {
    return <StatusPill status="PAID" variant="success" label="Đã chi trả" />;
  }
  if (status === "CONFIRMED") {
    return <StatusPill status="CONFIRMED" variant="amber" label="Đã chốt" />;
  }
  return <StatusPill status="DRAFT" variant="neutral" label="Bản nháp" />;
}

export function SettlementWorkbench({
  settlements,
  counts,
  unsettledEvents,
  organizations,
  selectedStatus,
  selectedOrgId,
  renderedAtIso,
}: SettlementWorkbenchProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [feedback, setFeedback] = useState<{ type: "success" | "danger"; text: string } | null>(
    null,
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [busyEventId, setBusyEventId] = useState<string | null>(null);

  // Confirm modal state
  const [confirmTarget, setConfirmTarget] = useState<SerializedSettlementItem | null>(null);
  const [confirmModalError, setConfirmModalError] = useState<string | null>(null);

  // Payout modal state
  const [payoutTarget, setPayoutTarget] = useState<SerializedSettlementItem | null>(null);
  const [bankName, setBankName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [payoutNote, setPayoutNote] = useState("");
  const [payoutModalError, setPayoutModalError] = useState<string | null>(null);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function handleOrgChange(nextOrgId: string) {
    router.push(buildSettlementsUrl(selectedStatus, nextOrgId));
  }

  function handleRecalculate(eventId: string, eventTitle: string, isInitial: boolean) {
    setFeedback(null);
    setBusyEventId(eventId);
    startTransition(async () => {
      try {
        const result = await recalculateSettlementAction({ eventId });

        if (!result.ok) {
          setFeedback({ type: "danger", text: result.error });
          return;
        }

        setFeedback({
          type: "success",
          text: isInitial
            ? `Đã khởi tạo bảng kê quyết toán cho "${eventTitle}" (${result.data.orderCount} đơn, thực trả ${formatCurrencyVnd(result.data.netPayable)}).`
            : `Đã tính lại bảng kê quyết toán cho "${eventTitle}" (${result.data.orderCount} đơn, thực trả ${formatCurrencyVnd(result.data.netPayable)}).`,
        });
        router.refresh();
      } catch {
        setFeedback({
          type: "danger",
          text: "Không thể kết nối máy chủ để tính lại quyết toán. Vui lòng thử lại.",
        });
      } finally {
        setBusyEventId(null);
      }
    });
  }

  function openConfirmModal(item: SerializedSettlementItem) {
    setConfirmModalError(null);
    setConfirmTarget(item);
  }

  function handleConfirmSettlement() {
    if (!confirmTarget) return;
    setConfirmModalError(null);
    setFeedback(null);

    startTransition(async () => {
      const result = await confirmSettlementAction({ settlementId: confirmTarget.id });
      if (!result.ok) {
        setConfirmModalError(result.error);
        return;
      }

      const text =
        result.data.status === "PAID"
          ? `Đã chốt quyết toán "${confirmTarget.eventTitle}". Thực trả bằng 0 ₫ nên bảng kê tự động chuyển sang Đã chi trả (không tạo lệnh chi).`
          : `Đã chốt quyết toán "${confirmTarget.eventTitle}" với số tiền thực trả ${formatCurrencyVnd(result.data.netPayable)}. Bạn có thể thực hiện chi trả 1 bước.`;

      setFeedback({ type: "success", text });
      setConfirmTarget(null);
      router.refresh();
    });
  }

  function openPayoutModal(item: SerializedSettlementItem) {
    setBankName("");
    setBankAccountNumber("");
    setAccountHolderName("");
    setPayoutNote("");
    setPayoutModalError(null);
    setPayoutTarget(item);
  }

  function closePayoutModal() {
    setPayoutTarget(null);
    setPayoutModalError(null);
  }

  function handleExecutePayout() {
    if (!payoutTarget) return;
    setPayoutModalError(null);
    setFeedback(null);

    const trimmedBank = bankName.trim();
    const trimmedAccount = bankAccountNumber.trim();
    const trimmedHolder = accountHolderName.trim();
    const trimmedNote = payoutNote.trim();

    if (trimmedBank.length < 2) {
      setPayoutModalError("Vui lòng nhập tên ngân hàng (tối thiểu 2 ký tự).");
      return;
    }
    if (trimmedAccount.length < 4 || !/^[A-Za-z0-9 -]+$/.test(trimmedAccount)) {
      setPayoutModalError(
        "Số tài khoản phải từ 4 đến 50 ký tự và chỉ gồm chữ không dấu, số, khoảng trắng, dấu gạch ngang.",
      );
      return;
    }
    if (trimmedHolder.length < 2) {
      setPayoutModalError("Vui lòng nhập tên chủ tài khoản (tối thiểu 2 ký tự).");
      return;
    }
    if (trimmedNote.length > 500) {
      setPayoutModalError("Ghi chú không được vượt quá 500 ký tự.");
      return;
    }

    startTransition(async () => {
      const result = await executeSettlementPayoutAction({
        settlementId: payoutTarget.id,
        bankName: trimmedBank,
        bankAccountNumber: trimmedAccount,
        accountHolderName: trimmedHolder,
        note: trimmedNote === "" ? null : trimmedNote,
      });

      if (!result.ok) {
        setPayoutModalError(result.error);
        return;
      }

      setFeedback({
        type: "success",
        text: `Đã ghi nhận chi trả mô phỏng ${formatCurrencyVnd(result.data.amount)} cho "${payoutTarget.eventTitle}" (mã tham chiếu: ${result.data.providerReference}).`,
      });
      closePayoutModal();
      setExpandedIds((prev) => ({ ...prev, [payoutTarget.id]: true }));
      router.refresh();
    });
  }

  return (
    <div>
      {feedback ? (
        <div
          className="mb-4 d-flex justify-content-between align-items-center gap-3 px-3 py-2"
          style={
            feedback.type === "success"
              ? {
                  backgroundColor: "var(--status-success-bg)",
                  color: "var(--status-success-fg)",
                  border: "1px solid var(--status-success-bd)",
                }
              : {
                  backgroundColor: "var(--status-red-bg)",
                  color: "var(--status-red-fg)",
                  border: "1px solid var(--status-red-bd)",
                }
          }
          role={feedback.type === "success" ? "status" : "alert"}
        >
          <span className="small fw-semibold">{feedback.text}</span>
          <button
            type="button"
            className="btn btn-sm border-0 p-0 d-inline-flex align-items-center justify-content-center flex-shrink-0"
            style={{
              width: 44,
              height: 44,
              minWidth: 44,
              minHeight: 44,
              color: "inherit",
            }}
            aria-label="Đóng thông báo"
            onClick={() => setFeedback(null)}
          >
            <i className="fa-solid fa-xmark fs-6" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="tc-panel mb-4 d-flex flex-wrap align-items-end justify-content-between gap-3">
        <div>
          <div className="small fw-semibold text-secondary mb-2">Trạng thái bảng kê</div>
          <nav className="tc-buyer-filter" aria-label="Lọc trạng thái quyết toán">
            {STATUS_TABS.map((tab) => {
              const isActive = selectedStatus === tab.key;
              return (
                <Link
                  key={tab.key}
                  href={buildSettlementsUrl(tab.key, selectedOrgId)}
                  className={`tc-buyer-filter-tab tc-tabular${isActive ? " is-active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                >
                  {tab.label} ({counts[tab.key]})
                </Link>
              );
            })}
          </nav>
        </div>

        <div style={{ minWidth: 250, maxWidth: 360 }} className="flex-grow-1 flex-lg-grow-0">
          <label htmlFor="settlement-org-filter" className="form-label small fw-semibold mb-1">
            Lọc theo tổ chức
          </label>
          <select
            id="settlement-org-filter"
            className="form-select"
            value={selectedOrgId}
            onChange={(e) => handleOrgChange(e.target.value)}
          >
            <option value="">Tất cả tổ chức</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Section 1: Unsettled Eligible Events */}
      {unsettledEvents.length > 0 ? (
        <section className="tc-panel mb-4" aria-labelledby="unsettled-events-heading">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <div>
              <h2 id="unsettled-events-heading" className="h6 fw-bold mb-1">
                Sự kiện chưa khởi tạo quyết toán ({unsettledEvents.length})
              </h2>
              <p className="small text-secondary mb-0">
                Các sự kiện đã xuất bản hoặc đã hủy và đã gán chính sách hoa hồng nhưng chưa có
                bảng kê.
              </p>
            </div>
            <span className="small text-secondary tc-tabular">
              Cập nhật lúc {formatVnDateTime(renderedAtIso)}
            </span>
          </div>

          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-light">
                <tr className="small text-uppercase">
                  <th className="py-2">Sự kiện / Tổ chức</th>
                  <th className="py-2">Trạng thái</th>
                  <th className="py-2">Kết thúc (UTC+7)</th>
                  <th className="py-2">Chính sách hoa hồng</th>
                  <th className="py-2 text-end">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {unsettledEvents.map((ev) => {
                  const rowBusy = isPending && busyEventId === ev.eventId;
                  return (
                    <tr key={ev.eventId}>
                      <td className="py-2">
                        <div className="fw-bold">{ev.title}</div>
                        <div className="small text-secondary">{ev.organizationName}</div>
                      </td>
                      <td className="py-2 text-nowrap">
                        <StatusPill status={ev.status} />
                      </td>
                      <td className="py-2 small tc-tabular text-nowrap">
                        {formatVnDateTime(ev.endTime)}
                      </td>
                      <td className="py-2 small tc-tabular text-nowrap">
                        {ev.ratePercent}% + {formatCurrencyVnd(ev.fixedFee)}/đơn
                      </td>
                      <td className="py-2 text-end text-nowrap">
                        <button
                          type="button"
                          className="btn btn-tc-dark px-3"
                          disabled={isPending}
                          onClick={() => handleRecalculate(ev.eventId, ev.title, true)}
                        >
                          {rowBusy ? "Đang tính..." : "Khởi tạo & tính quyết toán"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Section 2: Settlements Table */}
      <section className="tc-panel p-0" aria-labelledby="settlements-table-heading">
        <div className="px-3 py-3 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-2">
          <h2 id="settlements-table-heading" className="h6 fw-bold mb-0">
            Danh sách bảng kê quyết toán ({settlements.length})
          </h2>
          <span className="small text-secondary tc-tabular">
            Đối chiếu lúc {formatVnDateTime(renderedAtIso)}
          </span>
        </div>

        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead className="table-light">
              <tr className="small text-uppercase">
                <th className="ps-3 py-3">Sự kiện / Tổ chức</th>
                <th className="py-3">Chính sách</th>
                <th className="py-3 text-end">Doanh thu gộp</th>
                <th className="py-3 text-end">Hoàn tiền</th>
                <th className="py-3 text-end">Hoa hồng</th>
                <th className="py-3 text-end">Thực trả BTC</th>
                <th className="py-3">Trạng thái & Điều kiện</th>
                <th className="pe-3 py-3 text-end">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {settlements.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-5 text-secondary">
                    Chưa có bảng kê quyết toán nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                settlements.map((item) => {
                  const isExpanded = Boolean(expandedIds[item.id]);
                  const isRecalcBusy = isPending && busyEventId === item.eventId;
                  const isBlocked = item.status === "DRAFT" && item.blockers.length > 0;

                  return (
                    <Fragment key={item.id}>
                      <tr>
                        <td className="ps-3 py-3" style={{ minWidth: 220 }}>
                          <div className="d-flex flex-wrap align-items-center gap-2">
                            <span className="fw-bold">{item.eventTitle}</span>
                            {item.eventStatus === "CANCELLED" ? (
                              <StatusPill status="CANCELLED" />
                            ) : null}
                          </div>
                          <div className="small text-secondary">{item.organizationName}</div>
                          <div className="small text-secondary tc-tabular">
                            Kết thúc: {formatVnDateTime(item.eventEndTime)}
                          </div>
                        </td>
                        <td className="py-3 small tc-tabular text-nowrap">
                          {item.ratePercent !== null && item.fixedFee !== null ? (
                            <>
                              {item.ratePercent}% + {formatCurrencyVnd(item.fixedFee)}
                              <div className="text-secondary">/ đơn</div>
                            </>
                          ) : (
                            <span className="text-secondary">—</span>
                          )}
                        </td>
                        <td className="py-3 text-end tc-tabular text-nowrap">
                          {formatCurrencyVnd(item.grossRevenue)}
                        </td>
                        <td className="py-3 text-end tc-tabular text-nowrap">
                          {formatCurrencyVnd(item.totalRefund)}
                        </td>
                        <td className="py-3 text-end tc-tabular text-nowrap">
                          {formatCurrencyVnd(item.totalCommission)}
                        </td>
                        <td className="py-3 text-end tc-tabular fw-bold text-nowrap">
                          {formatCurrencyVnd(item.netPayable)}
                        </td>
                        <td className="py-3" style={{ minWidth: 210 }}>
                          <div className="mb-1">{renderSettlementStatusPill(item.status)}</div>

                          {item.status === "DRAFT" ? (
                            item.blockers.length > 0 ? (
                              <div className="d-flex flex-column gap-1 mt-1">
                                {item.blockers.map((blocker) => (
                                  <span
                                    key={blocker.code}
                                    className="small fw-semibold px-2 py-1 d-inline-block"
                                    style={{
                                      backgroundColor:
                                        blocker.code === "EVENT_NOT_ENDED"
                                          ? "var(--status-amber-bg)"
                                          : "var(--status-red-bg)",
                                      color:
                                        blocker.code === "EVENT_NOT_ENDED"
                                          ? "var(--status-amber-fg)"
                                          : "var(--status-red-fg)",
                                      border:
                                        blocker.code === "EVENT_NOT_ENDED"
                                          ? "1px solid var(--status-amber-bd)"
                                          : "1px solid var(--status-red-bd)",
                                      fontSize: "0.75rem",
                                    }}
                                    title={blocker.message}
                                  >
                                    {BLOCKER_LABELS[blocker.code]}
                                    {blocker.count !== undefined ? ` (${blocker.count})` : ""}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <div
                                className="small fw-semibold px-2 py-1 d-inline-block mt-1"
                                style={{
                                  backgroundColor: "var(--status-success-bg)",
                                  color: "var(--status-success-fg)",
                                  border: "1px solid var(--status-success-bd)",
                                  fontSize: "0.75rem",
                                }}
                              >
                                Sẵn sàng chốt
                              </div>
                            )
                          ) : null}

                          {item.status === "CONFIRMED" && item.confirmedAt ? (
                            <div className="small text-secondary tc-tabular">
                              Chốt: {formatVnDateTime(item.confirmedAt)}
                            </div>
                          ) : null}

                          {item.status === "PAID" ? (
                            <div className="small text-secondary tc-tabular">
                              {item.paidAt ? `Lúc: ${formatVnDateTime(item.paidAt)}` : null}
                              {item.payout?.providerReference ? (
                                <div className="tc-mono text-dark fw-semibold">
                                  {item.payout.providerReference}
                                </div>
                              ) : item.netPayable === 0 ? (
                                <div className="text-dark fw-semibold">Khấu trừ xong (0 ₫)</div>
                              ) : null}
                            </div>
                          ) : null}
                        </td>
                        <td className="pe-3 py-3 text-end">
                          <div className="d-flex flex-column align-items-end gap-2">
                            <div className="d-flex flex-wrap justify-content-end gap-2">
                              {item.status === "DRAFT" ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-tc-outline px-3 text-nowrap"
                                    disabled={isPending}
                                    onClick={() =>
                                      handleRecalculate(item.eventId, item.eventTitle, false)
                                    }
                                  >
                                    {isRecalcBusy ? "Đang tính..." : "Tính lại"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-tc-dark px-3 text-nowrap"
                                    disabled={isPending || isBlocked}
                                    title={
                                      isBlocked
                                        ? item.blockers.map((b) => b.message).join(" ")
                                        : "Chốt bảng kê quyết toán"
                                    }
                                    onClick={() => openConfirmModal(item)}
                                  >
                                    Chốt quyết toán
                                  </button>
                                </>
                              ) : null}

                              {item.status === "CONFIRMED" ? (
                                <button
                                  type="button"
                                  className="btn btn-tc-primary px-3 text-nowrap"
                                  disabled={isPending}
                                  onClick={() => openPayoutModal(item)}
                                >
                                  Chi trả 1 bước
                                </button>
                              ) : null}
                            </div>

                            <button
                              type="button"
                              className="btn btn-sm btn-tc-outline px-3 text-nowrap"
                              aria-expanded={isExpanded}
                              aria-controls={isExpanded ? `settlement-detail-${item.id}` : undefined}
                              onClick={() => toggleExpand(item.id)}
                            >
                              <i
                                className={`fa-solid ${isExpanded ? "fa-chevron-up" : "fa-chevron-down"} me-1`}
                                aria-hidden="true"
                              />
                              Chi tiết đơn ({item.snapshots.length})
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded ? (
                        <tr id={`settlement-detail-${item.id}`} className="bg-light">
                          <td colSpan={8} className="p-3">
                            <div className="row g-3">
                              <div className={item.payout ? "col-lg-8" : "col-12"}>
                                <div className="bg-white border p-3">
                                  <div className="d-flex justify-content-between align-items-center mb-2">
                                    <h3 className="small fw-bold text-uppercase mb-0">
                                      Chi tiết snapshot theo đơn ({item.snapshots.length})
                                    </h3>
                                    <span className="small text-secondary">
                                      Mỗi đơn chỉ tính phí cố định 1 lần; miễn phí khi hoàn 100%.
                                    </span>
                                  </div>

                                  {item.snapshots.length === 0 ? (
                                    <div className="small text-secondary py-3 text-center">
                                      Chưa có đơn hàng đã thanh toán nào trong bảng kê này.
                                    </div>
                                  ) : (
                                    <div className="table-responsive">
                                      <table className="table table-sm align-middle mb-0">
                                        <thead className="table-light">
                                          <tr className="small text-uppercase">
                                            <th>Mã đơn</th>
                                            <th>Thanh toán</th>
                                            <th className="text-end">Doanh thu</th>
                                            <th className="text-end">Hoàn tiền</th>
                                            <th className="text-end">Hoa hồng</th>
                                            <th className="text-end">Thực trả</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {item.snapshots.map((snap) => (
                                            <tr key={snap.id} className="small">
                                              <td className="tc-mono fw-semibold">
                                                {snap.orderCode}
                                              </td>
                                              <td className="tc-tabular text-secondary text-nowrap">
                                                {snap.orderPaidAt
                                                  ? formatVnDateTime(snap.orderPaidAt)
                                                  : "—"}
                                              </td>
                                              <td className="text-end tc-tabular text-nowrap">
                                                {formatCurrencyVnd(snap.grossAmount)}
                                              </td>
                                              <td className="text-end tc-tabular text-nowrap">
                                                {formatCurrencyVnd(snap.refundAmount)}
                                              </td>
                                              <td className="text-end tc-tabular text-nowrap">
                                                {formatCurrencyVnd(snap.commissionAmount)}
                                              </td>
                                              <td className="text-end tc-tabular fw-semibold text-nowrap">
                                                {formatCurrencyVnd(snap.netAmount)}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {item.payout ? (
                                <div className="col-lg-4">
                                  <div
                                    className="bg-white p-3 h-100"
                                    style={{ border: "1px solid var(--status-success-bd)" }}
                                  >
                                    <h3 className="small fw-bold text-uppercase mb-3">
                                      Biên lai chi trả mô phỏng
                                    </h3>
                                    <dl className="small mb-0 d-grid gap-2">
                                      <div className="d-flex justify-content-between gap-2">
                                        <dt className="text-secondary fw-normal">Mã tham chiếu</dt>
                                        <dd className="mb-0 tc-mono fw-bold text-end">
                                          {item.payout.providerReference ?? "—"}
                                        </dd>
                                      </div>
                                      <div className="d-flex justify-content-between gap-2">
                                        <dt className="text-secondary fw-normal">Ngân hàng</dt>
                                        <dd className="mb-0 fw-semibold text-end">
                                          {item.payout.bankName}
                                        </dd>
                                      </div>
                                      <div className="d-flex justify-content-between gap-2">
                                        <dt className="text-secondary fw-normal">Số tài khoản</dt>
                                        <dd className="mb-0 tc-mono fw-semibold text-end">
                                          {item.payout.bankAccountMasked}
                                        </dd>
                                      </div>
                                      <div className="d-flex justify-content-between gap-2">
                                        <dt className="text-secondary fw-normal">Chủ tài khoản</dt>
                                        <dd className="mb-0 fw-semibold text-end">
                                          {item.payout.accountHolderName}
                                        </dd>
                                      </div>
                                      <div className="d-flex justify-content-between gap-2 pt-2 border-top">
                                        <dt className="text-secondary fw-normal">Số tiền</dt>
                                        <dd className="mb-0 tc-tabular fw-bold text-end">
                                          {formatCurrencyVnd(item.payout.amount)}
                                        </dd>
                                      </div>
                                      <div className="d-flex justify-content-between gap-2">
                                        <dt className="text-secondary fw-normal">Thời gian</dt>
                                        <dd className="mb-0 tc-tabular text-end">
                                          {formatVnDateTime(item.payout.processedAt)}
                                        </dd>
                                      </div>
                                      {item.payout.note ? (
                                        <div className="pt-2 border-top">
                                          <dt className="text-secondary fw-normal mb-1">Ghi chú</dt>
                                          <dd className="mb-0">{item.payout.note}</dd>
                                        </div>
                                      ) : null}
                                    </dl>
                                  </div>
                                </div>
                              ) : item.status === "PAID" && item.netPayable === 0 ? (
                                <div className="col-12">
                                  <div
                                    className="px-3 py-2 small fw-semibold"
                                    style={{
                                      backgroundColor: "var(--status-success-bg)",
                                      color: "var(--status-success-fg)",
                                      border: "1px solid var(--status-success-bd)",
                                    }}
                                  >
                                    Khấu trừ xong (0 ₫) — bảng kê tự động hoàn tất, không phát sinh
                                    lệnh chi trả.
                                  </div>
                                </div>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Confirm Settlement Modal */}
      <ConfirmModal
        open={Boolean(confirmTarget)}
        title="Chốt bảng kê quyết toán"
        confirmLabel={
          confirmTarget && confirmTarget.netPayable === 0
            ? "Xác nhận chốt (tự động Đã chi trả)"
            : "Xác nhận chốt quyết toán"
        }
        variant="dark"
        loading={isPending}
        onConfirm={handleConfirmSettlement}
        onClose={() => {
          setConfirmTarget(null);
          setConfirmModalError(null);
        }}
        description={
          confirmTarget ? (
            <span>
              Bạn sắp chốt bảng kê cho sự kiện <strong>{confirmTarget.eventTitle}</strong> (
              {confirmTarget.organizationName}). Sau khi chốt sẽ không thể tính lại.
            </span>
          ) : null
        }
      >
        {confirmModalError ? (
          <div
            className="alert alert-danger small py-2 mb-3"
            style={{ border: "1px solid var(--status-red-bd)" }}
            role="alert"
          >
            {confirmModalError}
          </div>
        ) : null}

        {confirmTarget ? (
          <>
            <dl className="small border bg-light p-3 mb-3 d-grid gap-2">
              <div className="d-flex justify-content-between">
                <dt className="text-secondary fw-normal">Doanh thu gộp</dt>
                <dd className="mb-0 tc-tabular fw-semibold">
                  {formatCurrencyVnd(confirmTarget.grossRevenue)}
                </dd>
              </div>
              <div className="d-flex justify-content-between">
                <dt className="text-secondary fw-normal">Hoàn tiền hoàn tất</dt>
                <dd className="mb-0 tc-tabular fw-semibold">
                  {formatCurrencyVnd(confirmTarget.totalRefund)}
                </dd>
              </div>
              <div className="d-flex justify-content-between">
                <dt className="text-secondary fw-normal">Hoa hồng nền tảng</dt>
                <dd className="mb-0 tc-tabular fw-semibold">
                  {formatCurrencyVnd(confirmTarget.totalCommission)}
                </dd>
              </div>
              <div className="d-flex justify-content-between pt-2 border-top">
                <dt className="fw-bold">Thực trả Ban Tổ Chức</dt>
                <dd className="mb-0 tc-tabular fw-bold">
                  {formatCurrencyVnd(confirmTarget.netPayable)}
                </dd>
              </div>
            </dl>

            {confirmTarget.netPayable === 0 ? (
              <div
                className="small px-3 py-2"
                style={{
                  backgroundColor: "var(--status-amber-bg)",
                  color: "var(--status-amber-fg)",
                  border: "1px solid var(--status-amber-bd)",
                }}
              >
                Vì số tiền thực trả bằng <strong>0 ₫</strong>, bảng kê sẽ tự động chuyển thẳng sang
                trạng thái <strong>Đã chi trả</strong> và không tạo lệnh chi trả ngân hàng.
              </div>
            ) : (
              <p className="small text-secondary mb-0">
                Hệ thống sẽ tính lại snapshot và kiểm tra đủ 3 điều kiện chặn ngay trong cùng giao
                dịch trước khi chuyển trạng thái sang <strong>Đã chốt</strong>.
              </p>
            )}
          </>
        ) : null}
      </ConfirmModal>

      {/* 1-Step Simulated Payout Modal */}
      <ConfirmModal
        open={Boolean(payoutTarget)}
        title="Chi trả 1 bước (mô phỏng)"
        confirmLabel="Xác nhận chi trả"
        variant="danger"
        loading={isPending}
        onConfirm={handleExecutePayout}
        onClose={closePayoutModal}
        description={
          payoutTarget ? (
            <span>
              Ghi nhận lệnh chi trả toàn phần mô phỏng cho sự kiện{" "}
              <strong>{payoutTarget.eventTitle}</strong>.
            </span>
          ) : null
        }
      >
        {payoutModalError ? (
          <div
            className="alert alert-danger small py-2 mb-3"
            style={{ border: "1px solid var(--status-red-bd)" }}
            role="alert"
          >
            {payoutModalError}
          </div>
        ) : null}

        {payoutTarget ? (
          <>
            <div className="border bg-light px-3 py-2 mb-3 d-flex justify-content-between align-items-center">
              <span className="small text-secondary">Số tiền chi trả (cố định)</span>
              <strong className="tc-tabular fs-6">
                {formatCurrencyVnd(payoutTarget.netPayable)}
              </strong>
            </div>

            <div className="mb-3">
              <label htmlFor="payout-bank-name" className="form-label small fw-semibold">
                Ngân hàng <span className="text-danger">*</span>
              </label>
              <input
                id="payout-bank-name"
                type="text"
                className="form-control"
                placeholder="Ví dụ: Vietcombank"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                disabled={isPending}
                maxLength={150}
              />
            </div>

            <div className="mb-3">
              <label htmlFor="payout-bank-account" className="form-label small fw-semibold">
                Số tài khoản <span className="text-danger">*</span>
              </label>
              <input
                id="payout-bank-account"
                type="text"
                className="form-control tc-mono"
                placeholder="Ví dụ: 0123456789"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                disabled={isPending}
                maxLength={50}
              />
            </div>

            <div className="mb-3">
              <label htmlFor="payout-account-holder" className="form-label small fw-semibold">
                Tên chủ tài khoản <span className="text-danger">*</span>
              </label>
              <input
                id="payout-account-holder"
                type="text"
                className="form-control"
                placeholder="Ví dụ: CONG TY TNHH SU KIEN"
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                disabled={isPending}
                maxLength={150}
              />
            </div>

            <div className="mb-1">
              <label htmlFor="payout-note" className="form-label small fw-semibold">
                Ghi chú (không bắt buộc)
              </label>
              <textarea
                id="payout-note"
                className="form-control"
                rows={2}
                placeholder="Ghi chú nội bộ cho lệnh chi trả..."
                value={payoutNote}
                onChange={(e) => setPayoutNote(e.target.value)}
                disabled={isPending}
                maxLength={500}
              />
            </div>
          </>
        ) : null}
      </ConfirmModal>
    </div>
  );
}
