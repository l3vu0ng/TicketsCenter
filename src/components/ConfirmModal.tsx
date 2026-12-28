"use client";

import { useEffect, useId, type ReactNode } from "react";

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "dark";
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
  children?: ReactNode;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Xác nhận",
  cancelLabel = "Hủy",
  variant = "danger",
  loading = false,
  onConfirm,
  onClose,
  children,
}: ConfirmModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, loading, onClose]);

  if (!open) return null;

  return (
    <div
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{ backgroundColor: "rgba(17, 17, 17, 0.65)", zIndex: 1060 }}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loading) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border border-dark w-100"
        style={{
          maxWidth: 480,
          borderRadius: 0,
          borderTop: "3px solid var(--primary)",
        }}
      >
        <div className="d-flex align-items-center justify-content-between px-4 py-3 border-bottom">
          <h2 id={titleId} className="h5 mb-0 fw-bold">
            {title}
          </h2>
          <button
            type="button"
            className="btn btn-sm border-0 p-0 d-inline-flex align-items-center justify-content-center"
            style={{ width: 44, height: 44, minHeight: 44 }}
            aria-label="Đóng"
            disabled={loading}
            onClick={onClose}
          >
            <i className="fa-solid fa-xmark fs-5" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 py-3">
          {description ? <div className="text-secondary mb-2">{description}</div> : null}
          {children}
        </div>

        <div className="d-flex justify-content-end gap-2 px-4 py-3 border-top bg-light">
          <button
            type="button"
            className="btn btn-tc-outline px-4"
            disabled={loading}
            onClick={onClose}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn px-4 ${variant === "danger" ? "btn-tc-primary" : "btn-tc-dark"}`}
            disabled={loading}
            onClick={() => void onConfirm()}
          >
            {loading ? "Đang xử lý..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
