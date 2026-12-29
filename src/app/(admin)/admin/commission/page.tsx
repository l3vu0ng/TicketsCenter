import type { Metadata } from "next";
import {
  listCommissionRulesForAdmin,
  listOrganizationsForCommissionSelect,
} from "@/features/finance/commission-queries";
import { CommissionRulesManager } from "@/features/finance/components/CommissionRulesManager";
import { uuidSchema } from "@/features/finance/validators";
import { requireAdmin } from "@/lib/session";
import { toVnDatetimeLocal } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chính sách hoa hồng | TicketsCenter Admin",
};

export default async function AdminCommissionPage({
  searchParams,
}: {
  searchParams: Promise<{ orgId?: string }>;
}) {
  await requireAdmin({ redirectOnFail: true });
  const params = await searchParams;
  const rawOrgId = params.orgId?.trim() ?? "";
  const orgParsed = uuidSchema.safeParse(rawOrgId);
  const selectedOrgId = orgParsed.success ? orgParsed.data : "";

  const [rules, organizations] = await Promise.all([
    listCommissionRulesForAdmin({ organizationId: selectedOrgId || null }),
    listOrganizationsForCommissionSelect(),
  ]);

  const serializedRules = rules.map((rule) => ({
    id: rule.id,
    organizationId: rule.organizationId,
    organizationName: rule.organizationName,
    organizationStatus: rule.organizationStatus,
    ratePercent: rule.ratePercent,
    fixedFee: rule.fixedFee,
    effectiveFrom: rule.effectiveFrom.toISOString(),
    effectiveTo: rule.effectiveTo.toISOString(),
    effectiveFromLocal: toVnDatetimeLocal(rule.effectiveFrom),
    effectiveToLocal: toVnDatetimeLocal(rule.effectiveTo),
    boundEventCount: rule.boundEventCount,
    isLocked: rule.isLocked,
  }));

  return (
    <div>
      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Chính sách hoa hồng</h1>
          <p className="small text-secondary mb-0">
            Quản lý tỷ lệ và phí cố định mỗi đơn; chính sách đã gắn sự kiện sẽ tự động khóa.
          </p>
        </div>
      </div>

      <CommissionRulesManager
        rules={serializedRules}
        organizations={organizations}
        selectedOrgId={selectedOrgId}
        renderedAtIso={new Date().toISOString()}
      />
    </div>
  );
}
