"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { FeedbackBanner } from "@/components/FeedbackBanner";
import { Pagination } from "@/components/Pagination";
import { StatusPill } from "@/components/StatusPill";
import {
  deleteDraftEventAction,
  setEventArchiveStateAction,
  submitEventForApprovalAction,
} from "../actions";
import type { EventStatus } from "../validators";
import { formatVnDateTime } from "@/lib/time";

export interface SerializedOrganizerEventItem {
  id: string;
  organizationId: string;
  title: string;
  categoryName: string;
  venueName: string;
  coverImageUrl: string | null;
  status: EventStatus;
  rejectionReason: string | null;
  archivedAt: string | null;
  archiveReason: string | null;
  saleStart: string;
  saleEnd: string;
  startTime: string;
  endTime: string;
  zoneCount: number;
  totalCapacity: number;
  soldCount: number;
  updatedAt: string;
}

interface Props {
  orgId: string;
  items: SerializedOrganizerEventItem[];
  counts: {
    all: number;
    draft: number;
    pending: number;
    rejected: number;
    published: number;
    cancelled: number;
  };
  initialStatus: "ALL" | EventStatus;
}

const PAGE_SIZE = 10;

type ModalState =
  | { type: "submit"; item: SerializedOrganizerEventItem }
  | { type: "delete"; item: SerializedOrganizerEventItem }
  | { type: "archive"; item: SerializedOrganizerEventItem; nextArchived: boolean }
  | null;

export function OrganizerEventList({ orgId, items, counts, initialStatus }: Props) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"ALL" | EventStatus>(initialStatus);
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<ModalState>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activeTab !== "ALL" && item.status !== activeTab) return false;
      if (q) {
        const hay = `${item.title} ${item.venueName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, activeTab, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const tabs: Array<{ key: "ALL" | EventStatus; label: string; count: number }> = [
    { key: "ALL", label: "Tất cả", count: counts.all },
    { key: "DRAFT", label: "Nháp", count: counts.draft },
    { key: "PENDING_APPROVAL", label: "Chờ duyệt", count: counts.pending },
    { key: "REJECTED", label: "Từ chối", count: counts.rejected },
    { key: "PUBLISHED", label: "Đang công khai", count: counts.published },
    { key: "CANCELLED", label: "Đã hủy", count: counts.cancelled },
  ];

  async function handleConfirmModal() {
    if (!modal) return;
    setBusy(true);
    setModalError(null);
    setFeedback(null);

    try {
      if (modal.type === "submit") {
        const res = await submitEventForApprovalAction({ orgId, eventId: modal.item.id });
        if (!res.ok) {
          setModalError(res.error);
        } else {
          setFeedback({
            type: "success",
            text: `Đã gửi duyệt sự kiện "${modal.item.title}".`,
          });
          setModal(null);
          router.refresh();
        }
      } else if (modal.type === "delete") {
        const res = await deleteDraftEventAction({ orgId, eventId: modal.item.id });
        if (!res.ok) {
          setModalError(res.error);
        } else {
          setFeedback({
            type: "success",
            text: `Đã xóa bản nháp "${modal.item.title}".`,
          });
          setModal(null);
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
              ? `Đã lưu trữ sự kiện "${modal.item.title}" (vé đã bán vẫn giữ nguyên hiệu lực).`
              : `Đã khôi phục hiển thị sự kiện "${modal.item.title}".`,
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
        <FeedbackBanner
          variant={feedback.type === "error" ? "danger" : "success"}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
          className="mb-4"
        />
      ) : null}

      <div className="d-flex flex-wrap align-items-end justify-content-between gap-3 mb-4">
        <div className="d-flex flex-wrap gap-2" role="tablist" aria-label="Lọc trạng thái sự kiện">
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

        <div style={{ minWidth: 240, maxWidth: 320 }} className="flex-grow-1 flex-lg-grow-0">
          <label htmlFor="organizer-event-search" className="form-label small fw-semibold mb-1">
            Tìm kiếm
          </label>
          <input
            id="organizer-event-search"
            type="search"
            className="form-control"
            placeholder="Tên sự kiện hoặc địa điểm..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      <div className="tc-panel p-0">
        {pageItems.length === 0 ? (
          <div className="p-5 text-center text-secondary">
            <p className="mb-3">Chưa có sự kiện nào trong mục này.</p>
            <Link href="/organizer/events/new" className="btn btn-tc-primary px-4">
              <i className="fa-solid fa-plus me-2" aria-hidden="true" />
              Tạo sự kiện mới
            </Link>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th style={{ width: 112 }}>Ảnh bìa</th>
                  <th>Sự kiện</th>
                  <th>Trạng thái</th>
                  <th>Lịch diễn ra</th>
                  <th className="text-end">Khu / Sức chứa</th>
                  <th className="text-end">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((item) => {
                  const isArchived = item.archivedAt !== null;
                  const canSubmit = item.status === "DRAFT" || item.status === "REJECTED";
                  const canDelete = item.status === "DRAFT";

                  return (
                    <tr key={item.id}>
                      <td>
                        <div
                          className="border bg-dark d-flex align-items-center justify-content-center overflow-hidden"
                          style={{ width: 96, height: 54 }}
                        >
                          {item.coverImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.coverImageUrl}
                              alt={`Ảnh bìa ${item.title}`}
                              style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            />
                          ) : (
                            <span className="text-secondary small">Chưa có</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="fw-bold">{item.title}</div>
                        <div className="small text-secondary">
                          {item.categoryName} · {item.venueName}
                        </div>
                        {item.status === "REJECTED" && item.rejectionReason ? (
                          <div className="small text-danger mt-1">
                            <strong>Lý do từ chối:</strong> {item.rejectionReason}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div className="d-flex flex-wrap gap-1 align-items-center">
                          <StatusPill status={item.status} />
                          {isArchived ? <StatusPill status="ARCHIVED" /> : null}
                        </div>
                      </td>
                      <td className="small tc-tabular">
                        <div>Bắt đầu: {formatVnDateTime(item.startTime)}</div>
                        <div className="text-secondary">
                          Mở bán: {formatVnDateTime(item.saleStart)}
                        </div>
                      </td>
                      <td className="text-end small tc-tabular">
                        <div>{item.zoneCount} khu</div>
                        <div className="text-secondary">
                          {item.soldCount.toLocaleString("vi-VN")} /{" "}
                          {item.totalCapacity.toLocaleString("vi-VN")} vé
                        </div>
                      </td>
                      <td className="text-end">
                        <div className="d-inline-flex flex-wrap justify-content-end gap-2">
                          <Link
                            href={`/organizer/events/${item.id}`}
                            className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center"
                          >
                            Biên tập
                          </Link>
                          {canSubmit ? (
                            <button
                              type="button"
                              className="btn btn-tc-primary btn-sm px-3"
                              onClick={() => {
                                setModalError(null);
                                setModal({ type: "submit", item });
                              }}
                            >
                              Gửi duyệt
                            </button>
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
                          {canDelete ? (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-sm px-3"
                              style={{ borderRadius: 0, minHeight: 44 }}
                              onClick={() => {
                                setModalError(null);
                                setModal({ type: "delete", item });
                              }}
                            >
                              Xóa nháp
                            </button>
                          ) : null}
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
          modal?.type === "submit"
            ? "Gửi duyệt sự kiện"
            : modal?.type === "delete"
              ? "Xóa bản nháp sự kiện"
              : modal?.type === "archive"
                ? modal.nextArchived
                  ? "Lưu trữ sự kiện"
                  : "Khôi phục hiển thị sự kiện"
                : ""
        }
        description={
          modal?.type === "submit" ? (
            <span>
              Sự kiện <strong>{modal.item.title}</strong> sẽ chuyển sang trạng thái{" "}
              <strong>Chờ duyệt</strong> và tạm khóa chỉnh sửa cho tới khi Quản trị viên thẩm định.
            </span>
          ) : modal?.type === "delete" ? (
            <span>
              Bạn có chắc chắn muốn xóa vĩnh viễn bản nháp <strong>{modal.item.title}</strong> cùng
              toàn bộ khu vực và sơ đồ ghế?
            </span>
          ) : modal?.type === "archive" ? (
            modal.nextArchived ? (
              <span>
                Lưu trữ sẽ ẩn <strong>{modal.item.title}</strong> khỏi danh mục công khai và ngừng
                bán vé mới. Trạng thái sự kiện và các vé đã bán vẫn được giữ nguyên để check-in.
              </span>
            ) : (
              <span>
                Khôi phục <strong>{modal.item.title}</strong> khỏi trạng thái lưu trữ?
              </span>
            )
          ) : null
        }
        confirmLabel={
          modal?.type === "submit"
            ? "Gửi duyệt"
            : modal?.type === "delete"
              ? "Xóa vĩnh viễn"
              : modal?.type === "archive"
                ? modal.nextArchived
                  ? "Xác nhận lưu trữ"
                  : "Bỏ lưu trữ"
                : "Xác nhận"
        }
        variant={modal?.type === "delete" ? "danger" : "dark"}
        loading={busy}
        onConfirm={handleConfirmModal}
        onClose={() => {
          if (!busy) {
            setModalError(null);
            setModal(null);
          }
        }}
      >
        {modal?.type === "archive" && modal.nextArchived ? (
          <div className="mt-2">
            <label htmlFor="archive-reason-input" className="form-label small fw-bold">
              Lý do lưu trữ (không bắt buộc)
            </label>
            <input
              id="archive-reason-input"
              type="text"
              className="form-control"
              maxLength={500}
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
              placeholder="Ví dụ: Đã hết vé, tạm ẩn khỏi trang chủ..."
            />
          </div>
        ) : null}
        {modalError ? (
          <FeedbackBanner variant="danger" message={modalError} className="mt-3" />
        ) : null}
      </ConfirmModal>
    </div>
  );
}
