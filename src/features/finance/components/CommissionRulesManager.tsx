"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import {
  createCommissionRuleAction,
  deleteCommissionRuleAction,
  updateCommissionRuleAction,
} from "@/features/finance/commission-actions";
import { formatCurrencyVnd } from "@/lib/money";
import type { OrgStatus } from "@/lib/session";
import { formatVnDateTime, toVnDatetimeLocal } from "@/lib/time";

export interface SerializedCommissionRuleItem {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationStatus: OrgStatus;
  ratePercent: number;
  fixedFee: number;
  effectiveFrom: string;
  effectiveTo: string;
  effectiveFromLocal: string;
  effectiveToLocal: string;
  boundEventCount: number;
  isLocked: boolean;
}

export interface CommissionOrgSelectOption {
  id: string;
  name: string;
  status: OrgStatus;
}

export interface CommissionRulesManagerProps {
  rules: SerializedCommissionRuleItem[];
  organizations: CommissionOrgSelectOption[];
  selectedOrgId: string;
  renderedAtIso: string;
}

function getDefaultWindowLocals(): { from: string; to: string } {
  const now = new Date();
  const nextYear = new Date(now.getTime() + 365 * 86_400_000);
  return {
    from: toVnDatetimeLocal(now),
    to: toVnDatetimeLocal(nextYear),
  };
}

function parseStrictRateInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || !/^\d+(\.\d{1,4})?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return null;
  return parsed;
}

function parseStrictFeeInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || !/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed;
}

export function CommissionRulesManager({
  rules,
  organizations,
  selectedOrgId,
  renderedAtIso,
}: CommissionRulesManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [feedback, setFeedback] = useState<{ type: "success" | "danger"; text: string } | null>(
    null,
  );
  const [modalError, setModalError] = useState<string | null>(null);

  // Create / Edit modal state
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [editingRule, setEditingRule] = useState<SerializedCommissionRuleItem | null>(null);
  const [orgInput, setOrgInput] = useState("");
  const [ratePercentInput, setRatePercentInput] = useState("5");
  const [fixedFeeInput, setFixedFeeInput] = useState("10000");
  const [effectiveFromInput, setEffectiveFromInput] = useState("");
  const [effectiveToInput, setEffectiveToInput] = useState("");

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<SerializedCommissionRuleItem | null>(null);

  const approvedOrgs = organizations.filter((org) => org.status === "APPROVED");
  const nowMs = new Date(renderedAtIso).getTime();

  function handleFilterChange(nextOrgId: string) {
    if (nextOrgId === "") {
      router.push("/admin/commission");
    } else {
      router.push(`/admin/commission?orgId=${encodeURIComponent(nextOrgId)}`);
    }
  }

  function openCreateModal() {
    const defaults = getDefaultWindowLocals();
    const defaultOrgId =
      approvedOrgs.find((org) => org.id === selectedOrgId)?.id ?? approvedOrgs[0]?.id ?? "";

    setEditingRule(null);
    setOrgInput(defaultOrgId);
    setRatePercentInput("5");
    setFixedFeeInput("10000");
    setEffectiveFromInput(defaults.from);
    setEffectiveToInput(defaults.to);
    setModalError(null);
    setFormMode("create");
  }

  function openEditModal(rule: SerializedCommissionRuleItem) {
    setEditingRule(rule);
    setOrgInput(rule.organizationId);
    setRatePercentInput(String(rule.ratePercent));
    setFixedFeeInput(String(rule.fixedFee));
    setEffectiveFromInput(rule.effectiveFromLocal);
    setEffectiveToInput(rule.effectiveToLocal);
    setModalError(null);
    setFormMode("edit");
  }

  function closeFormModal() {
    setFormMode(null);
    setEditingRule(null);
    setModalError(null);
  }

  function handleFormConfirm() {
    setModalError(null);

    if (formMode === "create" && orgInput.trim() === "") {
      setModalError("Vui lòng chọn tổ chức đã được phê duyệt.");
      return;
    }

    const ratePercent = parseStrictRateInput(ratePercentInput);
    if (ratePercent === null) {
      setModalError("Tỷ lệ hoa hồng phải từ 0% đến 100% và tối đa 4 chữ số thập phân.");
      return;
    }

    const fixedFee = parseStrictFeeInput(fixedFeeInput);
    if (fixedFee === null) {
      setModalError("Phí cố định phải là số nguyên lớn hơn hoặc bằng 0.");
      return;
    }

    if (effectiveFromInput.trim() === "" || effectiveToInput.trim() === "") {
      setModalError("Vui lòng nhập đầy đủ thời gian bắt đầu và kết thúc hiệu lực.");
      return;
    }

    startTransition(async () => {
      if (formMode === "create") {
        const result = await createCommissionRuleAction({
          organizationId: orgInput,
          ratePercent,
          fixedFee,
          effectiveFrom: effectiveFromInput,
          effectiveTo: effectiveToInput,
        });

        if (!result.ok) {
          setModalError(result.error);
          return;
        }

        const orgName =
          approvedOrgs.find((org) => org.id === orgInput)?.name ?? "tổ chức đã chọn";
        setFeedback({
          type: "success",
          text: `Đã tạo chính sách hoa hồng ${ratePercent}% + ${formatCurrencyVnd(fixedFee)} cho "${orgName}".`,
        });
        closeFormModal();
        router.refresh();
        return;
      }

      if (formMode === "edit" && editingRule) {
        const result = await updateCommissionRuleAction({
          ruleId: editingRule.id,
          ratePercent,
          fixedFee,
          effectiveFrom: effectiveFromInput,
          effectiveTo: effectiveToInput,
        });

        if (!result.ok) {
          setModalError(result.error);
          return;
        }

        setFeedback({
          type: "success",
          text: `Đã cập nhật chính sách hoa hồng cho "${editingRule.organizationName}" thành ${ratePercent}% + ${formatCurrencyVnd(fixedFee)}.`,
        });
        closeFormModal();
        router.refresh();
      }
    });
  }

  function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setModalError(null);

    startTransition(async () => {
      const result = await deleteCommissionRuleAction({ ruleId: deleteTarget.id });
      if (!result.ok) {
        setModalError(result.error);
        return;
      }

      setFeedback({
        type: "success",
        text: `Đã xóa chính sách hoa hồng của "${deleteTarget.organizationName}".`,
      });
      setDeleteTarget(null);
      router.refresh();
    });
  }

  function renderStatusPill(rule: SerializedCommissionRuleItem) {
    if (rule.isLocked) {
      return (
        <StatusPill
          status="LOCKED"
          variant="amber"
          label={`Đã khóa (${rule.boundEventCount} sự kiện)`}
        />
      );
    }

    const fromMs = new Date(rule.effectiveFrom).getTime();
    const toMs = new Date(rule.effectiveTo).getTime();

    if (nowMs >= fromMs && nowMs < toMs) {
      return <StatusPill status="ACTIVE" variant="success" label="Đang hiệu lực" />;
    }
    if (nowMs < fromMs) {
      return <StatusPill status="PENDING" variant="amber" label="Chưa hiệu lực" />;
    }
    return <StatusPill status="EXPIRED" variant="neutral" label="Hết hiệu lực" />;
  }

  const lockedCount = rules.filter((r) => r.isLocked).length;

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

      <div className="tc-panel mb-4 d-flex flex-wrap align-items-end justify-content-between gap-3">
        <div className="d-flex flex-wrap align-items-end gap-3 flex-grow-1">
          <div style={{ minWidth: 260, maxWidth: 380 }} className="flex-grow-1">
            <label htmlFor="commission-org-filter" className="form-label small fw-semibold mb-1">
              Lọc theo tổ chức
            </label>
            <select
              id="commission-org-filter"
              className="form-select"
              value={selectedOrgId}
              onChange={(e) => handleFilterChange(e.target.value)}
            >
              <option value="">Tất cả tổ chức</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                  {org.status !== "APPROVED" ? ` (${org.status})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="d-flex align-items-center gap-3 small text-secondary pb-2 tc-tabular">
            <span>
              Tổng số: <strong className="text-dark">{rules.length}</strong> chính sách
            </span>
            <span>
              Đã khóa: <strong className="text-dark">{lockedCount}</strong>
            </span>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-tc-primary px-4 text-nowrap"
          disabled={isPending || approvedOrgs.length === 0}
          onClick={openCreateModal}
        >
          <i className="fa-solid fa-plus me-2" aria-hidden="true" />
          Thêm chính sách hoa hồng
        </button>
      </div>

      {approvedOrgs.length === 0 ? (
        <div
          className="alert alert-warning small mb-4"
          style={{ border: "1px solid var(--status-amber-bd)" }}
          role="status"
        >
          Chưa có tổ chức nào ở trạng thái <strong>APPROVED</strong> để tạo chính sách hoa hồng
          mới.
        </div>
      ) : null}

      <div className="tc-panel p-0">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead className="table-light">
              <tr className="small text-uppercase">
                <th className="ps-3 py-3">Tổ chức</th>
                <th className="py-3 text-end">Tỷ lệ (%)</th>
                <th className="py-3 text-end">Phí cố định / đơn</th>
                <th className="py-3">Hiệu lực (Giờ VN UTC+7)</th>
                <th className="py-3 text-end">Sự kiện gắn kết</th>
                <th className="py-3">Trạng thái</th>
                <th className="pe-3 py-3 text-end">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rules.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-5 text-secondary">
                    Chưa có chính sách hoa hồng nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                rules.map((rule) => (
                  <tr key={rule.id}>
                    <td className="ps-3 py-3">
                      <div className="fw-bold">{rule.organizationName}</div>
                      {rule.organizationStatus !== "APPROVED" ? (
                        <div className="small text-secondary">{rule.organizationStatus}</div>
                      ) : null}
                    </td>
                    <td className="py-3 text-end tc-tabular fw-semibold text-nowrap">
                      {rule.ratePercent}%
                    </td>
                    <td className="py-3 text-end tc-tabular fw-semibold text-nowrap">
                      {formatCurrencyVnd(rule.fixedFee)}
                    </td>
                    <td className="py-3 small tc-tabular text-nowrap">
                      <span>{formatVnDateTime(rule.effectiveFrom)}</span>
                      <span className="mx-1 text-secondary">→</span>
                      <span>{formatVnDateTime(rule.effectiveTo)}</span>
                    </td>
                    <td className="py-3 text-end tc-tabular fw-semibold">
                      {rule.boundEventCount}
                    </td>
                    <td className="py-3 text-nowrap">{renderStatusPill(rule)}</td>
                    <td className="pe-3 py-3 text-end text-nowrap">
                      <div className="d-inline-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-tc-outline px-3"
                          disabled={isPending || rule.isLocked}
                          title={
                            rule.isLocked
                              ? "Chính sách đã được gán cho sự kiện, không thể chỉnh sửa"
                              : "Chỉnh sửa chính sách"
                          }
                          onClick={() => openEditModal(rule)}
                        >
                          <i className="fa-solid fa-pen me-1" aria-hidden="true" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          className="btn btn-tc-outline px-3"
                          disabled={isPending || rule.isLocked}
                          title={
                            rule.isLocked
                              ? "Chính sách đã được gán cho sự kiện, không thể xóa"
                              : "Xóa chính sách"
                          }
                          onClick={() => {
                            setModalError(null);
                            setDeleteTarget(rule);
                          }}
                        >
                          <i className="fa-solid fa-trash me-1" aria-hidden="true" />
                          Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      <ConfirmModal
        open={formMode !== null}
        title={
          formMode === "edit" ? "Chỉnh sửa chính sách hoa hồng" : "Thêm chính sách hoa hồng"
        }
        confirmLabel={formMode === "edit" ? "Lưu thay đổi" : "Tạo chính sách"}
        variant="dark"
        loading={isPending}
        onConfirm={handleFormConfirm}
        onClose={closeFormModal}
        description={
          formMode === "edit" && editingRule ? (
            <span>
              Cập nhật quy tắc hoa hồng chưa gắn sự kiện của{" "}
              <strong>{editingRule.organizationName}</strong>.
            </span>
          ) : (
            <span>Thiết lập tỷ lệ phần trăm và phí cố định mỗi đơn cho tổ chức đã duyệt.</span>
          )
        }
      >
        {modalError ? (
          <div
            className="alert alert-danger small py-2 mb-3"
            style={{ border: "1px solid var(--status-red-bd)" }}
            role="alert"
          >
            {modalError}
          </div>
        ) : null}

        {formMode === "create" ? (
          <div className="mb-3">
            <label htmlFor="commission-org-select" className="form-label small fw-semibold">
              Tổ chức <span className="text-danger">*</span>
            </label>
            <select
              id="commission-org-select"
              className="form-select"
              value={orgInput}
              onChange={(e) => setOrgInput(e.target.value)}
              disabled={isPending}
            >
              {approvedOrgs.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </div>
        ) : editingRule ? (
          <div className="mb-3 border bg-light px-3 py-2 small">
            <span className="text-secondary d-block">Tổ chức</span>
            <span className="fw-bold">{editingRule.organizationName}</span>
          </div>
        ) : null}

        <div className="row g-3 mb-3">
          <div className="col-sm-6">
            <label htmlFor="commission-rate-input" className="form-label small fw-semibold">
              Tỷ lệ hoa hồng (%) <span className="text-danger">*</span>
            </label>
            <input
              id="commission-rate-input"
              type="number"
              step="0.0001"
              min="0"
              max="100"
              className="form-control tc-tabular"
              value={ratePercentInput}
              onChange={(e) => setRatePercentInput(e.target.value)}
              disabled={isPending}
            />
            <div className="form-text small">0–100%, tối đa 4 số thập phân.</div>
          </div>

          <div className="col-sm-6">
            <label htmlFor="commission-fee-input" className="form-label small fw-semibold">
              Phí cố định / đơn (VNĐ) <span className="text-danger">*</span>
            </label>
            <input
              id="commission-fee-input"
              type="number"
              step="1000"
              min="0"
              className="form-control tc-tabular"
              value={fixedFeeInput}
              onChange={(e) => setFixedFeeInput(e.target.value)}
              disabled={isPending}
            />
            <div className="form-text small">Số nguyên ≥ 0 (miễn khi đơn 0 ₫).</div>
          </div>
        </div>

        <div className="mb-3">
          <label htmlFor="commission-from-input" className="form-label small fw-semibold">
            Bắt đầu hiệu lực — Giờ Việt Nam (UTC+7) <span className="text-danger">*</span>
          </label>
          <input
            id="commission-from-input"
            type="datetime-local"
            className="form-control tc-tabular"
            value={effectiveFromInput}
            onChange={(e) => setEffectiveFromInput(e.target.value)}
            disabled={isPending}
          />
        </div>

        <div className="mb-1">
          <label htmlFor="commission-to-input" className="form-label small fw-semibold">
            Kết thúc hiệu lực — Giờ Việt Nam (UTC+7) <span className="text-danger">*</span>
          </label>
          <input
            id="commission-to-input"
            type="datetime-local"
            className="form-control tc-tabular"
            value={effectiveToInput}
            onChange={(e) => setEffectiveToInput(e.target.value)}
            disabled={isPending}
          />
        </div>
      </ConfirmModal>

      {/* Delete Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Xóa chính sách hoa hồng"
        confirmLabel="Xác nhận xóa"
        variant="danger"
        loading={isPending}
        onConfirm={handleDeleteConfirm}
        onClose={() => {
          setDeleteTarget(null);
          setModalError(null);
        }}
        description={
          deleteTarget ? (
            <span>
              Bạn có chắc chắn muốn xóa vĩnh viễn chính sách{" "}
              <strong className="tc-tabular">
                {deleteTarget.ratePercent}% + {formatCurrencyVnd(deleteTarget.fixedFee)}
              </strong>{" "}
              của <strong>{deleteTarget.organizationName}</strong>?
            </span>
          ) : null
        }
      >
        {modalError ? (
          <div
            className="alert alert-danger small py-2 mb-0"
            style={{ border: "1px solid var(--status-red-bd)" }}
            role="alert"
          >
            {modalError}
          </div>
        ) : (
          <p className="small text-secondary mb-0">
            Hành động này chỉ khả dụng khi chưa có sự kiện nào gắn với chính sách này và sẽ được ghi
            vào nhật ký kiểm toán.
          </p>
        )}
      </ConfirmModal>
    </div>
  );
}
