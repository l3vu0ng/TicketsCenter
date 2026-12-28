"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusPill } from "@/components/StatusPill";
import { toVnDatetimeLocal } from "@/lib/time";
import {
  createEventAction,
  deleteDraftEventAction,
  setEventArchiveStateAction,
  submitEventForApprovalAction,
  updateEventAction,
  uploadEventCoverAction,
} from "../actions";
import type { EventCategoryOption } from "../queries";
import type { EventStatus } from "../validators";

export interface SerializedEventFormInitial {
  id: string;
  organizationId: string;
  categoryId: string;
  title: string;
  description: string;
  venueName: string;
  venueAddress: string;
  coverImageUrl: string | null;
  saleStartIso: string;
  saleEndIso: string;
  startTimeIso: string;
  endTimeIso: string;
  status: EventStatus;
  rejectionReason: string | null;
  archivedAtIso: string | null;
  archiveReason: string | null;
}

interface Props {
  orgId: string;
  categories: EventCategoryOption[];
  initialEvent?: SerializedEventFormInitial | null;
}

function defaultFutureLocal(hoursFromNow: number): string {
  const date = new Date(Date.now() + hoursFromNow * 3_600_000);
  date.setMinutes(0, 0, 0);
  return toVnDatetimeLocal(date);
}

export function EventEditor({ orgId, categories, initialEvent }: Props) {
  const router = useRouter();
  const isNew = !initialEvent;
  const status: EventStatus = initialEvent?.status ?? "DRAFT";
  const isLockedAll = status === "PENDING_APPROVAL" || status === "CANCELLED";
  const isPublished = status === "PUBLISHED";
  const isArchived = Boolean(initialEvent?.archivedAtIso);

  const [categoryId, setCategoryId] = useState(
    initialEvent?.categoryId ?? categories[0]?.id ?? "",
  );
  const [title, setTitle] = useState(initialEvent?.title ?? "");
  const [description, setDescription] = useState(initialEvent?.description ?? "");
  const [venueName, setVenueName] = useState(initialEvent?.venueName ?? "");
  const [venueAddress, setVenueAddress] = useState(initialEvent?.venueAddress ?? "");
  const [saleStartLocal, setSaleStartLocal] = useState(
    initialEvent ? toVnDatetimeLocal(new Date(initialEvent.saleStartIso)) : defaultFutureLocal(2),
  );
  const [saleEndLocal, setSaleEndLocal] = useState(
    initialEvent ? toVnDatetimeLocal(new Date(initialEvent.saleEndIso)) : defaultFutureLocal(24),
  );
  const [startTimeLocal, setStartTimeLocal] = useState(
    initialEvent ? toVnDatetimeLocal(new Date(initialEvent.startTimeIso)) : defaultFutureLocal(26),
  );
  const [endTimeLocal, setEndTimeLocal] = useState(
    initialEvent ? toVnDatetimeLocal(new Date(initialEvent.endTimeIso)) : defaultFutureLocal(30),
  );

  const [coverUrl, setCoverUrl] = useState<string | null>(initialEvent?.coverImageUrl ?? null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<"submit" | "delete" | "archive" | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [archiveReason, setArchiveReason] = useState(initialEvent?.archiveReason ?? "");
  const [modalBusy, setModalBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  async function handleSubmitForm(e: FormEvent) {
    e.preventDefault();
    if (isLockedAll) return;

    setSaving(true);
    setFeedback(null);
    try {
      if (isNew) {
        const res = await createEventAction({
          orgId,
          categoryId,
          title,
          description,
          venueName,
          venueAddress,
          saleStartLocal,
          saleEndLocal,
          startTimeLocal,
          endTimeLocal,
        });
        if (!res.ok) {
          setFeedback({ type: "error", text: res.error });
        } else {
          router.push(`/organizer/events/${res.data.id}`);
          router.refresh();
        }
      } else {
        const res = await updateEventAction(
          isPublished
            ? {
                orgId,
                eventId: initialEvent.id,
                publishedOnly: true,
                description,
              }
            : {
                orgId,
                eventId: initialEvent.id,
                categoryId,
                title,
                description,
                venueName,
                venueAddress,
                saleStartLocal,
                saleEndLocal,
                startTimeLocal,
                endTimeLocal,
              },
        );
        if (!res.ok) {
          setFeedback({ type: "error", text: res.error });
        } else {
          setFeedback({
            type: "success",
            text: isPublished
              ? "Đã cập nhật mô tả sự kiện."
              : "Đã lưu thay đổi thông tin sự kiện.",
          });
          router.refresh();
        }
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadCover() {
    if (!initialEvent || !coverFile || isLockedAll) return;
    setUploadingCover(true);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append("orgId", orgId);
      formData.append("eventId", initialEvent.id);
      formData.append("cover", coverFile);

      const res = await uploadEventCoverAction(formData);
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
      } else {
        setCoverUrl(res.data.coverImageUrl);
        setCoverFile(null);
        setFeedback({ type: "success", text: "Đã tải lên ảnh bìa sự kiện." });
        router.refresh();
      }
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleConfirmModal() {
    if (!initialEvent || !modal) return;
    setModalBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      if (modal === "submit") {
        const res = await submitEventForApprovalAction({ orgId, eventId: initialEvent.id });
        if (!res.ok) {
          setModalError(res.error);
        } else {
          setFeedback({ type: "success", text: "Đã gửi duyệt sự kiện thành công." });
          setModal(null);
          router.refresh();
        }
      } else if (modal === "delete") {
        const res = await deleteDraftEventAction({ orgId, eventId: initialEvent.id });
        if (!res.ok) {
          setModalError(res.error);
        } else {
          setModal(null);
          router.push("/organizer/events");
          router.refresh();
        }
      } else if (modal === "archive") {
        const res = await setEventArchiveStateAction({
          eventId: initialEvent.id,
          archived: !isArchived,
          reason: !isArchived ? archiveReason : undefined,
        });
        if (!res.ok) {
          setModalError(res.error);
        } else {
          setFeedback({
            type: "success",
            text: !isArchived
              ? "Đã lưu trữ sự kiện (trạng thái sự kiện và vé đã bán giữ nguyên)."
              : "Đã bỏ lưu trữ sự kiện.",
          });
          setModal(null);
          router.refresh();
        }
      }
    } finally {
      setModalBusy(false);
    }
  }

  return (
    <div className="d-flex flex-column gap-4">
      {feedback ? (
        <div
          role="alert"
          className={`p-3 border ${
            feedback.type === "error"
              ? "border-danger bg-danger-subtle text-danger-emphasis"
              : "border-success bg-success-subtle text-success-emphasis"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {status === "REJECTED" && initialEvent?.rejectionReason ? (
        <div className="tc-callout" role="alert">
          <strong>Hồ sơ bị từ chối:</strong> {initialEvent.rejectionReason}
        </div>
      ) : null}

      {isLockedAll ? (
        <div className="p-3 border bg-light small">
          <strong>Đang khóa chỉnh sửa:</strong> Sự kiện ở trạng thái{" "}
          <StatusPill status={status} /> nên không thể thay đổi thông tin, ảnh bìa hay khu vực vé.
        </div>
      ) : null}

      {isPublished ? (
        <div className="p-3 border bg-light small">
          <strong>Chế độ sau công khai:</strong> Tên sự kiện, danh mục, địa điểm và lịch trình đã
          khóa. Bạn vẫn có thể cập nhật <strong>mô tả</strong>, <strong>ảnh bìa</strong> và{" "}
          <strong>giá vé</strong> từng khu vực.
        </div>
      ) : null}

      <form onSubmit={handleSubmitForm} className="tc-panel tc-panel-accent">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom">
          <h2 className="h5 fw-bold mb-0">1. Thông tin chương trình</h2>
          <div className="d-flex align-items-center gap-2">
            <StatusPill status={status} />
            {isArchived ? <StatusPill status="ARCHIVED" /> : null}
          </div>
        </div>

        <div className="row g-3">
          <div className="col-md-6">
            <label htmlFor="ev-category" className="form-label small fw-bold text-uppercase">
              Danh mục
            </label>
            <select
              id="ev-category"
              className="form-select"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={isLockedAll || isPublished}
              required
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="col-md-6">
            <label htmlFor="ev-venue-name" className="form-label small fw-bold text-uppercase">
              Tên địa điểm
            </label>
            <input
              id="ev-venue-name"
              type="text"
              className="form-control"
              value={venueName}
              onChange={(e) => setVenueName(e.target.value)}
              disabled={isLockedAll || isPublished}
              maxLength={250}
              required
            />
          </div>

          <div className="col-12">
            <label htmlFor="ev-title" className="form-label small fw-bold text-uppercase">
              Tên sự kiện (5–200 ký tự)
            </label>
            <input
              id="ev-title"
              type="text"
              className="form-control"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={isLockedAll || isPublished}
              minLength={5}
              maxLength={200}
              required
            />
          </div>

          <div className="col-12">
            <label htmlFor="ev-venue-address" className="form-label small fw-bold text-uppercase">
              Địa chỉ tổ chức
            </label>
            <input
              id="ev-venue-address"
              type="text"
              className="form-control"
              value={venueAddress}
              onChange={(e) => setVenueAddress(e.target.value)}
              disabled={isLockedAll || isPublished}
              maxLength={500}
              required
            />
          </div>

          <div className="col-12">
            <label htmlFor="ev-description" className="form-label small fw-bold text-uppercase">
              Mô tả chương trình (tối đa 5.000 ký tự)
            </label>
            <textarea
              id="ev-description"
              className="form-control"
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isLockedAll}
              maxLength={5000}
              required
            />
          </div>

          <div className="col-md-6">
            <label htmlFor="ev-sale-start" className="form-label small fw-bold text-uppercase">
              Mở bán vé (Giờ Việt Nam)
            </label>
            <input
              id="ev-sale-start"
              type="datetime-local"
              className="form-control tc-tabular"
              value={saleStartLocal}
              onChange={(e) => setSaleStartLocal(e.target.value)}
              disabled={isLockedAll || isPublished}
              required
            />
          </div>

          <div className="col-md-6">
            <label htmlFor="ev-sale-end" className="form-label small fw-bold text-uppercase">
              Kết thúc bán vé
            </label>
            <input
              id="ev-sale-end"
              type="datetime-local"
              className="form-control tc-tabular"
              value={saleEndLocal}
              onChange={(e) => setSaleEndLocal(e.target.value)}
              disabled={isLockedAll || isPublished}
              required
            />
          </div>

          <div className="col-md-6">
            <label htmlFor="ev-start-time" className="form-label small fw-bold text-uppercase">
              Bắt đầu sự kiện
            </label>
            <input
              id="ev-start-time"
              type="datetime-local"
              className="form-control tc-tabular"
              value={startTimeLocal}
              onChange={(e) => setStartTimeLocal(e.target.value)}
              disabled={isLockedAll || isPublished}
              required
            />
          </div>

          <div className="col-md-6">
            <label htmlFor="ev-end-time" className="form-label small fw-bold text-uppercase">
              Kết thúc sự kiện
            </label>
            <input
              id="ev-end-time"
              type="datetime-local"
              className="form-control tc-tabular"
              value={endTimeLocal}
              onChange={(e) => setEndTimeLocal(e.target.value)}
              disabled={isLockedAll || isPublished}
              required
            />
          </div>

          <div className="col-12 small text-secondary">
            Lịch trình tính theo múi giờ Việt Nam (UTC+7) và phải thỏa:{" "}
            <code>Mở bán &lt; Kết thúc bán ≤ Bắt đầu &lt; Kết thúc sự kiện</code>.
          </div>

          <div className="col-12 d-flex flex-wrap gap-2 pt-2">
            {!isLockedAll ? (
              <button type="submit" className="btn btn-tc-dark px-4" disabled={saving}>
                {saving
                  ? "Đang lưu..."
                  : isNew
                    ? "Tạo bản nháp sự kiện"
                    : isPublished
                      ? "Lưu mô tả"
                      : "Lưu thay đổi"}
              </button>
            ) : null}

            {!isNew && (status === "DRAFT" || status === "REJECTED") ? (
              <button
                type="button"
                className="btn btn-tc-primary px-4"
                onClick={() => {
                  setModalError(null);
                  setModal("submit");
                }}
              >
                Gửi duyệt sự kiện
              </button>
            ) : null}

            {!isNew ? (
              <button
                type="button"
                className="btn btn-tc-outline px-4"
                onClick={() => {
                  setModalError(null);
                  setModal("archive");
                }}
              >
                {isArchived ? "Bỏ lưu trữ" : "Lưu trữ"}
              </button>
            ) : null}

            {!isNew && status === "DRAFT" ? (
              <button
                type="button"
                className="btn btn-outline-danger px-4"
                style={{ borderRadius: 0, minHeight: 44 }}
                onClick={() => {
                  setModalError(null);
                  setModal("delete");
                }}
              >
                Xóa nháp
              </button>
            ) : null}
          </div>
        </div>
      </form>

      {!isNew ? (
        <section className="tc-panel">
          <div className="pb-3 mb-3 border-bottom">
            <h2 className="h5 fw-bold mb-1">Ảnh bìa chương trình</h2>
            <p className="small text-secondary mb-0">
              Định dạng PNG, JPEG hoặc WEBP, dung lượng tối đa 5 MiB. Bắt buộc có ảnh bìa trước khi
              gửi duyệt.
            </p>
          </div>

          <div
            className="border bg-dark mb-3 d-flex align-items-center justify-content-center overflow-hidden"
            style={{ aspectRatio: "16 / 9", maxHeight: 280 }}
          >
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={coverUrl}
                alt={`Ảnh bìa ${title}`}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <span className="text-secondary small">Chưa tải ảnh bìa</span>
            )}
          </div>

          <div className="d-flex flex-wrap gap-2 align-items-center">
            <input
              type="file"
              aria-label="Chọn tệp ảnh bìa"
              accept="image/png,image/jpeg,image/webp"
              className="form-control"
              style={{ maxWidth: 380 }}
              disabled={isLockedAll || uploadingCover}
              onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              className="btn btn-tc-dark px-4"
              disabled={isLockedAll || !coverFile || uploadingCover}
              onClick={handleUploadCover}
            >
              {uploadingCover ? "Đang tải lên..." : "Tải ảnh lên"}
            </button>
          </div>
        </section>
      ) : null}

      <ConfirmModal
        open={modal !== null}
        title={
          modal === "submit"
            ? "Gửi duyệt sự kiện"
            : modal === "delete"
              ? "Xóa bản nháp sự kiện"
              : isArchived
                ? "Bỏ lưu trữ sự kiện"
                : "Lưu trữ sự kiện"
        }
        description={
          modal === "submit"
            ? "Đảm bảo bạn đã tải ảnh bìa, tạo ít nhất 1 khu vực vé và tạo sơ đồ ghế cho mọi khu ngồi trước khi gửi duyệt."
            : modal === "delete"
              ? "Bản nháp sự kiện và toàn bộ khu vực/ghế sẽ bị xóa vĩnh viễn."
              : isArchived
                ? "Khôi phục sự kiện khỏi trạng thái lưu trữ?"
                : "Sự kiện sẽ ẩn khỏi sàn bán vé và tạm ngừng bán mới, nhưng vé đã phát hành vẫn check-in bình thường."
        }
        confirmLabel={
          modal === "submit"
            ? "Xác nhận gửi duyệt"
            : modal === "delete"
              ? "Xóa vĩnh viễn"
              : isArchived
                ? "Bỏ lưu trữ"
                : "Lưu trữ"
        }
        variant={modal === "delete" ? "danger" : "dark"}
        loading={modalBusy}
        onConfirm={handleConfirmModal}
        onClose={() => {
          if (!modalBusy) {
            setModalError(null);
            setModal(null);
          }
        }}
      >
        {modal === "archive" && !isArchived ? (
          <div className="mt-2">
            <label htmlFor="editor-archive-reason" className="form-label small fw-bold">
              Lý do lưu trữ (không bắt buộc)
            </label>
            <input
              id="editor-archive-reason"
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
