import { NextResponse } from "next/server";
import { uuidSchema } from "@/features/checkin/validators";
import { formatReportAsCsv } from "@/features/report/csv-export";
import { runReport } from "@/features/report/queries";
import {
  parseReportFilterParams,
  ReportValidationError,
} from "@/features/report/validators";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const SECURITY_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
} as const;

function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status, headers: SECURITY_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return jsonError("Vui lòng đăng nhập để xuất báo cáo.", 401);
  }

  const url = new URL(request.url);
  const scope = url.searchParams.get("scope")?.trim();
  const rawOrgId = url.searchParams.get("orgId")?.trim() || undefined;

  let forcedOrgId: string | undefined;
  let allowOrgFilter = false;

  if (scope === "admin") {
    if (user.platformRole !== "ADMIN") {
      return jsonError("Bạn không có quyền xuất báo cáo toàn sàn.", 403);
    }
    allowOrgFilter = true;
  } else if (scope === "organizer") {
    if (!rawOrgId) {
      return jsonError("Thiếu mã tổ chức (orgId) cho phạm vi organizer.", 400);
    }
    const parsedOrgId = uuidSchema.safeParse(rawOrgId);
    if (!parsedOrgId.success) {
      return jsonError("Mã tổ chức (orgId) không hợp lệ.", 400);
    }
    const membership = user.memberships.find(
      (m) =>
        m.organizationId === parsedOrgId.data &&
        m.active &&
        m.organizationStatus === "APPROVED" &&
        m.role === "MANAGER",
    );
    if (!membership) {
      return jsonError("Bạn không có quyền quản lý để xuất báo cáo của tổ chức này.", 403);
    }
    forcedOrgId = parsedOrgId.data;
  } else {
    return jsonError("Phạm vi báo cáo (scope) phải là 'organizer' hoặc 'admin'.", 400);
  }

  let filter;
  try {
    filter = parseReportFilterParams(
      {
        type: url.searchParams.get("type") ?? undefined,
        from: url.searchParams.get("from") ?? undefined,
        to: url.searchParams.get("to") ?? undefined,
        orgId: rawOrgId,
      },
      { allowOrgFilter, forcedOrgId },
    );
  } catch (err) {
    if (err instanceof ReportValidationError) {
      return jsonError(err.message, 400);
    }
    throw err;
  }

  const report = await runReport(filter);
  const { filename, csv } = formatReportAsCsv(report);

  return new Response(csv, {
    status: 200,
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
