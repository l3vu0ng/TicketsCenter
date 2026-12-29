"use client";

import type { ReactNode } from "react";
import { EditorialModal } from "@/components/EditorialModal";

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
  return (
    <EditorialModal
      open={open}
      title={title}
      variant={variant}
      busy={loading}
      onClose={onClose}
    >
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
    </EditorialModal>
  );
}
