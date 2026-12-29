"use client";

import { useState } from "react";
import { logoutAction } from "@/features/auth/actions";

export interface LogoutButtonProps {
  redirectTo?: "/" | "/login";
  variant?: "menu-item" | "header-dark";
  className?: string;
}

export function LogoutButton({
  redirectTo = "/",
  variant = "header-dark",
  className,
}: LogoutButtonProps) {
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logoutAction();
    } catch {
      // Proceed to full guest navigation regardless of transport error
    } finally {
      window.location.assign(redirectTo);
    }
  }

  if (variant === "menu-item") {
    return (
      <button
        type="button"
        role="menuitem"
        disabled={signingOut}
        onClick={handleLogout}
        className={
          className ??
          "dropdown-item py-2 px-3 text-danger fw-semibold d-flex align-items-center gap-2 w-100 border-0 bg-transparent text-start"
        }
      >
        <i
          className={`fa-solid ${signingOut ? "fa-circle-notch fa-spin" : "fa-right-from-bracket"}`}
          aria-hidden="true"
        />
        <span>{signingOut ? "Đang đăng xuất..." : "Đăng xuất"}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={signingOut}
      onClick={handleLogout}
      className={className ?? "btn btn-tc-dark px-3"}
      title="Đăng xuất"
    >
      <i
        className={`fa-solid ${signingOut ? "fa-circle-notch fa-spin" : "fa-right-from-bracket"}`}
        aria-hidden="true"
      />
      <span className="d-none d-sm-inline">
        {signingOut ? "Đang thoát..." : "Đăng xuất"}
      </span>
    </button>
  );
}
