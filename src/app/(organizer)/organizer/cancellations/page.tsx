import type { Metadata } from "next";
import { OrganizerCancellationsView } from "@/features/cancellation/components/OrganizerCancellationsView";
import { getOrganizerCancellationData } from "@/features/cancellation/queries";
import { getOrganizerContext } from "@/features/organization/queries";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Yêu cầu hủy sự kiện",
};

export default async function OrganizerCancellationsPage() {
  const { activeOrg } = await getOrganizerContext();
  const data = await getOrganizerCancellationData(activeOrg.organizationId);

  const eligibleEvents = data.eligibleEvents.map((e) => ({
    ...e,
    startTime: e.startTime.toISOString(),
    archivedAt: e.archivedAt ? e.archivedAt.toISOString() : null,
  }));

  const requests = data.requests.map((r) => ({
    ...r,
    startTime: r.startTime.toISOString(),
    requestedAt: r.requestedAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
  }));

  const cancelledEvents = data.cancelledEvents.map((e) => ({
    ...e,
    startTime: e.startTime.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  }));

  return (
    <div>
      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Yêu cầu hủy sự kiện</h1>
          <p className="small text-secondary mb-0">
            Gửi yêu cầu hủy cho các sự kiện sắp diễn ra của tổ chức và theo dõi quyết định duyệt từ quản trị viên.
          </p>
        </div>
      </div>

      <OrganizerCancellationsView
        orgId={activeOrg.organizationId}
        orgName={activeOrg.organizationName}
        eligibleEvents={eligibleEvents}
        requests={requests}
        cancelledEvents={cancelledEvents}
      />
    </div>
  );
}
