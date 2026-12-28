"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Pagination } from "@/components/Pagination";
import { StatusPill } from "@/components/StatusPill";
import { formatCurrencyVnd, formatVnd } from "@/lib/money";
import { formatVnDate, formatVnDateTime } from "@/lib/time";
import { publishEventAction, rejectEventAction, setEventArchiveStateAction } from "../actions";
import type { EventStatus, ZoneType } from "../validators";

export interface SerializedAdminCommissionRule {
  id: string;
  organizationId: string;
  ratePercent: string;
  fixedFee: number;
  effectiveFrom: string;
  effectiveTo: string;
}

export interface SerializedAdminEventItem {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationStatus: string;
  categoryName: string;
  title: string;
  description: string;
  venueName: string;
  venueAddress: string;
  coverImageUrl: string | null;
  status: EventStatus;
  rejectionReason: string | null;
  archivedAt: string | null;
  archiveReason: string | null;
  commissionRuleId: string | null;
  saleStart: string;
  saleEnd: string;
  startTime: string;
  endTime: string;
  zoneCount: number;
  seatedZoneCount: number;
  emptySeatedZoneCount: number;
  totalSeatsOrCapacity: number;
  zonesSummary: Array<{
    id: string;
    name: string;
    type: ZoneType;
    price: number;
    capacityOrSeats: number;
  }>;
  commissionRules: SerializedAdminCommissionRule[];
  updatedAt: string;
}

interface Props {
  items: SerializedAdminEventItem[];
  counts: {
    all: number;
    pending: number;
    published: number;
    rejected: number;
    draft: number;
    cancelled: number;
  };
  initialStatus: "ALL" | EventStatus;
}

const PAGE_SIZE = 10;

type AdminModal =
  | { type: "approve"; item: SerializedAdminEventItem }
  | { type: "reject"; item: SerializedAdminEventItem }
  | { type: "archive"; item: SerializedAdminEventItem; nextArchived: boolean }
  | null;

function isRuleValidForEvent(rule: SerializedAdminCommissionRule, eventStartIso: string): boolean {
  const nowMs = Date.now();
  const fromMs = new Date(rule.effectiveFrom).getTime();
  const toMs = new Date(rule.effectiveTo).getTime();
  const startMs = new Date(eventStartIso).getTime();
  return fromMs <= nowMs && nowMs < toMs && fromMs <= startMs && startMs < toMs;
}

export function AdminEventApprovalList({ items, counts, initialStatus }: Props) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"ALL" | EventStatus>(initialStatus);
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [modal, setModal] = useState<AdminModal>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [selectedRuleId, setSelectedRuleId] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [archiveReason, setArchiveReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const filtered = useMemo(() => {
    if (activeTab === "ALL") return items;
    return items.filter((item) => item.status === activeTab);
  }, [items, activeTab]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const tabs: Array<{ key: "ALL" | EventStatus; label: string; count: number }> = [
    { key: "PENDING_APPROVAL", label: "Chờ duyệt", count: counts.pending },
    { key: "PUBLISHED", label: "Đang công khai", count: counts.published },
    { key: "REJECTED", label: "Từ chối", count: counts.rejected },
    { key: "DRAFT", label: "Nháp", count: counts.draft },
    { key: "CANCELLED", label: "Đã hủy", count: counts.cancelled },
    { key: "ALL", label: "Tất cả", count: counts.all },
  ];

  function openApproveModal(item: SerializedAdminEventItem) {
    const firstValid =
      item.commissionRules.find((r) => isRuleValidForEvent(r, item.startTime)) ??
      item.commissionRules[0];
    setSelectedRuleId(firstValid?.id ?? "");
    setModalError(null);
    setModal({ type: "approve", item });
  }

  async function handleConfirm() {
    if (!modal) return;
    setBusy(true);
    setModalError(null);
    setFeedback(null);

    try {
      if (modal.type === "approve") {
        if (!selectedRuleId) {
          setModalError("Vui lòng chọn chính sách hoa hồng.");
          return;
        }
        const res = await publishEventAction({
          eventId: modal.item.id,
          commissionRuleId: selectedRuleId,
        });
        if (!res.ok) {
          setModalError(res.error);
        } else {
          setFeedback({
            type: "success",
            text: `Đã phê duyệt và công khai sự kiện "${modal.item.title}".`,
          });
          setModal(null);
          router.refresh();
        }
      } else if (modal.type === "reject") {
        const res = await rejectEventAction({
          eventId: modal.item.id,
          reason: rejectReason,
        });
        if (!res.ok) {
          setModalError(res.error);
        } else {
          setFeedback({
            type: "success",
            text: `Đã từ chối sự kiện "${modal.item.title}".`,
          });
          setModal(null);
          setRejectReason("");
          router.refresh();
        }
      } else if (modal.type === "archive") {
        const res = await setEventArchiveStateAction({
          eventId: modal.item.id,
          archived: modal.nextArchived,
          reason: modal.nextArchived ? archiveReason : undefined,
        });
        if (!res.ok) {
          setModalError(res.error);
        } else {
          setFeedback({
            type: "success",
            text: modal.nextArchived
              ? `Đã lưu trữ sự kiện "${modal.item.title}".`
              : `Đã bỏ lưu trữ sự kiện "${modal.item.title}".`,
          });
          setModal(null);
          setArchiveReason("");
          router.refresh();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {feedback ? (
        <div
          role="alert"
          className={`mb-4 p-3 border ${
            feedback.type === "error"
              ? "border-danger bg-danger-subtle text-danger-emphasis"
              : "border-success bg-success-subtle text-success-emphasis"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="d-flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Lọc trạng thái thẩm định">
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
              onClick={() => {
                setActiveTab(tab.key);
                setPage(1);
              }}
            >
              <span>{tab.label}</span>
              <span className="tc-tabular small opacity-75">({tab.count})</span>
            </button>
          );
        })}
      </div>

      {pageItems.length === 0 ? (
        <div className="tc-panel text-center text-secondary py-5">
          Không có sự kiện nào trong trạng thái này.
        </div>
      ) : (
        <div className="d-flex flex-column gap-3">
          {pageItems.map((item) => {
            const isExpanded = expandedId === item.id;
            const isArchived = item.archivedAt !== null;
            const missingCover = !item.coverImageUrl;
            const missingZones = item.zoneCount === 0;
            const hasEmptySeated = item.emptySeatedZoneCount > 0;
            const hasBlocker = missingCover || missingZones || hasEmptySeated;

            return (
              <article key={item.id} className="tc-panel p-3">
                <div className="row g-3 align-items-center">
                  <div className="col-auto">
                    <div
                      className="border bg-dark d-flex align-items-center justify-content-center overflow-hidden"
                      style={{ width: 128, height: 72 }}
                    >
                      {item.coverImageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.coverImageUrl}
                          alt={`Ảnh bìa ${item.title}`}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      ) : (
                        <span className="text-secondary small">Thiếu ảnh</span>
                      )}
                    </div>
                  </div>

                  <div className="col">
                    <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                      <h2 className="h6 fw-bold mb-0">{item.title}</h2>
                      <StatusPill status={item.status} />
                      {isArchived ? <StatusPill status="ARCHIVED" /> : null}
                    </div>
                    <div className="small text-secondary">
                      <strong>{item.organizationName}</strong> · {item.categoryName} ·{" "}
                      {item.venueName}
                    </div>
                    <div className="small text-secondary tc-tabular mt-1">
                      Mở bán: {formatVnDateTime(item.saleStart)} → {formatVnDateTime(item.saleEnd)}{" "}
                      | Sự kiện: {formatVnDateTime(item.startTime)} →{" "}
                      {formatVnDateTime(item.endTime)}
                    </div>
                    <div className="small tc-tabular mt-1">
                      <span className="me-3">
                        <strong>{item.zoneCount}</strong> khu vực
                      </span>
                      <span>
                        <strong>{item.totalSeatsOrCapacity.toLocaleString("vi-VN")}</strong> ghế /
                        chỗ
                      </span>
                    </div>
                    {hasBlocker && item.status === "PENDING_APPROVAL" ? (
                      <div className="small text-danger mt-1">
                        {missingCover ? "Thiếu ảnh bìa. " : ""}
                        {missingZones ? "Chưa có khu vực vé. " : ""}
                        {hasEmptySeated
                          ? `${item.emptySeatedZoneCount} khu ngồi chưa có sơ đồ ghế.`
                          : ""}
                      </div>
                    ) : null}
                  </div>

                  <div className="col-12 col-lg-auto d-flex flex-wrap gap-2 justify-content-lg-end">
                    <button
                      type="button"
                      className="btn btn-tc-outline btn-sm px-3"
                      onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    >
                      {isExpanded ? "Thu gọn" : "Xem hồ sơ"}
                    </button>

                    {item.status === "PENDING_APPROVAL" ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-tc-dark btn-sm px-3"
                          onClick={() => openApproveModal(item)}
                        >
                          Phê duyệt
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm px-3"
                          style={{ borderRadius: 0, minHeight: 44 }}
                          onClick={() => {
                            setModalError(null);
                            setRejectReason("");
                            setModal({ type: "reject", item });
                          }}
                        >
                          Từ chối
                        </button>
                      </>
                    ) : null}

                    <button
                      type="button"
                      className="btn btn-tc-outline btn-sm px-3"
                      onClick={() => {
                        setModalError(null);
                        setArchiveReason(item.archiveReason ?? "");
                        setModal({ type: "archive", item, nextArchived: !isArchived });
                      }}
                    >
                      {isArchived ? "Bỏ lưu trữ" : "Lưu trữ"}
                    </button>
                  </div>
                </div>

                {isExpanded ? (
                  <div className="border-top mt-3 pt-3">
                    <div className="row g-3">
                      <div className="col-md-7">
                        <div className="small fw-bold text-uppercase text-secondary mb-1">
                          Địa chỉ &amp; Mô tả
                        </div>
                        <div className="small mb-2">{item.venueAddress}</div>
                        <p className="small mb-0" style={{ whiteSpace: "pre-wrap" }}>
                          {item.description}
                        </p>
                        {item.rejectionReason ? (
                          <div className="tc-callout mt-3">
                            <strong>Lý do từ chối gần nhất:</strong> {item.rejectionReason}
                          </div>
                        ) : null}
                      </div>
                      <div className="col-md-5">
                        <div className="small fw-bold text-uppercase text-secondary mb-2">
                          Cấu trúc hạng vé ({item.zoneCount})
                        </div>
                        {item.zonesSummary.length === 0 ? (
                          <div className="small text-danger">Chưa thiết lập khu vực vé.</div>
                        ) : (
                          <div className="table-responsive">
                            <table className="table table-sm mb-0">
                              <thead className="table-light">
                                <tr>
                                  <th>Khu vực</th>
                                  <th>Loại</th>
                                  <th className="text-end">Giá</th>
                                  <th className="text-end">Chỗ</th>
                                </tr>
                              </thead>
                              <tbody>
                                {item.zonesSummary.map((z) => (
                                  <tr key={z.id}>
                                    <td>{z.name}</td>
                                    <td className="small">
                                      {z.type === "SEATED" ? "Ghế ngồi" : "Đứng"}
                                    </td>
                                    <td className="text-end tc-tabular small">
                                      {formatVnd(z.price)}
                                    </td>
                                    <td className="text-end tc-tabular small">
                                      {z.capacityOrSeats.toLocaleString("vi-VN")}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 ? (
        <Pagination
          currentPage={safePage}
          totalPages={totalPages}
          onPageChange={(next) => setPage(next)}
          className="mt-4"
        />
      ) : null}

      <ConfirmModal
        open={modal !== null}
        title={
          modal?.type === "approve"
            ? "Phê duyệt & Công khai sự kiện"
            : modal?.type === "reject"
              ? "Từ chối hồ sơ sự kiện"
              : modal?.type === "archive"
                ? modal.nextArchived
                  ? "Lưu trữ sự kiện"
                  : "Bỏ lưu trữ sự kiện"
                : ""
        }
        description={
          modal?.type === "approve" ? (
            <span>
              Chọn chính sách hoa hồng áp dụng cho <strong>{modal.item.title}</strong> (
              {modal.item.organizationName}). Chính sách phải có hiệu lực tại cả thời điểm duyệt và
              thời điểm bắt đầu sự kiện ({formatVnDateTime(modal.item.startTime)}).
            </span>
          ) : modal?.type === "reject" ? (
            <span>
              Nhập lý do từ chối cho <strong>{modal.item.title}</strong> để Ban Tổ Chức chỉnh sửa
              và gửi lại.
            </span>
          ) : modal?.type === "archive" ? (
            modal.nextArchived ? (
              <span>
                Lưu trữ sẽ ẩn <strong>{modal.item.title}</strong> khỏi danh mục công khai nhưng
                không thay đổi trạng thái sự kiện hay vô hiệu hóa vé đã bán.
              </span>
            ) : (
              <span>
                Khôi phục <strong>{modal.item.title}</strong> khỏi trạng thái lưu trữ?
              </span>
            )
          ) : null
        }
        confirmLabel={
          modal?.type === "approve"
            ? "Phê duyệt & Công khai"
            : modal?.type === "reject"
              ? "Xác nhận từ chối"
              : modal?.type === "archive"
                ? modal.nextArchived
                  ? "Lưu trữ"
                  : "Bỏ lưu trữ"
                : "Xác nhận"
        }
        variant={modal?.type === "reject" ? "danger" : "dark"}
        loading={busy}
        onConfirm={handleConfirm}
        onClose={() => {
          if (!busy) {
            setModalError(null);
            setModal(null);
          }
        }}
      >
        {modal?.type === "approve" ? (
          <div className="mt-2">
            <label htmlFor="admin-commission-rule" className="form-label small fw-bold">
              Chính sách hoa hồng của tổ chức
            </label>
            {modal.item.commissionRules.length === 0 ? (
              <div className="small text-danger">
                Tổ chức này chưa có chính sách hoa hồng nào. Vui lòng tạo trong mục Hoa hồng trước.
              </div>
            ) : (
              <select
                id="admin-commission-rule"
                className="form-select tc-tabular"
                value={selectedRuleId}
                onChange={(e) => setSelectedRuleId(e.target.value)}
              >
                {modal.item.commissionRules.map((rule) => {
                  const valid = isRuleValidForEvent(rule, modal.item.startTime);
                  const rateLabel = `${Number(rule.ratePercent)}%`;
                  return (
                    <option key={rule.id} value={rule.id}>
                      {rateLabel} + {formatCurrencyVnd(rule.fixedFee)}/đơn ({formatVnDate(rule.effectiveFrom)}{" "}
                      – {formatVnDate(rule.effectiveTo)}){valid ? " [Hợp lệ]" : " [Ngoài hiệu lực]"}
                    </option>
                  );
                })}
              </select>
            )}
          </div>
        ) : null}

        {modal?.type === "reject" ? (
          <div className="mt-2">
            <label htmlFor="admin-reject-reason" className="form-label small fw-bold">
              Lý do từ chối (10–500 ký tự)
            </label>
            <textarea
              id="admin-reject-reason"
              className="form-control"
              rows={3}
              minLength={10}
              maxLength={500}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Nêu rõ nội dung cần bổ sung hoặc chỉnh sửa..."
            />
          </div>
        ) : null}

        {modal?.type === "archive" && modal.nextArchived ? (
          <div className="mt-2">
            <label htmlFor="admin-archive-reason" className="form-label small fw-bold">
              Lý do lưu trữ (không bắt buộc)
            </label>
            <input
              id="admin-archive-reason"
              type="text"
              className="form-control"
              maxLength={500}
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
            />
          </div>
        ) : null}
        {modalError ? (
          <div role="alert" className="alert alert-danger rounded-0 py-2 px-3 small mt-3 mb-0">
            {modalError}
          </div>
        ) : null}
      </ConfirmModal>
    </div>
  );
}
