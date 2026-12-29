import type { Metadata } from "next";
import { AdminCancellationsView } from "@/features/cancellation/components/AdminCancellationsView";
import { getAdminCancellationData } from "@/features/cancellation/queries";
import { parseCancellationStatusFilter } from "@/features/cancellation/validators";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quản lý hủy sự kiện",
};

interface AdminCancellationsPageProps {
  searchParams: Promise<{
    status?: string | string[];
  }>;
}

export default async function AdminCancellationsPage({
  searchParams,
}: AdminCancellationsPageProps) {
  await requireAdmin({ redirectOnFail: true });
  const sp = await searchParams;
  const statusFilter = parseCancellationStatusFilter(sp.status);

  const data = await getAdminCancellationData(statusFilter);

  const requests = data.requests.map((r) => ({
    ...r,
    startTime: r.startTime.toISOString(),
    eventArchivedAt: r.eventArchivedAt ? r.eventArchivedAt.toISOString() : null,
    requestedAt: r.requestedAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
  }));

  const directCancelCandidates = data.directCancelCandidates.map((c) => ({
    ...c,
    startTime: c.startTime.toISOString(),
    archivedAt: c.archivedAt ? c.archivedAt.toISOString() : null,
  }));

  return (
    <div>
      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Quản lý hủy sự kiện</h1>
          <p className="small text-secondary mb-0">
            Xét duyệt yêu cầu hủy từ ban tổ chức hoặc thực hiện hủy trực tiếp sự kiện khẩn cấp kèm hoàn vé tự động.
          </p>
        </div>
      </div>

      <AdminCancellationsView
        statusFilter={statusFilter}
        counts={data.counts}
        requests={requests}
        directCancelCandidates={directCancelCandidates}
      />
    </div>
  );
}
