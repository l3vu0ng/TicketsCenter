import { z } from "zod";
import { parseVnLocalToUtc } from "@/lib/time";

export type FinanceErrorCode =
  | "VALIDATION_ERROR"
  | "ORG_NOT_FOUND"
  | "RULE_NOT_FOUND"
  | "RULE_LOCKED_BY_EVENT"
  | "SETTLEMENT_NOT_FOUND"
  | "EVENT_NOT_FOUND"
  | "SETTLEMENT_NOT_DRAFT"
  | "SETTLEMENT_BLOCKED"
  | "SETTLEMENT_NOT_CONFIRMED"
  | "PAYOUT_ALREADY_EXISTS"
  | "CONCURRENCY_CONFLICT"
  | "FORBIDDEN";

export type SettlementBlockerCode =
  | "EVENT_NOT_ENDED"
  | "OPEN_ORDERS_OR_PAYMENTS"
  | "OPEN_REFUNDS";

export interface SettlementBlocker {
  code: SettlementBlockerCode;
  message: string;
  count?: number;
}

export class FinanceServiceError extends Error {
  readonly code: FinanceErrorCode;
  readonly blockers?: SettlementBlocker[];

  constructor(code: FinanceErrorCode, message: string, blockers?: SettlementBlocker[]) {
    super(message);
    this.name = "FinanceServiceError";
    this.code = code;
    if (blockers !== undefined) {
      this.blockers = blockers;
    }
  }
}

export const MAX_FIXED_FEE = 1_000_000_000_000;

export const uuidSchema = z.string().uuid("Định dạng mã định danh (UUID) không hợp lệ.");

export function hasAtMostFourDecimals(val: number): boolean {
  if (!Number.isFinite(val)) return false;
  return Number(val.toFixed(4)) === val;
}

export function formatRatePercentForDb(rate: number): string {
  const normalized = rate === 0 ? 0 : rate;
  return normalized.toFixed(4);
}

export const ratePercentSchema = z
  .number({ message: "Tỷ lệ hoa hồng phải là số." })
  .finite("Tỷ lệ hoa hồng không hợp lệ.")
  .min(0, "Tỷ lệ hoa hồng phải từ 0% đến 100%.")
  .max(100, "Tỷ lệ hoa hồng phải từ 0% đến 100%.")
  .refine(hasAtMostFourDecimals, "Tỷ lệ hoa hồng chỉ hỗ trợ tối đa 4 chữ số thập phân.");

export const fixedFeeSchema = z
  .number({ message: "Phí cố định phải là số nguyên (VNĐ)." })
  .finite("Phí cố định không hợp lệ.")
  .int("Phí cố định phải là số nguyên (VNĐ).")
  .min(0, "Phí cố định không được âm.")
  .max(MAX_FIXED_FEE, "Phí cố định vượt quá giới hạn cho phép.");

const ISO_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|([+-])(\d{2}):?(\d{2}))$/i;

function parseIsoWithTimezone(value: string): Date | null {
  const match = ISO_WITH_TZ_REGEX.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const fractionStr = match[7] ?? "";
  const ms = fractionStr ? Number(fractionStr.slice(0, 3).padEnd(3, "0")) : 0;
  const tzPart = match[8]!.toUpperCase();

  let offsetMs = 0;
  if (tzPart !== "Z") {
    const sign = match[9] === "-" ? -1 : 1;
    const offsetHours = Number(match[10]);
    const offsetMinutes = Number(match[11]);
    if (offsetHours > 14 || offsetMinutes > 59 || (offsetHours === 14 && offsetMinutes > 0)) {
      return null;
    }
    offsetMs = sign * (offsetHours * 60 + offsetMinutes) * 60_000;
  }

  const localUtcCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  if (
    Number.isNaN(localUtcCheck.getTime()) ||
    localUtcCheck.getUTCFullYear() !== year ||
    localUtcCheck.getUTCMonth() + 1 !== month ||
    localUtcCheck.getUTCDate() !== day ||
    localUtcCheck.getUTCHours() !== hour ||
    localUtcCheck.getUTCMinutes() !== minute ||
    localUtcCheck.getUTCSeconds() !== second
  ) {
    return null;
  }

  const result = new Date(localUtcCheck.getTime() - offsetMs);
  return Number.isNaN(result.getTime()) ? null : result;
}

function parseCommissionDateTime(value: string): Date | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;

  if (ISO_WITH_TZ_REGEX.test(trimmed)) {
    return parseIsoWithTimezone(trimmed);
  }

  try {
    return parseVnLocalToUtc(trimmed);
  } catch {
    return null;
  }
}

export const commissionDateTimeSchema = z
  .string({ message: "Vui lòng chọn ngày giờ hiệu lực." })
  .trim()
  .min(1, "Vui lòng chọn ngày giờ hiệu lực.")
  .transform((value, ctx): Date => {
    const parsed = parseCommissionDateTime(value);
    if (!parsed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày giờ hiệu lực không hợp lệ.",
      });
      return z.NEVER;
    }
    return parsed;
  });

function refineEffectiveRange(
  data: { effectiveFrom: unknown; effectiveTo: unknown },
  ctx: z.RefinementCtx,
): void {
  if (
    data.effectiveFrom instanceof Date &&
    !Number.isNaN(data.effectiveFrom.getTime()) &&
    data.effectiveTo instanceof Date &&
    !Number.isNaN(data.effectiveTo.getTime()) &&
    data.effectiveFrom.getTime() >= data.effectiveTo.getTime()
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["effectiveTo"],
      message: "Thời gian kết thúc hiệu lực phải sau thời gian bắt đầu hiệu lực.",
    });
  }
}

export const createCommissionRuleSchema = z
  .object({
    organizationId: uuidSchema,
    ratePercent: ratePercentSchema,
    fixedFee: fixedFeeSchema,
    effectiveFrom: commissionDateTimeSchema,
    effectiveTo: commissionDateTimeSchema,
  })
  .superRefine(refineEffectiveRange);

export const updateCommissionRuleSchema = z
  .object({
    ruleId: uuidSchema,
    ratePercent: ratePercentSchema,
    fixedFee: fixedFeeSchema,
    effectiveFrom: commissionDateTimeSchema,
    effectiveTo: commissionDateTimeSchema,
  })
  .superRefine(refineEffectiveRange);

export const deleteCommissionRuleSchema = z.object({
  ruleId: uuidSchema,
});

export const recalculateSettlementSchema = z.object({
  eventId: uuidSchema,
});

export const confirmSettlementSchema = z.object({
  settlementId: uuidSchema,
});

export const executePayoutSchema = z.object({
  settlementId: uuidSchema,
  bankName: z
    .string({ message: "Vui lòng nhập tên ngân hàng." })
    .trim()
    .min(2, "Tên ngân hàng phải từ 2 đến 150 ký tự.")
    .max(150, "Tên ngân hàng phải từ 2 đến 150 ký tự."),
  bankAccountNumber: z
    .string({ message: "Vui lòng nhập số tài khoản ngân hàng." })
    .trim()
    .min(4, "Số tài khoản phải từ 4 đến 50 ký tự.")
    .max(50, "Số tài khoản phải từ 4 đến 50 ký tự.")
    .regex(
      /^[A-Za-z0-9 -]+$/,
      "Số tài khoản chỉ được chứa chữ cái không dấu, số, khoảng trắng và dấu gạch ngang.",
    ),
  accountHolderName: z
    .string({ message: "Vui lòng nhập tên chủ tài khoản." })
    .trim()
    .min(2, "Tên chủ tài khoản phải từ 2 đến 150 ký tự.")
    .max(150, "Tên chủ tài khoản phải từ 2 đến 150 ký tự."),
  note: z
    .string({ message: "Ghi chú không hợp lệ." })
    .trim()
    .max(500, "Ghi chú không được vượt quá 500 ký tự.")
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

export type CreateCommissionRuleInput = z.output<typeof createCommissionRuleSchema>;
export type UpdateCommissionRuleInput = z.output<typeof updateCommissionRuleSchema>;
export type DeleteCommissionRuleInput = z.output<typeof deleteCommissionRuleSchema>;
export type RecalculateSettlementInput = z.output<typeof recalculateSettlementSchema>;
export type ConfirmSettlementInput = z.output<typeof confirmSettlementSchema>;
export type ExecutePayoutInput = z.output<typeof executePayoutSchema>;
