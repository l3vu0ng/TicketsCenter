"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { StatusPill } from "@/components/StatusPill";
import type { PlannedEventSummary } from "@/db/schema";
import { submitOrgRequestAction } from "@/features/organization/actions";
import type { OrgStatus } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export interface SerializedOrgRequest {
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
}

export interface OrgRequestFormProps {
  defaultEmail: string;
  existingRequests: SerializedOrgRequest[];
}

export function OrgRequestForm({ defaultEmail, existingRequests }: OrgRequestFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [name, setName] = useState("");
  const [contactEmail, setContactEmail] = useState(defaultEmail);
  const [contactPhone, setContactPhone] = useState("");
  const [description, setDescription] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventStartTime, setEventStartTime] = useState("");
  const [eventEndTime, setEventEndTime] = useState("");
  const [eventVenue, setEventVenue] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const hasPendingRequest = existingRequests.some((r) => r.status === "PENDING_APPROVAL");
  const hasApprovedRequest = existingRequests.some((r) => r.status === "APPROVED");

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const result = await submitOrgRequestAction({
        name,
        contactEmail,
        contactPhone: contactPhone || undefined,
        description: description || undefined,
        plannedEventSummary: {
          title: eventTitle || undefined,
          date: eventDate || undefined,
          startTime: eventStartTime || undefined,
          endTime: eventEndTime || undefined,
          venue: eventVenue || undefined,
        },
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setSuccessMsg(
        "Hồ sơ đăng ký ban tổ chức đã được gửi thành công. Ban quản trị sẽ xem xét và phản hồi trong thời gian sớm nhất.",
      );
      setName("");
      setContactPhone("");
      setDescription("");
      setEventTitle("");
      setEventDate("");
      setEventStartTime("");
      setEventEndTime("");
      setEventVenue("");
      router.refresh();
    });
  }

  return (
    <div>
      {hasPendingRequest ? (
        <div className="tc-callout mb-4" role="status">
          <i className="fa-solid fa-clock me-2" aria-hidden="true" />
          Bạn đang có một hồ sơ tổ chức ở trạng thái <strong>Chờ duyệt</strong>. Vui lòng chờ kết
          quả thẩm định từ ban quản trị trước khi gửi hồ sơ mới.
        </div>
      ) : null}

      {hasApprovedRequest ? (
        <div className="alert alert-success border mb-4 small d-flex align-items-center justify-content-between gap-2">
          <span>
            <i className="fa-solid fa-circle-check me-2" aria-hidden="true" />
            Bạn đã có tổ chức được phê duyệt.
          </span>
          <Link
            href="/organizer"
            className="btn btn-sm btn-tc-dark px-3 text-nowrap d-inline-flex align-items-center"
          >
            Vào cổng BTC
          </Link>
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-danger border mb-4 small" role="alert">
          <i className="fa-solid fa-triangle-exclamation me-2" aria-hidden="true" />
          {error}
        </div>
      ) : null}

      {successMsg ? (
        <div className="alert alert-success border mb-4 small" role="status">
          <i className="fa-solid fa-circle-check me-2" aria-hidden="true" />
          {successMsg}
        </div>
      ) : null}

      {!hasPendingRequest ? (
        <form onSubmit={handleSubmit} className="mb-4">
          <h2 className="h6 fw-bold text-uppercase border-bottom pb-2 mb-3">
            1. Thông tin tổ chức
          </h2>

          <div className="mb-3">
            <label htmlFor="org-name" className="form-label fw-semibold small">
              Tên tổ chức / doanh nghiệp <span className="text-danger">*</span>
            </label>
            <input
              id="org-name"
              type="text"
              className="form-control"
              required
              minLength={3}
              maxLength={150}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: Công ty TNHH Sự Kiện & Giải Trí Việt Nam"
              disabled={isPending}
            />
            <div className="form-text small">Từ 3 đến 150 ký tự.</div>
          </div>

          <div className="mb-3">
            <label htmlFor="org-description" className="form-label fw-semibold small">
              Mô tả giới thiệu
            </label>
            <textarea
              id="org-description"
              className="form-control"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Giới thiệu năng lực tổ chức và các sự kiện dự kiến thực hiện..."
              disabled={isPending}
            />
            <div className="form-text small">Tối đa 2.000 ký tự.</div>
          </div>

          <h2 className="h6 fw-bold text-uppercase border-bottom pb-2 mb-3 mt-4">
            2. Thông tin liên hệ
          </h2>

          <div className="row g-3 mb-3">
            <div className="col-sm-6">
              <label htmlFor="org-email" className="form-label fw-semibold small">
                Email liên hệ <span className="text-danger">*</span>
              </label>
              <input
                id="org-email"
                type="email"
                className="form-control"
                required
                maxLength={320}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="contact@company.vn"
                disabled={isPending}
              />
            </div>
            <div className="col-sm-6">
              <label htmlFor="org-phone" className="form-label fw-semibold small">
                Số điện thoại
              </label>
              <input
                id="org-phone"
                type="tel"
                className="form-control"
                pattern="^0\d{9}$"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="0901234567"
                disabled={isPending}
              />
              <div className="form-text small">10 chữ số, bắt đầu bằng 0 (tuỳ chọn).</div>
            </div>
          </div>

          <h2 className="h6 fw-bold text-uppercase border-bottom pb-2 mb-3 mt-4">
            3. Kế hoạch sự kiện dự kiến (tuỳ chọn)
          </h2>

          <div className="mb-3">
            <label htmlFor="org-event-title" className="form-label fw-semibold small">
              Tên sự kiện dự kiến
            </label>
            <input
              id="org-event-title"
              type="text"
              className="form-control"
              maxLength={300}
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="VD: Đêm nhạc Mùa Thu 2026"
              disabled={isPending}
            />
          </div>

          <div className="row g-2 mb-3">
            <div className="col-sm-4">
              <label htmlFor="org-event-date" className="form-label fw-semibold small">
                Ngày tổ chức
              </label>
              <input
                id="org-event-date"
                type="date"
                className="form-control"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                disabled={isPending}
              />
            </div>
            <div className="col-6 col-sm-4">
              <label htmlFor="org-event-start" className="form-label fw-semibold small">
                Giờ bắt đầu
              </label>
              <input
                id="org-event-start"
                type="time"
                className="form-control"
                value={eventStartTime}
                onChange={(e) => setEventStartTime(e.target.value)}
                disabled={isPending}
              />
            </div>
            <div className="col-6 col-sm-4">
              <label htmlFor="org-event-end" className="form-label fw-semibold small">
                Giờ kết thúc
              </label>
              <input
                id="org-event-end"
                type="time"
                className="form-control"
                value={eventEndTime}
                onChange={(e) => setEventEndTime(e.target.value)}
                disabled={isPending}
              />
            </div>
          </div>

          <div className="mb-4">
            <label htmlFor="org-event-venue" className="form-label fw-semibold small">
              Địa điểm dự kiến
            </label>
            <input
              id="org-event-venue"
              type="text"
              className="form-control"
              maxLength={300}
              value={eventVenue}
              onChange={(e) => setEventVenue(e.target.value)}
              placeholder="VD: Trung tâm Hội nghị Quốc gia, Hà Nội"
              disabled={isPending}
            />
          </div>

          <div className="d-flex gap-2">
            <button
              type="submit"
              className="btn btn-tc-primary px-4 flex-grow-1"
              disabled={isPending}
            >
              {isPending ? "Đang gửi hồ sơ..." : "Gửi hồ sơ đăng ký"}
            </button>
            <Link
              href="/"
              className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
            >
              Hủy
            </Link>
          </div>
        </form>
      ) : null}

      <div className="pt-3 border-top">
        <h2 className="h6 fw-bold text-uppercase mb-3">
          <i className="fa-solid fa-clock-rotate-left me-2 text-secondary" aria-hidden="true" />
          Lịch sử hồ sơ đã gửi ({existingRequests.length})
        </h2>

        {existingRequests.length === 0 ? (
          <p className="small text-secondary mb-0">Bạn chưa gửi hồ sơ đăng ký tổ chức nào.</p>
        ) : (
          <div className="d-flex flex-column gap-3">
            {existingRequests.map((req) => (
              <div key={req.id} className="border p-3 bg-light">
                <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                  <div className="fw-bold">{req.name}</div>
                  <StatusPill status={req.status} />
                </div>
                <div className="small text-secondary mb-1">
                  <span>{req.contactEmail}</span>
                  {req.contactPhone ? <span> · {req.contactPhone}</span> : null}
                </div>
                <div className="small text-secondary tc-tabular">
                  Gửi lúc: {formatVnDateTime(req.submittedAt)}
                </div>
                {req.status === "REJECTED" && req.rejectionReason ? (
                  <div className="mt-2 pt-2 border-top small text-danger">
                    <strong>Lý do từ chối:</strong> {req.rejectionReason}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
