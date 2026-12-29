"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import { formatCurrencyVnd } from "@/lib/money";
import { formatVnDateTime, toVnDatetimeLocal } from "@/lib/time";
import {
  createCouponAction,
  deleteCouponAction,
  toggleCouponActiveAction,
  updateCouponAction,
} from "../actions";
import {
  type DiscountType,
  parseStrictIntegerInput,
  parseStrictNumberInput,
} from "../validators";

export interface SerializedOrganizerCoupon {
  id: string;
  organizationId: string;
  code: string;
  discountType: DiscountType;
  percentageValue: number | null;
  fixedAmount: number | null;
  maxDiscountAmount: number | null;
  maxUses: number;
  validFromIso: string;
  validToIso: string;
  active: boolean;
  createdAtIso: string;
  updatedAtIso: string;
  reservedCount: number;
  consumedCount: number;
  usedCount: number;
  totalRedemptions: number;
  orderReferenceCount: number;
  canDelete: boolean;
}

interface Props {
  orgId: string;
  orgName: string;
  coupons: SerializedOrganizerCoupon[];
  serverNowIso: string;
}

type FilterTab = "ALL" | "ACTIVE" | "INACTIVE" | "EXPIRED";

interface CouponFormState {
  code: string;
  discountType: DiscountType;
  percentageInput: string;
  fixedAmountInput: string;
  maxDiscountAmountInput: string;
  maxUsesInput: string;
  validFromLocal: string;
  validToLocal: string;
  active: boolean;
}

function buildDefaultForm(serverNowMs: number): CouponFormState {
  const start = new Date(serverNowMs);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 30 * 24 * 3_600_000);
  return {
    code: "",
    discountType: "PERCENTAGE",
    percentageInput: "",
    fixedAmountInput: "",
    maxDiscountAmountInput: "",
    maxUsesInput: "100",
    validFromLocal: toVnDatetimeLocal(start),
    validToLocal: toVnDatetimeLocal(end),
    active: true,
  };
}

function buildEditForm(coupon: SerializedOrganizerCoupon): CouponFormState {
  return {
    code: coupon.code,
    discountType: coupon.discountType,
    percentageInput: coupon.percentageValue !== null ? String(coupon.percentageValue) : "",
    fixedAmountInput: coupon.fixedAmount !== null ? String(coupon.fixedAmount) : "",
    maxDiscountAmountInput:
      coupon.maxDiscountAmount !== null ? String(coupon.maxDiscountAmount) : "",
    maxUsesInput: String(coupon.maxUses),
    validFromLocal: toVnDatetimeLocal(new Date(coupon.validFromIso)),
    validToLocal: toVnDatetimeLocal(new Date(coupon.validToIso)),
    active: coupon.active,
  };
}

function formatPercent(value: number): string {
  return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value)}%`;
}

function getCouponBucket(coupon: SerializedOrganizerCoupon, nowMs: number): Exclude<FilterTab, "ALL"> {
  if (new Date(coupon.validToIso).getTime() <= nowMs) {
    return "EXPIRED";
  }
  return coupon.active ? "ACTIVE" : "INACTIVE";
}

function validateFormClientSide(form: CouponFormState): string | null {
  const code = form.code.trim().toUpperCase();
  if (code.length < 3 || code.length > 50 || !/^[A-Z0-9_-]+$/.test(code)) {
    return "Mã khuyến mãi phải từ 3 đến 50 ký tự, chỉ gồm chữ cái không dấu (A-Z), số, '-' và '_'.";
  }

  if (form.discountType === "PERCENTAGE") {
    if (form.percentageInput.trim() === "") {
      return "Vui lòng nhập phần trăm giảm giá (lớn hơn 0% và tối đa 30%).";
    }
    const pct = parseStrictNumberInput(form.percentageInput);
    if (pct === null || pct <= 0 || pct > 30) {
      return "Phần trăm giảm giá phải là số lớn hơn 0% và tối đa 30%.";
    }
    if (!/^\d+(\.\d{1,2})?$/.test(String(pct))) {
      return "Phần trăm giảm giá chỉ hỗ trợ tối đa 2 chữ số thập phân.";
    }
  } else {
    if (form.fixedAmountInput.trim() === "") {
      return "Vui lòng nhập số tiền giảm cố định (VNĐ).";
    }
    const fixed = parseStrictIntegerInput(form.fixedAmountInput);
    if (fixed === null || fixed <= 0) {
      return "Số tiền giảm cố định phải là số nguyên lớn hơn 0 (VNĐ).";
    }
  }

  const rawCap = form.maxDiscountAmountInput.trim();
  if (rawCap !== "") {
    const cap = parseStrictIntegerInput(rawCap);
    if (cap === null || cap < 0) {
      return "Mức giảm tối đa phải là số nguyên không âm (VNĐ).";
    }
  }

  if (form.maxUsesInput.trim() === "") {
    return "Vui lòng nhập số lượt tối đa.";
  }
  const maxUses = parseStrictIntegerInput(form.maxUsesInput);
  if (maxUses === null || maxUses < 1 || maxUses > 1_000_000) {
    return "Số lượt tối đa phải là số nguyên từ 1 đến 1.000.000.";
  }

  if (form.validFromLocal.trim() === "" || form.validToLocal.trim() === "") {
    return "Vui lòng chọn đầy đủ thời gian hiệu lực.";
  }
  if (form.validFromLocal >= form.validToLocal) {
    return "Thời gian kết thúc hiệu lực phải sau thời gian bắt đầu hiệu lực.";
  }

  return null;
}

export function CouponsManager({ orgId, orgName, coupons, serverNowIso }: Props) {
  const router = useRouter();
  const modalTitleId = useId();
  const serverNowMs = useMemo(() => new Date(serverNowIso).getTime(), [serverNowIso]);

  const [activeTab, setActiveTab] = useState<FilterTab>("ALL");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);

  // Create / Edit modal state
  const [editorMode, setEditorMode] = useState<
    | { type: "create" }
    | { type: "edit"; coupon: SerializedOrganizerCoupon }
    | null
  >(null);
  const [form, setForm] = useState<CouponFormState>(() => buildDefaultForm(serverNowMs));
  const [editorError, setEditorError] = useState<string | null>(null);
  const [editorBusy, setEditorBusy] = useState(false);

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<SerializedOrganizerCoupon | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (!editorMode) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !editorBusy) {
        setEditorMode(null);
        setEditorError(null);
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [editorMode, editorBusy]);

  const counts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let expired = 0;
    let totalUsed = 0;
    let totalReserved = 0;
    let totalConsumed = 0;

    for (const c of coupons) {
      const bucket = getCouponBucket(c, serverNowMs);
      if (bucket === "ACTIVE") active += 1;
      else if (bucket === "INACTIVE") inactive += 1;
      else expired += 1;

      totalUsed += c.usedCount;
      totalReserved += c.reservedCount;
      totalConsumed += c.consumedCount;
    }

    return {
      all: coupons.length,
      active,
      inactive,
      expired,
      totalUsed,
      totalReserved,
      totalConsumed,
    };
  }, [coupons, serverNowMs]);

  const filteredCoupons = useMemo(() => {
    if (activeTab === "ALL") return coupons;
    return coupons.filter((c) => getCouponBucket(c, serverNowMs) === activeTab);
  }, [coupons, activeTab, serverNowMs]);

  function openCreateModal() {
    setFeedback(null);
    setEditorError(null);
    setForm(buildDefaultForm(serverNowMs));
    setEditorMode({ type: "create" });
  }

  function openEditModal(coupon: SerializedOrganizerCoupon) {
    setFeedback(null);
    setEditorError(null);
    setForm(buildEditForm(coupon));
    setEditorMode({ type: "edit", coupon });
  }

  async function handleSaveCoupon(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editorMode) return;

    const clientErr = validateFormClientSide(form);
    if (clientErr) {
      setEditorError(clientErr);
      return;
    }

    setEditorBusy(true);
    setEditorError(null);
    setFeedback(null);

    try {
      const commonPayload = {
        orgId,
        code: form.code.trim().toUpperCase(),
        discountType: form.discountType,
        percentageInput: form.discountType === "PERCENTAGE" ? form.percentageInput : null,
        fixedAmountInput: form.discountType === "FIXED_AMOUNT" ? form.fixedAmountInput : null,
        maxDiscountAmountInput: form.maxDiscountAmountInput,
        maxUsesInput: form.maxUsesInput,
        validFromLocal: form.validFromLocal,
        validToLocal: form.validToLocal,
        active: form.active,
      };

      if (editorMode.type === "create") {
        const res = await createCouponAction(commonPayload);
        if (!res.ok) {
          setEditorError(res.error);
          return;
        }
        setFeedback({
          type: "success",
          text: `Đã tạo mã khuyến mãi "${commonPayload.code}" thành công.`,
        });
      } else {
        const res = await updateCouponAction({
          ...commonPayload,
          couponId: editorMode.coupon.id,
        });
        if (!res.ok) {
          setEditorError(res.error);
          return;
        }
        setFeedback({
          type: "success",
          text: `Đã cập nhật mã khuyến mãi "${commonPayload.code}".`,
        });
      }

      setEditorMode(null);
      setEditorError(null);
      router.refresh();
    } finally {
      setEditorBusy(false);
    }
  }

  async function handleToggleActive(coupon: SerializedOrganizerCoupon) {
    setBusyToggleId(coupon.id);
    setFeedback(null);
    try {
      const nextActive = !coupon.active;
      const res = await toggleCouponActiveAction({
        orgId,
        couponId: coupon.id,
        active: nextActive,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "success",
        text: nextActive
          ? `Đã bật mã khuyến mãi "${coupon.code}".`
          : `Đã tắt mã khuyến mãi "${coupon.code}".`,
      });
      router.refresh();
    } finally {
      setBusyToggleId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError(null);
    setFeedback(null);

    try {
      const res = await deleteCouponAction({
        orgId,
        couponId: deleteTarget.id,
      });
      if (!res.ok) {
        setDeleteError(res.error);
        return;
      }
      setFeedback({
        type: "success",
        text: `Đã xóa mã khuyến mãi "${deleteTarget.code}".`,
      });
      setDeleteTarget(null);
      router.refresh();
    } finally {
      setDeleteBusy(false);
    }
  }

  const tabs: Array<{ key: FilterTab; label: string; count: number }> = [
    { key: "ALL", label: "Tất cả", count: counts.all },
    { key: "ACTIVE", label: "Đang bật", count: counts.active },
    { key: "INACTIVE", label: "Đang tắt", count: counts.inactive },
    { key: "EXPIRED", label: "Hết hạn", count: counts.expired },
  ];

  return (
    <div className="d-flex flex-column gap-4">
      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`p-3 border d-flex justify-content-between align-items-center gap-3 ${
            feedback.type === "error"
              ? "border-danger bg-danger-subtle text-danger-emphasis"
              : "border-success bg-success-subtle text-success-emphasis"
          }`}
        >
          <span className="small fw-medium">{feedback.text}</span>
          <button
            type="button"
            className="btn btn-tc-outline p-0 d-inline-flex align-items-center justify-content-center flex-shrink-0"
            style={{ width: 44, height: 44, minHeight: 44 }}
            aria-label="Đóng thông báo"
            onClick={() => setFeedback(null)}
          >
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* KPI Summary */}
      <div className="row g-3">
        <div className="col-md-4">
          <div className="tc-panel tc-panel-accent h-100">
            <div className="small text-secondary text-uppercase fw-bold mb-1">
              Tổng mã khuyến mãi
            </div>
            <div className="h2 fw-bold mb-1 tc-tabular">{counts.all}</div>
            <div className="small text-secondary">{orgName}</div>
          </div>
        </div>
        <div className="col-md-4">
          <div className="tc-panel h-100">
            <div className="small text-secondary text-uppercase fw-bold mb-1">Đang bật</div>
            <div className="h2 fw-bold mb-1 tc-tabular">{counts.active}</div>
            <div className="small text-secondary tc-tabular">
              {counts.inactive} đang tắt · {counts.expired} hết hạn
            </div>
          </div>
        </div>
        <div className="col-md-4">
          <div className="tc-panel h-100">
            <div className="small text-secondary text-uppercase fw-bold mb-1">
              Tổng lượt đã dùng
            </div>
            <div className="h2 fw-bold mb-1 tc-tabular">{counts.totalUsed}</div>
            <div className="small text-secondary tc-tabular">
              {counts.totalConsumed} hoàn tất · {counts.totalReserved} đang giữ
            </div>
          </div>
        </div>
      </div>

      {/* Policy Notice + Action Bar */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
        <div className="tc-callout flex-grow-1 mb-0">
          <strong>Chính sách chiết khấu:</strong> Mã giảm giá áp dụng tối đa 30% giá trị đơn hàng.
          Các mã đã phát sinh lượt giữ/sử dụng hoặc gắn với đơn hàng chỉ có thể tắt thay vì xóa.
        </div>
        <button
          type="button"
          className="btn btn-tc-primary px-4 d-inline-flex align-items-center text-nowrap"
          onClick={openCreateModal}
        >
          <i className="fa-solid fa-plus me-2" aria-hidden="true" />
          Tạo mã khuyến mãi
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="d-flex flex-wrap gap-2" role="tablist" aria-label="Lọc trạng thái mã khuyến mãi">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`btn px-3 d-inline-flex align-items-center gap-2 ${
                isActive ? "btn-tc-dark" : "btn-tc-outline"
              }`}
              onClick={() => setActiveTab(tab.key)}
            >
              <span>{tab.label}</span>
              <span className="tc-tabular small opacity-75">({tab.count})</span>
            </button>
          );
        })}
      </div>

      {/* Coupons Table */}
      <div className="tc-panel p-0">
        {filteredCoupons.length === 0 ? (
          <div className="p-5 text-center text-secondary">
            <p className="mb-3">
              {coupons.length === 0
                ? "Tổ chức chưa có mã khuyến mãi nào."
                : "Không có mã khuyến mãi nào trong mục này."}
            </p>
            {coupons.length === 0 ? (
              <button
                type="button"
                className="btn btn-tc-primary px-4"
                onClick={openCreateModal}
              >
                <i className="fa-solid fa-plus me-2" aria-hidden="true" />
                Tạo mã khuyến mãi
              </button>
            ) : null}
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead className="table-light">
                <tr className="small text-uppercase">
                  <th className="ps-3 py-3">Mã</th>
                  <th className="py-3">Loại giảm giá</th>
                  <th className="py-3">Trần giảm</th>
                  <th className="py-3 text-end">Lượt dùng</th>
                  <th className="py-3">Thời gian hiệu lực</th>
                  <th className="py-3">Trạng thái</th>
                  <th className="pe-3 py-3 text-end">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filteredCoupons.map((coupon) => {
                  const bucket = getCouponBucket(coupon, serverNowMs);
                  const isExpired = bucket === "EXPIRED";
                  const isUpcoming =
                    !isExpired && new Date(coupon.validFromIso).getTime() > serverNowMs;
                  const remaining = Math.max(0, coupon.maxUses - coupon.usedCount);
                  const isRowBusy = busyToggleId === coupon.id;
                  const deleteTooltip = !coupon.canDelete
                    ? `Không thể xóa vì mã đã phát sinh ${coupon.totalRedemptions} lượt giữ/dùng và ${coupon.orderReferenceCount} đơn hàng tham chiếu. Hãy tắt mã thay thế.`
                    : `Xóa mã ${coupon.code}`;

                  return (
                    <tr key={coupon.id}>
                      <td className="ps-3 py-3">
                        <span className="tc-mono fw-bold">{coupon.code}</span>
                      </td>
                      <td className="py-3">
                        <div className="fw-semibold tc-tabular">
                          {coupon.discountType === "PERCENTAGE" && coupon.percentageValue !== null
                            ? formatPercent(coupon.percentageValue)
                            : coupon.fixedAmount !== null
                              ? formatCurrencyVnd(coupon.fixedAmount)
                              : "—"}
                        </div>
                        <div className="small text-secondary">
                          {coupon.discountType === "PERCENTAGE" ? "Phần trăm (%)" : "Số tiền cố định (VNĐ)"}
                        </div>
                      </td>
                      <td className="py-3 tc-tabular small">
                        {coupon.maxDiscountAmount !== null
                          ? formatCurrencyVnd(coupon.maxDiscountAmount)
                          : "Không giới hạn"}
                      </td>
                      <td className="py-3 text-end tc-tabular">
                        <div className="fw-semibold">
                          {coupon.usedCount.toLocaleString("vi-VN")} /{" "}
                          {coupon.maxUses.toLocaleString("vi-VN")}
                        </div>
                        <div className="small text-secondary">
                          Còn {remaining.toLocaleString("vi-VN")}
                          {coupon.reservedCount > 0 ? ` · ${coupon.reservedCount} giữ` : ""}
                        </div>
                      </td>
                      <td className="py-3 small tc-tabular text-nowrap">
                        <div>Từ: {formatVnDateTime(coupon.validFromIso)}</div>
                        <div className="text-secondary">
                          Đến: {formatVnDateTime(coupon.validToIso)}
                        </div>
                      </td>
                      <td className="py-3">
                        <div className="d-flex flex-wrap gap-1 align-items-center">
                          {isExpired ? (
                            <StatusPill status="EXPIRED" />
                          ) : coupon.active ? (
                            <StatusPill status="ACTIVE" label="Đang bật" />
                          ) : (
                            <StatusPill status="DISABLED" label="Đang tắt" />
                          )}
                          {isUpcoming ? (
                            <StatusPill status="PENDING" label="Chưa mở" />
                          ) : null}
                        </div>
                        {isExpired && !coupon.active ? (
                          <div className="small text-secondary mt-1">Đang tắt</div>
                        ) : null}
                      </td>
                      <td className="pe-3 py-3 text-end text-nowrap">
                        <div className="d-inline-flex gap-2 align-items-center">
                          <button
                            type="button"
                            className="btn btn-tc-outline px-3"
                            disabled={isRowBusy}
                            onClick={() => openEditModal(coupon)}
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            className={`btn px-3 ${coupon.active ? "btn-tc-outline" : "btn-tc-dark"}`}
                            disabled={isRowBusy}
                            onClick={() => void handleToggleActive(coupon)}
                          >
                            {isRowBusy ? "..." : coupon.active ? "Tắt" : "Bật"}
                          </button>
                          <span
                            className="d-inline-block"
                            title={deleteTooltip}
                            tabIndex={!coupon.canDelete ? 0 : undefined}
                          >
                            <button
                              type="button"
                              className="btn btn-outline-danger px-3"
                              disabled={!coupon.canDelete || isRowBusy}
                              aria-label={`Xóa mã ${coupon.code}`}
                              style={
                                !coupon.canDelete ? { pointerEvents: "none" } : undefined
                              }
                              onClick={() => {
                                if (!coupon.canDelete) return;
                                setDeleteError(null);
                                setDeleteTarget(coupon);
                              }}
                            >
                              Xóa
                            </button>
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {editorMode ? (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
          style={{ backgroundColor: "rgba(17, 17, 17, 0.65)", zIndex: 1060 }}
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !editorBusy) {
              setEditorMode(null);
              setEditorError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            className="bg-white border border-dark w-100 overflow-auto"
            style={{
              maxWidth: 640,
              maxHeight: "92vh",
              borderRadius: 0,
              borderTop: "3px solid var(--primary)",
            }}
          >
            <div className="d-flex align-items-center justify-content-between px-4 py-3 border-bottom">
              <h2 id={modalTitleId} className="h5 mb-0 fw-bold">
                {editorMode.type === "create"
                  ? "Tạo mã khuyến mãi"
                  : `Sửa mã khuyến mãi ${editorMode.coupon.code}`}
              </h2>
              <button
                type="button"
                className="btn btn-sm border-0 p-0 d-inline-flex align-items-center justify-content-center"
                style={{ width: 44, height: 44, minHeight: 44 }}
                aria-label="Đóng"
                disabled={editorBusy}
                onClick={() => {
                  setEditorMode(null);
                  setEditorError(null);
                }}
              >
                <i className="fa-solid fa-xmark fs-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveCoupon} noValidate>
              <div className="px-4 py-3">
                <div className="row g-3">
                  <div className="col-md-6">
                    <label
                      htmlFor="coupon-code-input"
                      className="form-label small fw-bold text-uppercase"
                    >
                      Mã khuyến mãi <span className="text-danger">*</span>
                    </label>
                    <input
                      id="coupon-code-input"
                      type="text"
                      className="form-control tc-mono"
                      maxLength={50}
                      autoComplete="off"
                      placeholder="VD: SUMMER2026"
                      value={form.code}
                      disabled={editorBusy}
                      onChange={(e) => setForm((prev) => ({ ...prev, code: e.target.value }))}
                      required
                    />
                    <div className="form-text">3–50 ký tự: A–Z, 0–9, dấu gạch ngang/dưới.</div>
                  </div>

                  <div className="col-md-6">
                    <label
                      htmlFor="coupon-type-select"
                      className="form-label small fw-bold text-uppercase"
                    >
                      Loại giảm giá <span className="text-danger">*</span>
                    </label>
                    <select
                      id="coupon-type-select"
                      className="form-select"
                      value={form.discountType}
                      disabled={editorBusy}
                      onChange={(e) => {
                        const nextType = e.target.value as DiscountType;
                        setForm((prev) => ({
                          ...prev,
                          discountType: nextType,
                          percentageInput: nextType === "PERCENTAGE" ? prev.percentageInput : "",
                          fixedAmountInput: nextType === "FIXED_AMOUNT" ? prev.fixedAmountInput : "",
                        }));
                      }}
                    >
                      <option value="PERCENTAGE">Phần trăm (%)</option>
                      <option value="FIXED_AMOUNT">Số tiền cố định (VNĐ)</option>
                    </select>
                  </div>

                  {form.discountType === "PERCENTAGE" ? (
                    <div className="col-md-6">
                      <label
                        htmlFor="coupon-pct-input"
                        className="form-label small fw-bold text-uppercase"
                      >
                        Phần trăm giảm (%) <span className="text-danger">*</span>
                      </label>
                      <input
                        id="coupon-pct-input"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max="30"
                        className="form-control tc-tabular"
                        placeholder="VD: 15"
                        value={form.percentageInput}
                        disabled={editorBusy}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, percentageInput: e.target.value }))
                        }
                        required
                      />
                      <div className="form-text">Lớn hơn 0% và tối đa 30% (tối đa 2 số thập phân).</div>
                    </div>
                  ) : (
                    <div className="col-md-6">
                      <label
                        htmlFor="coupon-fixed-input"
                        className="form-label small fw-bold text-uppercase"
                      >
                        Số tiền giảm cố định (VNĐ) <span className="text-danger">*</span>
                      </label>
                      <input
                        id="coupon-fixed-input"
                        type="number"
                        step="1"
                        min="1"
                        className="form-control tc-tabular"
                        placeholder="VD: 50000"
                        value={form.fixedAmountInput}
                        disabled={editorBusy}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, fixedAmountInput: e.target.value }))
                        }
                        required
                      />
                      <div className="form-text">Số nguyên dương; áp dụng trần 30% giá trị đơn.</div>
                    </div>
                  )}

                  <div className="col-md-6">
                    <label
                      htmlFor="coupon-max-discount-input"
                      className="form-label small fw-bold text-uppercase"
                    >
                      Mức giảm tối đa (VNĐ)
                    </label>
                    <input
                      id="coupon-max-discount-input"
                      type="number"
                      step="1"
                      min="0"
                      className="form-control tc-tabular"
                      placeholder="Không giới hạn"
                      value={form.maxDiscountAmountInput}
                      disabled={editorBusy}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, maxDiscountAmountInput: e.target.value }))
                      }
                    />
                    <div className="form-text">Không bắt buộc. Nhập số nguyên không âm.</div>
                  </div>

                  <div className="col-md-6">
                    <label
                      htmlFor="coupon-max-uses-input"
                      className="form-label small fw-bold text-uppercase"
                    >
                      Số lượt tối đa <span className="text-danger">*</span>
                    </label>
                    <input
                      id="coupon-max-uses-input"
                      type="number"
                      step="1"
                      min="1"
                      max="1000000"
                      className="form-control tc-tabular"
                      value={form.maxUsesInput}
                      disabled={editorBusy}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, maxUsesInput: e.target.value }))
                      }
                      required
                    />
                    {editorMode.type === "edit" ? (
                      <div className="form-text tc-tabular">
                        Đang giữ/đã dùng hiện tại: {editorMode.coupon.usedCount} lượt.
                      </div>
                    ) : (
                      <div className="form-text">Từ 1 đến 1.000.000 lượt.</div>
                    )}
                  </div>

                  <div className="col-md-6 d-flex align-items-end pb-2">
                    <div className="form-check">
                      <input
                        id="coupon-active-check"
                        type="checkbox"
                        className="form-check-input"
                        checked={form.active}
                        disabled={editorBusy}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, active: e.target.checked }))
                        }
                      />
                      <label htmlFor="coupon-active-check" className="form-check-label fw-semibold">
                        Kích hoạt mã khuyến mãi
                      </label>
                    </div>
                  </div>

                  <div className="col-md-6">
                    <label
                      htmlFor="coupon-valid-from-input"
                      className="form-label small fw-bold text-uppercase"
                    >
                      Hiệu lực từ (Giờ Việt Nam) <span className="text-danger">*</span>
                    </label>
                    <input
                      id="coupon-valid-from-input"
                      type="datetime-local"
                      className="form-control tc-tabular"
                      value={form.validFromLocal}
                      disabled={editorBusy}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, validFromLocal: e.target.value }))
                      }
                      required
                    />
                  </div>

                  <div className="col-md-6">
                    <label
                      htmlFor="coupon-valid-to-input"
                      className="form-label small fw-bold text-uppercase"
                    >
                      Hiệu lực đến (Giờ Việt Nam) <span className="text-danger">*</span>
                    </label>
                    <input
                      id="coupon-valid-to-input"
                      type="datetime-local"
                      className="form-control tc-tabular"
                      value={form.validToLocal}
                      disabled={editorBusy}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, validToLocal: e.target.value }))
                      }
                      required
                    />
                  </div>
                </div>

                {editorError ? (
                  <div role="alert" className="alert alert-danger py-2 px-3 small mt-3 mb-0">
                    {editorError}
                  </div>
                ) : null}
              </div>

              <div className="d-flex justify-content-end gap-2 px-4 py-3 border-top bg-light">
                <button
                  type="button"
                  className="btn btn-tc-outline px-4"
                  disabled={editorBusy}
                  onClick={() => {
                    setEditorMode(null);
                    setEditorError(null);
                  }}
                >
                  Hủy
                </button>
                <button type="submit" className="btn btn-tc-primary px-4" disabled={editorBusy}>
                  {editorBusy
                    ? "Đang lưu..."
                    : editorMode.type === "create"
                      ? "Tạo mã"
                      : "Lưu thay đổi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Delete Confirm Modal */}
      <ConfirmModal
        open={deleteTarget !== null}
        title="Xác nhận xóa mã khuyến mãi"
        confirmLabel="Xóa vĩnh viễn"
        variant="danger"
        loading={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => {
          if (!deleteBusy) {
            setDeleteError(null);
            setDeleteTarget(null);
          }
        }}
        description={
          deleteTarget ? (
            <span>
              Bạn có chắc chắn muốn xóa vĩnh viễn mã khuyến mãi{" "}
              <strong className="tc-mono">{deleteTarget.code}</strong>? Thao tác này không thể hoàn
              tác.
            </span>
          ) : null
        }
      >
        {deleteError ? (
          <div role="alert" className="alert alert-danger py-2 px-3 small mt-3 mb-0">
            {deleteError}
          </div>
        ) : null}
      </ConfirmModal>
    </div>
  );
}
