import type { Metadata } from "next";
import { MembersManager } from "@/features/organization/components/MembersManager";
import {
  getOrganizerContext,
  listOrganizationMembers,
} from "@/features/organization/queries";

export const metadata: Metadata = {
  title: "Nhân sự & Phân quyền | TicketsCenter Partner",
};

export default async function OrganizerMembersPage() {
  const { activeOrg } = await getOrganizerContext();
  const { members, activeManagerCount } = await listOrganizationMembers(activeOrg.organizationId);

  const serializedMembers = members.map((m) => ({
    ...m,
    joinedAt: m.joinedAt.toISOString(),
  }));

  return (
    <div>
      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Nhân sự &amp; Phân quyền</h1>
          <p className="small text-secondary mb-0">
            Quản lý thành viên vận hành cho tổ chức <strong>{activeOrg.organizationName}</strong> (luôn duy trì ít nhất một Quản lý hoạt động).
          </p>
        </div>
      </div>

      <MembersManager
        orgId={activeOrg.organizationId}
        orgName={activeOrg.organizationName}
        members={serializedMembers}
        activeManagerCount={activeManagerCount}
      />
    </div>
  );
}
