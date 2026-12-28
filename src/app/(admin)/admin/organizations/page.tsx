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
      <div className="mb-4 pb-3 border-bottom">
        <h1 className="tc-section-title mb-2">Thẩm định hồ sơ Ban Tổ Chức</h1>
        <p className="small text-secondary mb-0">
          Duyệt hồ sơ tổ chức, thiết lập chính sách hoa hồng mặc định (5% + 10.000 ₫/đơn) và tự
          động cấp quyền Quản lý (MANAGER) cho người đại diện.
        </p>
      </div>

      <div className="tc-callout mb-4">
        <strong>Lưu ý phê duyệt:</strong> Phê duyệt sẽ thực hiện nguyên tử trong 1 giao dịch CSDL:
        cập nhật trạng thái tổ chức, khởi tạo quy tắc hoa hồng, gán người nộp làm{" "}
        <code>MANAGER</code> hoạt động và ghi nhật ký kiểm toán.
      </div>

      <AdminOrgApprovalList
        items={serializedItems}
        counts={counts}
        initialStatus={initialStatus}
      />
    </div>
  );
}
