import { z } from "zod";
import { uuidSchema } from "@/features/purchase/validators";

export const CANCELLATION_REQUEST_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type CancellationRequestStatus = (typeof CANCELLATION_REQUEST_STATUSES)[number];

export const CANCELLATION_STATUS_FILTERS = ["PENDING", "APPROVED", "REJECTED", "ALL"] as const;
export type CancellationStatusFilter = (typeof CANCELLATION_STATUS_FILTERS)[number];

const FILTER_SET = new Set<string>(CANCELLATION_STATUS_FILTERS);

const cancellationReasonSchema = z
  .string()
  .trim()
  .min(10, "Lý do phải từ 10 đến 500 ký tự.")
  .max(500, "Lý do phải từ 10 đến 500 ký tự.");

const optionalAdminNoteSchema = z
  .string()
  .trim()
  .max(1000, "Ghi chú nội bộ tối đa 1.000 ký tự.")
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

export const submitCancellationRequestSchema = z.object({
  orgId: uuidSchema,
  eventId: uuidSchema,
  reason: cancellationReasonSchema,
});

export type SubmitCancellationRequestInput = z.infer<typeof submitCancellationRequestSchema>;

export const approveCancellationSchema = z.object({
  eventId: uuidSchema,
  adminNote: optionalAdminNoteSchema,
});

export type ApproveCancellationInput = z.infer<typeof approveCancellationSchema>;

export const rejectCancellationSchema = z.object({
  eventId: uuidSchema,
  rejectionReason: cancellationReasonSchema,
});

export type RejectCancellationInput = z.infer<typeof rejectCancellationSchema>;

export const adminDirectCancelSchema = z.object({
  eventId: uuidSchema,
  reason: cancellationReasonSchema,
  adminNote: optionalAdminNoteSchema,
});

export type AdminDirectCancelInput = z.infer<typeof adminDirectCancelSchema>;

export function parseCancellationStatusFilter(
  raw?: string | string[],
): CancellationStatusFilter {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim().toUpperCase();
  if (!value || !FILTER_SET.has(value)) {
    return "PENDING";
  }
  return value as CancellationStatusFilter;
}

export function getCancellationStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case "PENDING":
      return "Chờ duyệt";
    case "APPROVED":
      return "Đã duyệt";
    case "REJECTED":
      return "Đã từ chối";
    default:
      return status;
  }
}
