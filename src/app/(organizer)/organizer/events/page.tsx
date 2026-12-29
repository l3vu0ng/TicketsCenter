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
      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Sự kiện của tổ chức</h1>
          <p className="small text-secondary mb-0">
            Quản lý chương trình, sơ đồ khu/ghế và trạng thái thẩm định của{" "}
            <strong>{activeOrg.organizationName}</strong>.
          </p>
        </div>
        <Link href="/organizer/events/new" className="btn btn-tc-primary px-4">
          <i className="fa-solid fa-plus" aria-hidden="true" />
          <span>Tạo sự kiện mới</span>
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
