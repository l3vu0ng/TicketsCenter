import { z } from "zod";
import { uuidSchema } from "@/features/checkin/validators";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export const REPORT_TYPES = [
  "COHORT_REVENUE",
  "CASH_FLOW",
  "EVENT_SALES",
  "SETTLEMENT_BALANCE",
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];
export type ReportScope = "organizer" | "admin";

export const reportTypeSchema = z.enum(REPORT_TYPES, {
  errorMap: () => ({ message: "Loại báo cáo không hợp lệ." }),
});

export interface ReportTypeMeta {
  type: ReportType;
  label: string;
  shortLabel: string;
  basisDescription: string;
}

export const REPORT_TYPE_META: Record<ReportType, ReportTypeMeta> = {
  COHORT_REVENUE: {
    type: "COHORT_REVENUE",
    label: "Doanh thu Cohort",
    shortLabel: "Doanh thu Cohort",
    basisDescription:
      "Gom các đơn đã thanh toán theo ngày thanh toán (giờ Việt Nam UTC+7) trong khoảng lọc, khấu trừ toàn bộ khoản hoàn vé khách hoàn tất trước mốc kết thúc — kể cả khi hoàn tiền diễn ra vào ngày sau đó.",
  },
  CASH_FLOW: {
    type: "CASH_FLOW",
    label: "Dòng tiền thực (Cash Flow)",
    shortLabel: "Dòng tiền thực (Cash Flow)",
    basisDescription:
      "Ghi nhận đúng dòng tiền thực tế thu vào và chi ra theo từng ngày giờ Việt Nam (UTC+7) trong khoảng lọc: tách riêng tiền thu vé hợp lệ, tiền thu bồi hoàn hoặc trùng lặp, tiền hoàn vé khách và tiền chi bồi hoàn.",
  },
  EVENT_SALES: {
    type: "EVENT_SALES",
    label: "Bán vé theo sự kiện",
    shortLabel: "Bán vé theo sự kiện",
    basisDescription:
      "Thống kê các sự kiện đã xuất bản hoặc đã hủy có giờ kết thúc trong khoảng ngày lọc (giờ VN): số đơn đã thanh toán, vé hợp lệ/đã soát/đã hoàn, doanh thu, hoa hồng (theo bảng kê đã chốt hoặc tạm tính từng đơn) và trạng thái quyết toán.",
  },
  SETTLEMENT_BALANCE: {
    type: "SETTLEMENT_BALANCE",
    label: "Công nợ quyết toán",
    shortLabel: "Công nợ quyết toán",
    basisDescription:
      "Theo dõi số dư quyết toán của các sự kiện có giờ kết thúc trong khoảng ngày lọc (giờ VN): đối chiếu doanh thu gộp, hoàn tiền, hoa hồng, số phải trả ban tổ chức, số đã chi trả thành công và số còn phải trả.",
  },
};

export class ReportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReportValidationError";
  }
}

export interface VnDateRange {
  fromDate: string;
  toDate: string;
  fromUtc: Date;
  toUtc: Date;
}

export interface ValidatedReportFilter extends VnDateRange {
  type: ReportType;
  organizationId: string | null;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUtcDateKey(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function parseStrictDateKey(dateStr: string, label: string): { year: number; month: number; day: number; utcMidnightMs: number } {
  const trimmed = dateStr.trim();
  const match = DATE_REGEX.exec(trimmed);
  if (!match) {
    throw new ReportValidationError(`${label} phải theo định dạng YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const utcMidnightMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMidnightMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new ReportValidationError(`${label} (${trimmed}) không phải là ngày hợp lệ.`);
  }

  return { year, month, day, utcMidnightMs };
}

export function getTodayVnDateKey(now = new Date()): string {
  const shifted = new Date(now.getTime() + VN_OFFSET_MS);
  return formatUtcDateKey(shifted);
}

export function getDefaultVnDateRange(now = new Date()): VnDateRange {
  const toDate = getTodayVnDateKey(now);
  const toParsed = parseStrictDateKey(toDate, "Đến ngày");
  const fromDate = formatUtcDateKey(new Date(toParsed.utcMidnightMs - 29 * DAY_MS));
  return parseVnDateRange(fromDate, toDate, now);
}

/**
 * Parses an Asia/Ho_Chi_Minh date range (YYYY-MM-DD) into an exact UTC half-open interval
 * [fromUtc, toUtc), rejecting calendar rollover (e.g. 2026-02-31), inverted ranges, and spans > 366 days.
 */
export function parseVnDateRange(
  fromStr?: string,
  toStr?: string,
  now = new Date(),
): VnDateRange {
  const cleanFrom = fromStr?.trim() || undefined;
  const cleanTo = toStr?.trim() || undefined;

  const resolvedToStr = cleanTo ?? getTodayVnDateKey(now);
  const toParsed = parseStrictDateKey(resolvedToStr, "Đến ngày");

  const resolvedFromStr =
    cleanFrom ?? formatUtcDateKey(new Date(toParsed.utcMidnightMs - 29 * DAY_MS));
  const fromParsed = parseStrictDateKey(resolvedFromStr, "Từ ngày");

  if (fromParsed.utcMidnightMs > toParsed.utcMidnightMs) {
    throw new ReportValidationError("Ngày bắt đầu (Từ ngày) không được lớn hơn ngày kết thúc (Đến ngày).");
  }

  const inclusiveDays = Math.round((toParsed.utcMidnightMs - fromParsed.utcMidnightMs) / DAY_MS) + 1;
  if (inclusiveDays > MAX_RANGE_DAYS) {
    throw new ReportValidationError(
      `Khoảng thời gian báo cáo tối đa là ${MAX_RANGE_DAYS} ngày (hiện đang chọn ${inclusiveDays} ngày).`,
    );
  }

  const fromUtc = new Date(fromParsed.utcMidnightMs - VN_OFFSET_MS);
  const toUtc = new Date(toParsed.utcMidnightMs + DAY_MS - VN_OFFSET_MS);

  return {
    fromDate: resolvedFromStr,
    toDate: resolvedToStr,
    fromUtc,
    toUtc,
  };
}

export interface RawReportFilterParams {
  type?: string | string[];
  from?: string | string[];
  to?: string | string[];
  orgId?: string | string[];
}

function firstParam(value?: string | string[]): string | undefined {
  if (Array.isArray(value)) {
    return value[0]?.trim() || undefined;
  }
  return value?.trim() || undefined;
}

export function parseReportFilterParams(
  raw: RawReportFilterParams,
  options: { allowOrgFilter: boolean; forcedOrgId?: string },
  now = new Date(),
): ValidatedReportFilter {
  const rawType = firstParam(raw.type);
  let type: ReportType = "COHORT_REVENUE";
  if (rawType !== undefined) {
    const parsedType = reportTypeSchema.safeParse(rawType);
    if (!parsedType.success) {
      throw new ReportValidationError("Loại báo cáo không hợp lệ.");
    }
    type = parsedType.data;
  }

  const range = parseVnDateRange(firstParam(raw.from), firstParam(raw.to), now);

  let organizationId: string | null = null;
  if (options.forcedOrgId !== undefined) {
    const parsedOrg = uuidSchema.safeParse(options.forcedOrgId);
    if (!parsedOrg.success) {
      throw new ReportValidationError("Mã tổ chức không hợp lệ.");
    }
    organizationId = parsedOrg.data;
  } else if (options.allowOrgFilter) {
    const rawOrgId = firstParam(raw.orgId);
    if (rawOrgId !== undefined) {
      const parsedOrg = uuidSchema.safeParse(rawOrgId);
      if (!parsedOrg.success) {
        throw new ReportValidationError("Mã tổ chức lọc báo cáo không hợp lệ.");
      }
      organizationId = parsedOrg.data;
    }
  }

  return {
    type,
    ...range,
    organizationId,
  };
}

export function buildReportQueryString(params: {
  type: ReportType;
  from: string;
  to: string;
  orgId?: string | null;
  scope?: ReportScope;
}): string {
  const qs = new URLSearchParams();
  if (params.scope) qs.set("scope", params.scope);
  qs.set("type", params.type);
  qs.set("from", params.from);
  qs.set("to", params.to);
  if (params.orgId) qs.set("orgId", params.orgId);
  return qs.toString();
}
