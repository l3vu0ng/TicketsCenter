import type { Metadata } from "next";
import { getOrganizerContext } from "@/features/organization/queries";
import { ReportWorkbench } from "@/features/report/components/ReportWorkbench";
import { runReport } from "@/features/report/queries";
import {
  getDefaultVnDateRange,
  parseReportFilterParams,
  ReportValidationError,
  type ValidatedReportFilter,
} from "@/features/report/validators";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Báo cáo tài chính & doanh thu",
};

interface OrganizerReportsPageProps {
  searchParams: Promise<{
    type?: string | string[];
    from?: string | string[];
    to?: string | string[];
  }>;
}

export default async function OrganizerReportsPage({
  searchParams,
}: OrganizerReportsPageProps) {
  const { activeOrg } = await getOrganizerContext();
  const sp = await searchParams;

  let filter: ValidatedReportFilter;
  let filterError: string | null = null;
  try {
    filter = parseReportFilterParams(sp, {
      allowOrgFilter: false,
      forcedOrgId: activeOrg.organizationId,
    });
  } catch (err) {
    if (err instanceof ReportValidationError) {
      filterError = err.message;
      filter = {
        type: "COHORT_REVENUE",
        ...getDefaultVnDateRange(),
        organizationId: activeOrg.organizationId,
      };
    } else {
      throw err;
    }
  }

  const report = await runReport(filter);

  return (
    <div>
      <div className="mb-4 pb-3 border-bottom">
        <h1 className="tc-section-title mb-2">Báo cáo tài chính &amp; doanh thu</h1>
        <p className="small text-secondary mb-0">
          Đối chiếu doanh thu Cohort, dòng tiền thực, bán vé theo sự kiện và công nợ quyết toán của{" "}
          <strong>{activeOrg.organizationName}</strong> theo múi giờ Việt Nam (UTC+7).
        </p>
      </div>

      <ReportWorkbench
        scope="organizer"
        basePath="/organizer/reports"
        filter={filter}
        report={report}
        filterError={filterError}
      />
    </div>
  );
}
