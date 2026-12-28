import type { Metadata } from "next";
import { ReportWorkbench } from "@/features/report/components/ReportWorkbench";
import {
  listApprovedOrganizationsForReportFilter,
  runReport,
} from "@/features/report/queries";
import {
  getDefaultVnDateRange,
  parseReportFilterParams,
  ReportValidationError,
  type ValidatedReportFilter,
} from "@/features/report/validators";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Báo cáo toàn sàn",
};

interface AdminReportsPageProps {
  searchParams: Promise<{
    type?: string | string[];
    from?: string | string[];
    to?: string | string[];
    orgId?: string | string[];
  }>;
}

export default async function AdminReportsPage({
  searchParams,
}: AdminReportsPageProps) {
  await requireAdmin({ redirectOnFail: true });
  const sp = await searchParams;

  let filter: ValidatedReportFilter;
  let filterError: string | null = null;
  try {
    filter = parseReportFilterParams(sp, { allowOrgFilter: true });
  } catch (err) {
    if (err instanceof ReportValidationError) {
      filterError = err.message;
      filter = {
        type: "COHORT_REVENUE",
        ...getDefaultVnDateRange(),
        organizationId: null,
      };
    } else {
      throw err;
    }
  }

  const [organizations, report] = await Promise.all([
    listApprovedOrganizationsForReportFilter(),
    runReport(filter),
  ]);

  return (
    <div>
      <div className="mb-4 pb-3 border-bottom">
        <h1 className="tc-section-title mb-2">Báo cáo toàn sàn</h1>
        <p className="small text-secondary mb-0">
          Theo dõi doanh thu Cohort, dòng tiền thực, bán vé theo sự kiện và công nợ quyết toán trên
          toàn bộ các tổ chức đã duyệt theo múi giờ Việt Nam (UTC+7).
        </p>
      </div>

      <ReportWorkbench
        scope="admin"
        basePath="/admin/reports"
        filter={filter}
        report={report}
        organizations={organizations}
        filterError={filterError}
      />
    </div>
  );
}
