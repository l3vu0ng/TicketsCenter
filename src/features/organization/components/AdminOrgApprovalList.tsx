"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import type { PlannedEventSummary } from "@/db/schema";
import { approveOrgAction, rejectOrgAction } from "@/features/organization/actions";
import { formatCurrencyVnd } from "@/lib/money";
import type { OrgStatus } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export interface SerializedAdminOrgItem {
  id: string;
  name: string;
  contactEmail: string;
  contactPhone: string | null;
  description: string | null;
  plannedEventSummary: PlannedEventSummary | null;
  status: OrgStatus;
  rejectionReason: string | null;
  submittedAt: string;
  decidedAt: string | null;
  requesterName: string;
  requesterEmail: string;
  requesterUsername: string;
  latestCommission: {
    ratePercent: string;
    fixedFee: number;
  } | null;
}

export interface AdminOrgApprovalListProps {
  items: SerializedAdminOrgItem[];
  counts: {
    all: number;
    pending: number;
    approved: number;
    rejected: number;
  };
  initialStatus?: "ALL" | OrgStatus;
}

type FilterTab = "ALL" | OrgStatus;

export function AdminOrgApprovalList({
  items,
  counts,
  initialStatus = "PENDING_APPROVAL",
}: AdminOrgApprovalListProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<FilterTab>(initialStatus);
  const [feedback, setFeedback] = useState<{ type: "success" | "danger"; text: string } | null>(
    null,
  );
  const [isPending, startTransition] = useTransition();

  // Approve modal state
  const [approveTarget, setApproveTarget] = useState<SerializedAdminOrgItem | null>(null);
  const [ratePercentInput, setRatePercentInput] = useState("5");
  const [fixedFeeInput, setFixedFeeInput] = useState("10000");
  const [modalError, setModalError] = useState<string | null>(null);

  // Reject modal state
  const [rejectTarget, setRejectTarget] = useState<SerializedAdminOrgItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const filteredItems = useMemo(() => {
    if (activeTab === "ALL") return items;
    return items.filter((item) => item.status === activeTab);
  }, [items, activeTab]);

  function openApproveModal(org: SerializedAdminOrgItem) {
    setApproveTarget(org);
    setRatePercentInput("5");
    setFixedFeeInput("10000");
    setModalError(null);
  }

  function openRejectModal(org: SerializedAdminOrgItem) {
    setRejectTarget(org);
    setRejectionReason("");
    setModalError(null);
  }

  function handleApproveConfirm() {
    if (!approveTarget) return;
    setModalError(null);

    const trimmedRate = ratePercentInput.trim();
    const trimmedFee = fixedFeeInput.trim();
    const parsedRate = Number(trimmedRate);
    const parsedFee = Number(trimmedFee);

    if (trimmedRate === "" || Number.isNaN(parsedRate) || parsedRate < 0 || parsedRate > 100) {
      setModalError("Tỷ lệ hoa hồng phải từ 0% đến 100%.");
      return;
    }
    if (trimmedFee === "" || !Number.isInteger(parsedFee) || parsedFee < 0) {
      setModalError("Phí cố định phải là số nguyên lớn hơn hoặc bằng 0.");
      return;
    }

    startTransition(async () => {
      const result = await approveOrgAction({
        orgId: approveTarget.id,
        ratePercent: parsedRate,
        fixedFee: parsedFee,
      });

      if (!result.ok) {
        setModalError(result.error);
        return;
      }

      setFeedback({
        type: "success",
        text: `Đã phê duyệt hồ sơ "${approveTarget.name}", cấp quyền Quản lý cho ${approveTarget.requesterName} và tạo chính sách hoa hồng ${parsedRate}% + ${formatCurrencyVnd(parsedFee)}.`,
      });
      setApproveTarget(null);
      router.refresh();
    });
  }

  function handleRejectConfirm() {
    if (!rejectTarget) return;
    setModalError(null);

    const trimmed = rejectionReason.trim();
    if (trimmed.length < 10 || trimmed.length > 500) {
      setModalError("Lý do từ chối phải từ 10 đến 500 ký tự.");
      return;
    }

    startTransition(async () => {
      const result = await rejectOrgAction({
        orgId: rejectTarget.id,
        rejectionReason: trimmed,
      });

      if (!result.ok) {
        setModalError(result.error);
        return;
      }

      setFeedback({
        type: "success",
        text: `Đã từ chối hồ sơ tổ chức "${rejectTarget.name}".`,
      });
      setRejectTarget(null);
      router.refresh();
    });
  }

  const tabs: Array<{ key: FilterTab; label: string; count: number }> = [
    { key: "ALL", label: "Tất cả", count: counts.all },
    { key: "PENDING_APPROVAL", label: "Chờ duyệt", count: counts.pending },
    { key: "APPROVED", label: "Đã duyệt", count: counts.approved },
    { key: "REJECTED", label: "Từ chối", count: counts.rejected },
  ];

  return (
    <div>
      {feedback ? (
        <div
          className={`alert alert-${feedback.type} border mb-4 d-flex justify-content-between align-items-center`}
          role="status"
        >
          <span className="small">{feedback.text}</span>
          <button
            type="button"
            className="btn-close"
            aria-label="Đóng thông báo"
            onClick={() => setFeedback(null)}
          />
        </div>
      ) : null}

      <div className="d-flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Lọc trạng thái hồ sơ">
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`btn px-3 d-inline-flex align-items-center gap-2 ${
                active ? "btn-tc-dark" : "btn-tc-outline"
              }`}
              onClick={() => setActiveTab(tab.key)}
            >
              <span>{tab.label}</span>
              <span
                className={`badge tc-tabular ${
                  active ? "bg-danger text-white" : "bg-light text-dark border"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="tc-panel p-0">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead className="table-light">
              <tr className="small text-uppercase">
                <th className="ps-3 py-3">Tổ chức</th>
                <th className="py-3">Người đại diện</th>
                <th className="py-3">Ngày nộp</th>
                <th className="py-3">Trạng thái</th>
                <th className="py-3">Chi tiết / Hoa hồng</th>
                <th className="pe-3 py-3 text-end">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-5 text-secondary">
                    Không có hồ sơ tổ chức nào trong mục này.
                  </td>
                </tr>
              ) : (
                filteredItems.map((org) => (
                  <tr key={org.id}>
                    <td className="ps-3 py-3">
                      <div className="fw-bold">{org.name}</div>
                      <div className="small text-secondary">
                        {org.contactEmail}
                        {org.contactPhone ? ` · ${org.contactPhone}` : ""}
                      </div>
                      {org.plannedEventSummary?.title ? (
                        <div className="small text-secondary mt-1">
                          <i className="fa-regular fa-calendar me-1" aria-hidden="true" />
                          Dự kiến: {org.plannedEventSummary.title}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3">
                      <div className="fw-semibold">{org.requesterName}</div>
                      <div className="small text-secondary tc-mono">@{org.requesterUsername}</div>
                      <div className="small text-secondary">{org.requesterEmail}</div>
                    </td>
                    <td className="py-3 small tc-tabular text-nowrap">
                      {formatVnDateTime(org.submittedAt)}
                    </td>
                    <td className="py-3">
                      <StatusPill status={org.status} />
                    </td>
                    <td className="py-3 small">
                      {org.status === "APPROVED" && org.latestCommission ? (
                        <span className="tc-tabular fw-semibold">
                          {Number(org.latestCommission.ratePercent)}% +{" "}
                          {formatCurrencyVnd(org.latestCommission.fixedFee)}
                        </span>
                      ) : org.status === "REJECTED" && org.rejectionReason ? (
                        <span className="text-danger">{org.rejectionReason}</span>
                      ) : (
                        <span className="text-secondary">—</span>
                      )}
                    </td>
                    <td className="pe-3 py-3 text-end text-nowrap">
                      {org.status === "PENDING_APPROVAL" ? (
                        <div className="d-inline-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-tc-dark px-3"
                            disabled={isPending}
                            onClick={() => openApproveModal(org)}
                          >
                            <i className="fa-solid fa-check me-1" aria-hidden="true" />
                            Phê duyệt
                          </button>
                          <button
                            type="button"
                            className="btn btn-tc-outline px-3"
                            disabled={isPending}
                            onClick={() => openRejectModal(org)}
                          >
                            <i className="fa-solid fa-xmark me-1" aria-hidden="true" />
                            Từ chối
                          </button>
                        </div>
                      ) : (
                        <span className="small text-secondary tc-tabular">
                          {org.decidedAt ? formatVnDateTime(org.decidedAt) : "Đã xử lý"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Approve Modal */}
      <ConfirmModal
        open={Boolean(approveTarget)}
        title="Phê duyệt hồ sơ tổ chức"
        confirmLabel="Xác nhận phê duyệt"
        variant="dark"
        loading={isPending}
        onConfirm={handleApproveConfirm}
        onClose={() => setApproveTarget(null)}
        description={
          approveTarget ? (
            <span>
              Phê duyệt <strong>{approveTarget.name}</strong> và cấp quyền <strong>MANAGER</strong>{" "}
              cho <strong>{approveTarget.requesterName}</strong>.
            </span>
          ) : null
        }
      >
        {approveTarget ? (
          <div className="mt-2">
            {approveTarget.plannedEventSummary || approveTarget.description ? (
              <div className="border bg-light p-3 mb-3 small">
                {approveTarget.description ? (
                  <div className="mb-2">
                    <span className="fw-semibold d-block">Giới thiệu:</span>
                    <span>{approveTarget.description}</span>
                  </div>
                ) : null}
                {approveTarget.plannedEventSummary?.title ? (
                  <div>
                    <span className="fw-semibold">Sự kiện dự kiến: </span>
                    {approveTarget.plannedEventSummary.title}
                    {approveTarget.plannedEventSummary.date
                      ? ` (${approveTarget.plannedEventSummary.date})`
                      : ""}
                    {approveTarget.plannedEventSummary.venue
                      ? ` · ${approveTarget.plannedEventSummary.venue}`
                      : ""}
                  </div>
                ) : null}
              </div>
            ) : null}

            {modalError ? (
              <div className="alert alert-danger border small py-2 mb-3" role="alert">
                {modalError}
              </div>
            ) : null}

            <div className="mb-3">
              <label htmlFor="approve-rate-percent" className="form-label small fw-semibold">
                Tỷ lệ hoa hồng (%) <span className="text-danger">*</span>
              </label>
              <input
                id="approve-rate-percent"
                type="number"
                step="0.1"
                min={0}
                max={100}
                className="form-control tc-tabular"
                value={ratePercentInput}
                onChange={(e) => setRatePercentInput(e.target.value)}
                disabled={isPending}
              />
              <div className="form-text small">Mặc định 5% trên giá trị đơn hàng còn lại.</div>
            </div>

            <div className="mb-2">
              <label htmlFor="approve-fixed-fee" className="form-label small fw-semibold">
                Phí cố định mỗi đơn (VNĐ) <span className="text-danger">*</span>
              </label>
              <input
                id="approve-fixed-fee"
                type="number"
                step={1000}
                min={0}
                className="form-control tc-tabular"
                value={fixedFeeInput}
                onChange={(e) => setFixedFeeInput(e.target.value)}
                disabled={isPending}
              />
              <div className="form-text small">Mặc định 10.000 ₫ (miễn khi đơn 0 ₫).</div>
            </div>
          </div>
        ) : null}
      </ConfirmModal>

      {/* Reject Modal */}
      <ConfirmModal
        open={Boolean(rejectTarget)}
        title="Từ chối hồ sơ tổ chức"
        confirmLabel="Xác nhận từ chối"
        variant="danger"
        loading={isPending}
        onConfirm={handleRejectConfirm}
        onClose={() => setRejectTarget(null)}
        description={
          rejectTarget ? (
            <span>
              Từ chối hồ sơ <strong>{rejectTarget.name}</strong>. Người nộp có thể chỉnh sửa và gửi
              lại hồ sơ mới sau khi bị từ chối.
            </span>
          ) : null
        }
      >
        {modalError ? (
          <div className="alert alert-danger border small py-2 mb-3" role="alert">
            {modalError}
          </div>
        ) : null}

        <div className="mb-1">
          <label htmlFor="reject-reason-input" className="form-label small fw-semibold">
            Lý do từ chối <span className="text-danger">*</span>
          </label>
          <textarea
            id="reject-reason-input"
            className="form-control"
            rows={4}
            minLength={10}
            maxLength={500}
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            placeholder="Nhập lý do cụ thể (10–500 ký tự)..."
            disabled={isPending}
          />
          <div className="d-flex justify-content-between small text-secondary mt-1 tc-tabular">
            <span>Tối thiểu 10 ký tự</span>
            <span>{rejectionReason.trim().length}/500</span>
          </div>
        </div>
      </ConfirmModal>
    </div>
  );
}
