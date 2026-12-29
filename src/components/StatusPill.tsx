import type { ReactNode } from "react";

export type StatusPillVariant = "success" | "amber" | "red" | "neutral";

export type StatusPillDomain = "default" | "settlement" | "ticket";

interface StatusMeta {
  variant: StatusPillVariant;
  label: string;
}

export const SETTLEMENT_STATUS_META: Record<string, StatusMeta> = {
  UNSETTLED: { variant: "neutral", label: "Chưa quyết toán" },
  DRAFT: { variant: "neutral", label: "Bản nháp" },
  CONFIRMED: { variant: "amber", label: "Đã chốt" },
  PAID: { variant: "success", label: "Đã chi trả" },
};

export const TICKET_STATUS_META: Record<string, StatusMeta> = {
  ACTIVE: { variant: "success", label: "Hiệu lực" },
  USED: { variant: "neutral", label: "Đã sử dụng" },
  REFUND_PENDING: { variant: "amber", label: "Chờ hoàn" },
  REFUNDED: { variant: "neutral", label: "Đã hoàn" },
  INVALIDATED: { variant: "red", label: "Vô hiệu" },
};

const STATUS_MAP: Record<string, StatusMeta> = {
  // Positive / live
  ACTIVE: { variant: "success", label: "Hoạt động" },
  PUBLISHED: { variant: "success", label: "Đã xuất bản" },
  APPROVED: { variant: "success", label: "Đã duyệt" },
  PAID: { variant: "success", label: "Đã thanh toán" },
  COMPLETED: { variant: "success", label: "Hoàn tất" },
  CAPTURED: { variant: "success", label: "Đã thu tiền" },
  SUCCEEDED: { variant: "success", label: "Thành công" },
  CONFIRMED: { variant: "success", label: "Đã xác nhận" },
  SUCCESS: { variant: "success", label: "Hợp lệ" },

  // Pending / in-progress
  PENDING: { variant: "amber", label: "Chờ xử lý" },
  PENDING_APPROVAL: { variant: "amber", label: "Chờ duyệt" },
  PENDING_PAYMENT: { variant: "amber", label: "Chờ thanh toán" },
  REQUESTED: { variant: "amber", label: "Đã yêu cầu" },
  PROCESSING: { variant: "amber", label: "Đang xử lý" },
  REFUND_PENDING: { variant: "amber", label: "Chờ hoàn tiền" },
  RESERVED: { variant: "amber", label: "Đang giữ" },
  RETRYABLE: { variant: "amber", label: "Thử lại" },
  NEEDS_RECONCILIATION: { variant: "amber", label: "Cần đối soát" },
  UNKNOWN: { variant: "amber", label: "Chờ xác minh" },

  // Negative / blocked
  REJECTED: { variant: "red", label: "Từ chối" },
  CANCELLED: { variant: "red", label: "Đã hủy" },
  DISABLED: { variant: "red", label: "Vô hiệu hóa" },
  FAILED: { variant: "red", label: "Thất bại" },
  EXPIRED: { variant: "red", label: "Hết hạn" },
  INVALIDATED: { variant: "red", label: "Đã vô hiệu" },

  // Neutral / terminal
  DRAFT: { variant: "neutral", label: "Bản nháp" },
  USED: { variant: "neutral", label: "Đã sử dụng" },
  REFUNDED: { variant: "neutral", label: "Đã hoàn tiền" },
  RELEASED: { variant: "neutral", label: "Đã giải phóng" },
  CONSUMED: { variant: "neutral", label: "Đã dùng" },
  ARCHIVED: { variant: "neutral", label: "Đã lưu trữ" },
};

const VARIANT_CLASS: Record<StatusPillVariant, string> = {
  success: "tc-pill tc-pill-success",
  amber: "tc-pill tc-pill-amber",
  red: "tc-pill tc-pill-red",
  neutral: "tc-pill",
};

export interface StatusPillProps {
  status: string;
  domain?: StatusPillDomain;
  label?: ReactNode;
  variant?: StatusPillVariant;
  className?: string;
}

export function StatusPill({
  status,
  domain = "default",
  label,
  variant,
  className,
}: StatusPillProps) {
  const key = status.toUpperCase();
  const domainMap =
    domain === "settlement"
      ? SETTLEMENT_STATUS_META
      : domain === "ticket"
        ? TICKET_STATUS_META
        : STATUS_MAP;
  const mapped = domainMap[key] ?? STATUS_MAP[key];
  const resolvedVariant = variant ?? mapped?.variant ?? "neutral";
  const resolvedLabel = label ?? mapped?.label ?? status;

  return (
    <span className={`${VARIANT_CLASS[resolvedVariant]}${className ? ` ${className}` : ""}`}>
      {resolvedLabel}
    </span>
  );
}
