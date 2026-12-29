"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export interface EditorialModalProps {
  open: boolean;
  title: string;
  variant?: "danger" | "dark";
  busy?: boolean;
  maxWidth?: number;
  scrollable?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute("aria-hidden") !== "true" && el.offsetParent !== null,
  );
}

export function EditorialModal({
  open,
  title,
  variant = "danger",
  busy = false,
  maxWidth = 480,
  scrollable = false,
  onClose,
  children,
}: EditorialModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const dialogEl = dialogRef.current;
    if (dialogEl) {
      dialogEl.focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!busyRef.current) {
          event.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = getFocusableElements(dialogRef.current);
      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement as HTMLElement | null;

      if (!active || !dialogRef.current.contains(active) || active === dialogRef.current) {
        event.preventDefault();
        if (event.shiftKey) {
          last.focus();
        } else {
          first.focus();
        }
        return;
      }

      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      const returnTarget = previousFocusRef.current;
      previousFocusRef.current = null;
      if (returnTarget && returnTarget.isConnected) {
        returnTarget.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="tc-modal-backdrop position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{ backgroundColor: "rgba(17, 17, 17, 0.65)", zIndex: 1060 }}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`tc-modal-dialog bg-white border border-dark w-100${scrollable ? " overflow-auto" : ""}`}
        style={{
          maxWidth,
          maxHeight: scrollable ? "92vh" : undefined,
          borderRadius: 0,
          borderTop: variant === "danger" ? "3px solid var(--primary)" : "3px solid var(--black)",
        }}
      >
        <div className="d-flex align-items-center justify-content-between px-4 py-3 border-bottom">
          <h2 id={titleId} className="h5 mb-0 fw-bold">
            {title}
          </h2>
          <button
            type="button"
            className="btn btn-sm border-0 p-0 d-inline-flex align-items-center justify-content-center flex-shrink-0"
            style={{ width: 44, height: 44, minWidth: 44, minHeight: 44 }}
            aria-label="Đóng hộp thoại"
            disabled={busy}
            onClick={onClose}
          >
            <i className="fa-solid fa-xmark fs-5" aria-hidden="true" />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}
