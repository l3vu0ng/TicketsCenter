import type { Metadata } from "next";
import Link from "next/link";
import { EventEditor } from "@/features/event/components/EventEditor";
import { listEventCategories } from "@/features/event/queries";
import { getOrganizerContext } from "@/features/organization/queries";

export const metadata: Metadata = {
  title: "Tạo sự kiện mới | TicketsCenter",
};

export default async function NewOrganizerEventPage() {
  const [{ activeOrg }, categories] = await Promise.all([
    getOrganizerContext(),
    listEventCategories(),
  ]);

  return (
    <div>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4 pb-3 border-bottom">
        <div>
          <h1 className="tc-section-title mb-2">Tạo sự kiện mới</h1>
          <p className="small text-secondary mb-0">
            Tạo bản nháp chương trình cho <strong>{activeOrg.organizationName}</strong>. Sau khi lưu,
            bạn có thể tải ảnh bìa và thiết lập khu vực vé/sơ đồ ghế.
          </p>
        </div>
        <Link
          href="/organizer/events"
          className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
        >
          <i className="fa-solid fa-arrow-left me-2" aria-hidden="true" />
          Quay lại danh sách
        </Link>
      </div>

      <div className="row g-4">
        <div className="col-lg-8">
          <EventEditor orgId={activeOrg.organizationId} categories={categories} />
        </div>
        <div className="col-lg-4">
          <section className="tc-panel">
            <h2 className="h5 fw-bold mb-2">2. Khu vực vé &amp; sơ đồ ghế</h2>
            <p className="small text-secondary mb-0">
              Lưu bản nháp sự kiện trước để mở phần tải ảnh bìa và thiết lập khu vực vé (ghế ngồi /
              đứng tự do).
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
