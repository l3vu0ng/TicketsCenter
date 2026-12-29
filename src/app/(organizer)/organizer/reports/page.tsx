import type { Metadata } from "next";
import { getOrganizerContext } from "@/features/organization/queries";
import { OrganizerFunnelPanel } from "@/features/report/components/OrganizerFunnelPanel";
import { ReportWorkbench } from "@/features/report/components/ReportWorkbench";
import { getOrganizerFunnelMetrics } from "@/features/report/funnel-queries";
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

  const [report, funnelMetrics] = await Promise.all([
    runReport(filter),
    getOrganizerFunnelMetrics(activeOrg.organizationId, filter.fromUtc, filter.toUtc),
  ]);

  return (
    <div>
      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Báo cáo tài chính &amp; doanh thu</h1>
          <p className="small text-secondary mb-0">
            Đối chiếu doanh thu, dòng tiền thực tế và công nợ quyết toán của{" "}
            <strong>{activeOrg.organizationName}</strong>.
          </p>
        </div>
      </div>

      <ReportWorkbench
        scope="organizer"
        basePath="/organizer/reports"
        filter={filter}
        report={report}
        filterError={filterError}
      />

      <OrganizerFunnelPanel metrics={funnelMetrics} />
    </div>
  );
}
