"use client";

import Link from "next/link";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from "react";
import { logoutAction } from "@/features/auth/actions";
import type { SessionUser } from "@/lib/session";

interface UserMenuProps {
  user: SessionUser;
}

export function UserMenu({ user }: UserMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const isAdmin = user.platformRole === "ADMIN";
  const approvedMemberships = user.memberships.filter(
    (m) => m.active && m.organizationStatus === "APPROVED",
  );
  const hasManagerRole = approvedMemberships.some((m) => m.role === "MANAGER");
  const hasCheckInRole = approvedMemberships.some(
    (m) => m.role === "CHECK_IN_STAFF" || m.role === "MANAGER",
  );

  function getMenuItems(): HTMLElement[] {
    if (!menuRef.current) return [];
    return Array.from(menuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  }

  useEffect(() => {
    if (!open) return;

    const items = getMenuItems();
    items[0]?.focus();

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = getMenuItems();
    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    let nextIndex = -1;

    if (event.key === "ArrowDown") {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    } else if (event.key === "ArrowUp") {
      nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    }

    if (nextIndex >= 0) {
      event.preventDefault();
      items[nextIndex]?.focus();
    }
  }

  return (
    <div ref={containerRef} className="position-relative">
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-tc-outline px-3 d-inline-flex align-items-center gap-2"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <i className="fa-solid fa-circle-user text-danger" aria-hidden="true" />
        <span className="d-none d-sm-inline text-truncate" style={{ maxWidth: 140 }}>
          {user.name}
        </span>
        <i
          className={`fa-solid fa-chevron-${open ? "up" : "down"} small`}
          style={{ fontSize: "0.7rem" }}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          className="dropdown-menu show dropdown-menu-end position-absolute end-0 mt-1 p-0 border border-dark bg-white shadow-sm"
          style={{ minWidth: 250, zIndex: 1050 }}
          onKeyDown={handleMenuKeyDown}
        >
          <div className="px-3 py-2 border-bottom bg-light">
            <div className="fw-bold small text-truncate">{user.name}</div>
            <div className="text-secondary text-truncate" style={{ fontSize: "0.75rem" }}>
              {user.email}
            </div>
          </div>

          {isAdmin || hasManagerRole || hasCheckInRole ? (
            <div className="py-1 border-bottom">
              {isAdmin ? (
                <Link
                  href="/admin"
                  role="menuitem"
                  className="dropdown-item py-2 px-3 fw-bold text-danger d-flex align-items-center gap-2"
                  onClick={() => setOpen(false)}
                >
                  <i className="fa-solid fa-shield-halved" aria-hidden="true" />
                  <span>Quản trị hệ thống</span>
                </Link>
              ) : null}

              {hasManagerRole ? (
                <Link
                  href="/organizer"
                  role="menuitem"
                  className="dropdown-item py-2 px-3 fw-semibold text-danger d-flex align-items-center gap-2"
                  onClick={() => setOpen(false)}
                >
                  <i className="fa-solid fa-building" aria-hidden="true" />
                  <span>Quản lý tổ chức</span>
                </Link>
              ) : null}

              {hasCheckInRole ? (
                <Link
                  href="/check-in"
                  role="menuitem"
                  className="dropdown-item py-2 px-3 fw-semibold text-success d-flex align-items-center gap-2"
                  onClick={() => setOpen(false)}
                >
                  <i className="fa-solid fa-qrcode" aria-hidden="true" />
                  <span>Soát vé sự kiện</span>
                </Link>
              ) : null}
            </div>
          ) : null}

          <div className="py-1 border-bottom">
            <Link
              href="/me/profile"
              role="menuitem"
              className="dropdown-item py-2 px-3 d-flex align-items-center gap-2"
              onClick={() => setOpen(false)}
            >
              <i className="fa-solid fa-user text-secondary" aria-hidden="true" />
              <span>Hồ sơ cá nhân</span>
            </Link>
            <Link
              href="/me/orders"
              role="menuitem"
              className="dropdown-item py-2 px-3 d-flex align-items-center gap-2"
              onClick={() => setOpen(false)}
            >
              <i className="fa-solid fa-receipt text-secondary" aria-hidden="true" />
              <span>Đơn hàng của tôi</span>
            </Link>
            <Link
              href="/me/tickets"
              role="menuitem"
              className="dropdown-item py-2 px-3 d-flex align-items-center gap-2"
              onClick={() => setOpen(false)}
            >
              <i className="fa-solid fa-ticket text-secondary" aria-hidden="true" />
              <span>Vé của tôi</span>
            </Link>
            <Link
              href="/me/refunds"
              role="menuitem"
              className="dropdown-item py-2 px-3 d-flex align-items-center gap-2"
              onClick={() => setOpen(false)}
            >
              <i className="fa-solid fa-rotate-left text-secondary" aria-hidden="true" />
              <span>Hoàn vé</span>
            </Link>
            <Link
              href="/organizer-request"
              role="menuitem"
              className="dropdown-item py-2 px-3 d-flex align-items-center gap-2"
              onClick={() => setOpen(false)}
            >
              <i className="fa-solid fa-handshake text-secondary" aria-hidden="true" />
              <span>Đăng ký mở ban tổ chức</span>
            </Link>
          </div>

          <div className="py-1">
            <form action={logoutAction}>
              <button
                type="submit"
                role="menuitem"
                className="dropdown-item py-2 px-3 text-danger fw-semibold d-flex align-items-center gap-2 w-100 border-0 bg-transparent text-start"
              >
                <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
                <span>Đăng xuất</span>
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
