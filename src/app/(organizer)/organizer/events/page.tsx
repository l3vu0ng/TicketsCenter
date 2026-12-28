import type { Metadata } from "next";
import Link from "next/link";
import { OrganizerEventList } from "@/features/event/components/OrganizerEventList";
import { listOrganizerEvents } from "@/features/event/queries";
import { EVENT_STATUSES, type EventStatus } from "@/features/event/validators";
import { getOrganizerContext } from "@/features/organization/queries";

export const metadata: Metadata = {
  title: "Sự kiện của tổ chức | TicketsCenter",
};

const VALID_STATUSES = new Set<string>(["ALL", ...EVENT_STATUSES]);

export default async function OrganizerEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { activeOrg } = await getOrganizerContext();
  const params = await searchParams;
  const rawStatus = params.status?.toUpperCase() ?? "ALL";
  const initialStatus = (VALID_STATUSES.has(rawStatus) ? rawStatus : "ALL") as
    | "ALL"
    | EventStatus;

  const { items, counts } = await listOrganizerEvents(activeOrg.organizationId, "ALL");

  const serializedItems = items.map((item) => ({
    ...item,
    archivedAt: item.archivedAt ? item.archivedAt.toISOString() : null,
    saleStart: item.saleStart.toISOString(),
    saleEnd: item.saleEnd.toISOString(),
    startTime: item.startTime.toISOString(),
    endTime: item.endTime.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  }));

  return (
    <div>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4 pb-3 border-bottom">
        <div>
          <h1 className="tc-section-title mb-2">Sự kiện của tổ chức</h1>
          <p className="small text-secondary mb-0">
            Tạo hồ sơ chương trình, thiết lập khu vực vé/sơ đồ ghế và theo dõi trạng thái thẩm định
            của <strong>{activeOrg.organizationName}</strong>.
          </p>
        </div>
        <Link
          href="/organizer/events/new"
          className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
        >
          <i className="fa-solid fa-plus me-2" aria-hidden="true" />
          Tạo sự kiện mới
        </Link>
      </div>

      <OrganizerEventList
        orgId={activeOrg.organizationId}
        items={serializedItems}
        counts={counts}
        initialStatus={initialStatus}
      />
    </div>
  );
}
