import type { Metadata } from "next";
import {
  AuditLogsViewer,
  type SerializedAuditLogRow,
} from "@/features/audit/components/AuditLogsViewer";
import { listAuditLogsForAdmin } from "@/features/audit/queries";
import { parseAuditLogFilterParams } from "@/features/audit/validators";
import { getDefaultVnDateRange } from "@/features/report/validators";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Nhật ký hệ thống | TicketsCenter Admin",
};

interface AdminAuditPageProps {
  searchParams: Promise<{
    from?: string | string[];
    to?: string | string[];
    action?: string | string[];
    entityType?: string | string[];
    actor?: string | string[];
    entityId?: string | string[];
    page?: string | string[];
    pageSize?: string | string[];
  }>;
}

export default async function AdminAuditPage({ searchParams }: AdminAuditPageProps) {
  await requireAdmin({ redirectOnFail: true });
  const sp = await searchParams;

  const { filter, validationError } = parseAuditLogFilterParams(sp);
  const defaultRange = getDefaultVnDateRange();
  const result = await listAuditLogsForAdmin(filter);

  const serializedRows: SerializedAuditLogRow[] = result.rows.map((row) => ({
    id: row.id,
    createdAtIso: row.createdAt.toISOString(),
    actorId: row.actorId,
    actorName: row.actorName,
    actorEmail: row.actorEmail,
    actorUsername: row.actorUsername,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    metadata: row.metadata,
  }));

  const viewerKey = [
    filter.fromDate,
    filter.toDate,
    filter.action ?? "",
    filter.entityType ?? "",
    filter.actorSearch ?? "",
    filter.entityId ?? "",
    String(filter.page),
    String(filter.pageSize),
  ].join("|");

  return (
    <div>
      <div
        className="mb-4 pb-3"
        style={{ borderBottom: "1px solid var(--gray-border)" }}
      >
        <h1 className="tc-section-title mb-2">Nhật ký hệ thống</h1>
        <p className="small text-secondary mb-0">
          Tra cứu toàn bộ lịch sử thao tác quản trị, thanh toán, hoàn tiền, quyết toán và soát vé
          được lưu trữ bất biến trong hệ thống.
        </p>
      </div>

      <AuditLogsViewer
        key={viewerKey}
        rows={serializedRows}
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
        totalPages={result.totalPages}
        availableActions={result.availableActions}
        availableEntityTypes={result.availableEntityTypes}
        filter={{
          fromDate: filter.fromDate,
          toDate: filter.toDate,
          action: filter.action ?? "",
          entityType: filter.entityType ?? "",
          actorSearch: filter.actorSearch ?? "",
          entityId: filter.entityId ?? "",
          page: filter.page,
          pageSize: filter.pageSize,
        }}
        defaultFromDate={defaultRange.fromDate}
        defaultToDate={defaultRange.toDate}
        validationError={validationError}
      />
    </div>
  );
}
