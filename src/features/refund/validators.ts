import { z } from "zod";
import { uuidSchema } from "@/features/purchase/validators";

export const REFUND_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "PROCESSING",
  "COMPLETED",
  "REJECTED",
  "RETRYABLE",
  "NEEDS_RECONCILIATION",
] as const;

export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const REFUND_PURPOSES = ["CUSTOMER_REFUND", "PAYMENT_COMPENSATION"] as const;
export type RefundPurpose = (typeof REFUND_PURPOSES)[number];

export const ADMIN_REFUND_PAGE_SIZES = [20, 50, 100] as const;
export type AdminRefundPageSize = (typeof ADMIN_REFUND_PAGE_SIZES)[number];
export const DEFAULT_ADMIN_REFUND_PAGE_SIZE: AdminRefundPageSize = 20;

const REFUND_STATUS_SET = new Set<string>(REFUND_STATUSES);
const REFUND_PURPOSE_SET = new Set<string>(REFUND_PURPOSES);
const ADMIN_PAGE_SIZE_SET = new Set<number>(ADMIN_REFUND_PAGE_SIZES);

const optionalAdminNoteSchema = z
  .string()
  .trim()
  .max(1000, "Ghi chú nội bộ tối đa 1.000 ký tự.")
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

export const createRefundRequestSchema = z.object({
  orderId: uuidSchema,
  ticketIds: z
    .array(uuidSchema)
    .min(1, "Vui lòng chọn ít nhất 1 vé cần hoàn.")
    .max(8, "Mỗi yêu cầu chỉ được chọn tối đa 8 vé.")
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "Danh sách vé hoàn không được chứa vé trùng lặp.",
    }),
  reason: z
    .string()
    .trim()
    .min(10, "Lý do hoàn vé phải từ 10 đến 500 ký tự.")
    .max(500, "Lý do hoàn vé phải từ 10 đến 500 ký tự."),
});

export type CreateRefundRequestInput = z.infer<typeof createRefundRequestSchema>;

export const approveRefundSchema = z.object({
  refundId: uuidSchema,
  adminNote: optionalAdminNoteSchema,
  simulateFailure: z.boolean().optional().default(false),
});

export type ApproveRefundInput = z.infer<typeof approveRefundSchema>;

export const retryRefundTransferSchema = z.object({
  refundId: uuidSchema,
  adminNote: optionalAdminNoteSchema,
  simulateFailure: z.boolean().optional().default(false),
});

export type RetryRefundTransferInput = z.infer<typeof retryRefundTransferSchema>;

export const rejectRefundSchema = z.object({
  refundId: uuidSchema,
  rejectionReason: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập lý do từ chối.")
    .max(1000, "Lý do từ chối tối đa 1.000 ký tự."),
  adminNote: optionalAdminNoteSchema,
});

export type RejectRefundInput = z.infer<typeof rejectRefundSchema>;

export function normalizeAdminRefundPageSize(
  raw?: string | number | string[],
): AdminRefundPageSize {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === "number") {
    return ADMIN_PAGE_SIZE_SET.has(candidate)
      ? (candidate as AdminRefundPageSize)
      : DEFAULT_ADMIN_REFUND_PAGE_SIZE;
  }
  const trimmed = candidate?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return DEFAULT_ADMIN_REFUND_PAGE_SIZE;
  }
  const parsed = Number(trimmed);
  return ADMIN_PAGE_SIZE_SET.has(parsed)
    ? (parsed as AdminRefundPageSize)
    : DEFAULT_ADMIN_REFUND_PAGE_SIZE;
}

export function parseRefundStatusFilter(
  raw?: string | string[],
): RefundStatus | undefined {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim().toUpperCase();
  if (!value || !REFUND_STATUS_SET.has(value)) {
    return undefined;
  }
  return value as RefundStatus;
}

export function parseRefundPurposeFilter(
  raw?: string | string[],
): RefundPurpose | undefined {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim().toUpperCase();
  if (!value || !REFUND_PURPOSE_SET.has(value)) {
    return undefined;
  }
  return value as RefundPurpose;
}

export function getRefundStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case "REQUESTED":
      return "Chờ duyệt";
    case "APPROVED":
      return "Đã duyệt";
    case "PROCESSING":
      return "Đang xử lý";
    case "COMPLETED":
      return "Hoàn tất";
    case "REJECTED":
      return "Đã từ chối";
    case "RETRYABLE":
      return "Thử lại";
    case "NEEDS_RECONCILIATION":
      return "Cần đối soát";
    default:
      return status;
  }
}

export function getRefundPurposeLabel(purpose: string): string {
  return purpose === "PAYMENT_COMPENSATION" ? "Bồi hoàn thanh toán" : "Hoàn vé khách";
}
