import type { Metadata } from "next";
import Link from "next/link";
import { StatusPill } from "@/components/StatusPill";
import { listCheckInEligibleEvents } from "@/features/checkin/queries";
import { requireUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chọn sự kiện soát vé",
};

const WINDOW_STATUS_META = {
  OPEN: { label: "Đang mở soát vé", variant: "success" as const },
  NOT_YET_OPEN: { label: "Chưa tới giờ", variant: "amber" as const },
  ENDED: { label: "Đã kết thúc", variant: "neutral" as const },
  CANCELLED: { label: "Đã hủy", variant: "red" as const },
  UNAVAILABLE: { label: "Chưa mở", variant: "neutral" as const },
};

export default async function CheckInEventSelectorPage() {
  const user = await requireUser({ redirectOnFail: true });
  const events = await listCheckInEligibleEvents(user.id);

  return (
    <div className="container py-5">
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4 pb-3 border-bottom">
        <div>
          <h1 className="tc-section-title mb-2">Chọn sự kiện soát vé</h1>
          <p className="small text-secondary mb-0">
            Cổng soát vé mở trước giờ bắt đầu 60 phút và đóng khi sự kiện kết thúc (giờ Việt Nam).
            Sự kiện đã lưu trữ vẫn hiển thị để soát các vé hợp lệ đã bán.
          </p>
        </div>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/check-in"
          className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
        >
          <i className="fa-solid fa-rotate-right me-2" aria-hidden="true" />
          Làm mới
        </a>
      </div>

      {events.length === 0 ? (
        <div className="tc-panel text-center py-5">
          <i className="fa-solid fa-qrcode fa-2x text-secondary mb-3" aria-hidden="true" />
          <h2 className="h6 fw-bold mb-2">Chưa có sự kiện nào sẵn sàng soát vé</h2>
          <p className="small text-secondary mx-auto mb-4" style={{ maxWidth: 520 }}>
            Chỉ Quản lý (MANAGER) hoặc Nhân viên soát vé (CHECK_IN_STAFF) đang hoạt động của tổ
            chức đã duyệt mới có quyền soát vé cho sự kiện PUBLISHED. Tài khoản Quản trị hệ thống
            cần được gán vào tổ chức tương ứng để mở cổng soát vé.
          </p>
          <Link href="/" className="btn btn-tc-dark px-4 d-inline-flex align-items-center">
            Quay về trang chủ
          </Link>
        </div>
      ) : (
        <div className="row g-4">
          {events.map((ev) => {
            const winMeta = WINDOW_STATUS_META[ev.windowState];
            return (
              <div key={ev.id} className="col-md-6 col-xl-4">
                <article className="tc-panel h-100 d-flex flex-column">
                  <div className="d-flex flex-wrap gap-1 mb-3">
                    <StatusPill
                      status={ev.windowState}
                      label={winMeta.label}
                      variant={winMeta.variant}
                    />
                    {ev.archivedAt ? <StatusPill status="ARCHIVED" /> : null}
                    <span className="tc-pill ms-auto">
                      {ev.memberRole === "MANAGER" ? "Quản lý" : "Soát vé"}
                    </span>
                  </div>

                  <h2 className="h5 fw-bold mb-1">{ev.title}</h2>
                  <p className="small text-secondary mb-3">
                    {ev.organizationName} · {ev.categoryName}
                    <br />
                    <i className="fa-solid fa-location-dot me-1" aria-hidden="true" />
                    {ev.venueName}
                  </p>

                  <dl className="row g-1 small tc-tabular mb-3">
                    <dt className="col-4 text-secondary fw-normal">Mở cổng</dt>
                    <dd className="col-8 mb-0 fw-semibold">{formatVnDateTime(ev.checkInOpenAt)}</dd>
                    <dt className="col-4 text-secondary fw-normal">Bắt đầu</dt>
                    <dd className="col-8 mb-0">{formatVnDateTime(ev.startTime)}</dd>
                    <dt className="col-4 text-secondary fw-normal">Kết thúc</dt>
                    <dd className="col-8 mb-0">{formatVnDateTime(ev.endTime)}</dd>
                  </dl>

                  <div className="row g-2 mb-3 mt-auto">
                    <div className="col-6">
                      <div className="border bg-light p-2 text-center">
                        <div className="h5 fw-bold mb-0 tc-tabular">
                          {ev.issuedCount.toLocaleString("vi-VN")}
                        </div>
                        <div className="text-secondary" style={{ fontSize: "0.72rem" }}>
                          Vé hợp lệ
                        </div>
                      </div>
                    </div>
                    <div className="col-6">
                      <div className="border bg-light p-2 text-center">
                        <div className="h5 fw-bold mb-0 text-danger tc-tabular">
                          {ev.checkedInCount.toLocaleString("vi-VN")}
                        </div>
                        <div className="text-secondary" style={{ fontSize: "0.72rem" }}>
                          Đã vào cửa
                        </div>
                      </div>
                    </div>
                  </div>

                  <Link
                    href={`/check-in/${ev.id}`}
                    className={`btn w-100 d-inline-flex align-items-center justify-content-center ${
                      ev.windowOpen ? "btn-tc-primary" : "btn-tc-outline"
                    }`}
                  >
                    <i className="fa-solid fa-qrcode me-2" aria-hidden="true" />
                    {ev.windowOpen ? "Vào cổng soát vé" : "Mở màn hình soát vé"}
                  </Link>
                </article>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
