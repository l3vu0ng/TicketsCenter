import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EventEditor } from "@/features/event/components/EventEditor";
import { ZoneSeatEditor } from "@/features/event/components/ZoneSeatEditor";
import { getOrganizerEventDetail, listEventCategories } from "@/features/event/queries";
import { getOrganizerContext } from "@/features/organization/queries";

export const metadata: Metadata = {
  title: "Biên tập sự kiện & hạng vé | TicketsCenter",
};

export default async function EditOrganizerEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ activeOrg }, { id }, categories] = await Promise.all([
    getOrganizerContext(),
    params,
    listEventCategories(),
  ]);

  const detail = await getOrganizerEventDetail(activeOrg.organizationId, id);
  if (!detail) {
    notFound();
  }

  return (
    <div>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4 pb-3 border-bottom">
        <div>
          <h1 className="tc-section-title mb-2">{detail.title}</h1>
          <p className="small text-secondary mb-0">
            Biên tập nội dung, ảnh bìa và cơ cấu hạng vé / sơ đồ ghế cho{" "}
            <strong>{activeOrg.organizationName}</strong>.
          </p>
        </div>
        <Link
          href="/organizer/events"
          className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
        >
          <i className="fa-solid fa-arrow-left me-2" aria-hidden="true" />
          Danh sách sự kiện
        </Link>
      </div>

      <div className="row g-4">
        <div className="col-lg-7">
          <EventEditor
            orgId={activeOrg.organizationId}
            categories={categories}
            initialEvent={{
              id: detail.id,
              organizationId: detail.organizationId,
              categoryId: detail.categoryId,
              title: detail.title,
              description: detail.description,
              venueName: detail.venueName,
              venueAddress: detail.venueAddress,
              coverImageUrl: detail.coverImageUrl,
              saleStartIso: detail.saleStart.toISOString(),
              saleEndIso: detail.saleEnd.toISOString(),
              startTimeIso: detail.startTime.toISOString(),
              endTimeIso: detail.endTime.toISOString(),
              status: detail.status,
              rejectionReason: detail.rejectionReason,
              archivedAtIso: detail.archivedAt ? detail.archivedAt.toISOString() : null,
              archiveReason: detail.archiveReason,
            }}
          />
        </div>
        <div className="col-lg-5">
          <ZoneSeatEditor
            orgId={activeOrg.organizationId}
            eventId={detail.id}
            eventStatus={detail.status}
            zones={detail.zones}
          />
        </div>
      </div>
    </div>
  );
}
