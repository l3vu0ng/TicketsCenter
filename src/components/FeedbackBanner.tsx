import type { CSSProperties, ReactNode } from "react";

export type FeedbackBannerVariant = "success" | "danger" | "warning";

export interface FeedbackBannerProps {
  variant: FeedbackBannerVariant;
  message: ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_STYLES: Record<
  FeedbackBannerVariant,
  { style: CSSProperties; icon: string }
> = {
  success: {
    style: {
      backgroundColor: "var(--status-success-bg)",
      color: "var(--status-success-fg)",
      border: "1px solid var(--status-success-bd)",
      borderRadius: 0,
    },
    icon: "fa-circle-check",
  },
  danger: {
    style: {
      backgroundColor: "var(--status-red-bg)",
      color: "var(--status-red-fg)",
      border: "1px solid var(--status-red-bd)",
      borderRadius: 0,
    },
    icon: "fa-circle-exclamation",
  },
  warning: {
    style: {
      backgroundColor: "var(--status-amber-bg)",
      color: "var(--status-amber-fg)",
      border: "1px solid var(--status-amber-bd)",
      borderRadius: 0,
    },
    icon: "fa-triangle-exclamation",
  },
};

export function FeedbackBanner({
  variant,
  message,
  onDismiss,
  className,
}: FeedbackBannerProps) {
  const { style, icon } = VARIANT_STYLES[variant];
  const isSuccess = variant === "success";

  return (
    <div
      role={isSuccess ? "status" : "alert"}
      aria-live={isSuccess ? "polite" : "assertive"}
      className={`tc-feedback-banner d-flex align-items-start justify-content-between gap-2 px-3 ${onDismiss ? "py-1" : "py-3"}${className ? ` ${className}` : ""}`}
      style={style}
    >
      <div className={`d-flex align-items-start gap-2 small${onDismiss ? " py-2" : ""}`}>
        <i className={`fa-solid ${icon} mt-1 flex-shrink-0`} aria-hidden="true" />
        <div className="fw-medium">{message}</div>
      </div>
      {onDismiss ? (
        <button
          type="button"
          className="btn btn-sm border-0 p-0 d-inline-flex align-items-center justify-content-center flex-shrink-0"
          style={{
            width: 44,
            height: 44,
            minWidth: 44,
            minHeight: 44,
            color: "inherit",
            background: "transparent",
          }}
          aria-label="Đóng thông báo"
          onClick={onDismiss}
        >
          <i className="fa-solid fa-xmark fs-6" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
