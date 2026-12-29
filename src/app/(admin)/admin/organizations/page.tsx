import type { Metadata } from "next";
import { AdminOrgApprovalList } from "@/features/organization/components/AdminOrgApprovalList";
import { listOrganizationsForAdmin } from "@/features/organization/queries";
import { type OrgStatus, requireAdmin } from "@/lib/session";

export const metadata: Metadata = {
  title: "Thẩm định tổ chức | TicketsCenter Admin",
};

const VALID_STATUSES = new Set(["ALL", "PENDING_APPROVAL", "APPROVED", "REJECTED"]);

export default async function AdminOrganizationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requireAdmin({ redirectOnFail: true });
  const params = await searchParams;
  const rawStatus = params.status?.toUpperCase() ?? "PENDING_APPROVAL";
  const initialStatus = (
    VALID_STATUSES.has(rawStatus) ? rawStatus : "PENDING_APPROVAL"
  ) as "ALL" | OrgStatus;

  const { items, counts } = await listOrganizationsForAdmin("ALL");
  const serializedItems = items.map((item) => ({
    ...item,
    submittedAt: item.submittedAt.toISOString(),
    decidedAt: item.decidedAt ? item.decidedAt.toISOString() : null,
  }));

  return (
    <div>
      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Thẩm định hồ sơ Ban Tổ Chức</h1>
          <p className="small text-secondary mb-0">
            Duyệt hồ sơ đăng ký, thiết lập mức hoa hồng mặc định và cấp quyền quản lý cho đại diện tổ chức.
          </p>
        </div>
      </div>

      <AdminOrgApprovalList
        items={serializedItems}
        counts={counts}
        initialStatus={initialStatus}
      />
    </div>
  );
}
