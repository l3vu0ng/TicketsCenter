"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { formatVnd } from "@/lib/money";

export interface GlobalHoldBarProps {
  eventId: string;
  eventTitle: string;
  expiresAtIso: string;
  serverNowIso: string;
  totalQuantity: number;
  subtotalAmount: number;
}

function getRemainingSeconds(expiresAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
}

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function GlobalHoldBar({
  eventId,
  eventTitle,
  expiresAtIso,
  serverNowIso,
  totalQuantity,
  subtotalAmount,
}: GlobalHoldBarProps) {
  const pathname = usePathname();
  const expiresAtMs = new Date(expiresAtIso).getTime();
  const serverNowMs = new Date(serverNowIso).getTime();

  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    getRemainingSeconds(expiresAtMs, serverNowMs),
  );

  useEffect(() => {
    const clockOffsetMs = serverNowMs - Date.now();
    setRemainingSeconds(getRemainingSeconds(expiresAtMs, Date.now() + clockOffsetMs));

    const timer = window.setInterval(() => {
      const next = getRemainingSeconds(expiresAtMs, Date.now() + clockOffsetMs);
      setRemainingSeconds(next);
      if (next <= 0) {
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [expiresAtMs, serverNowMs]);

  // Hide where dedicated inline HoldCountdownBar is already shown or once expired
  if (
    remainingSeconds <= 0 ||
    pathname === "/checkout" ||
    pathname === `/events/${eventId}`
  ) {
    return null;
  }

  return (
    <div className="tc-global-hold-bar tc-no-print" role="region" aria-label="Nhắc nhở giữ chỗ">
      <div className="container d-flex flex-wrap align-items-center justify-content-between gap-2 py-2">
        <div className="d-flex flex-wrap align-items-center gap-2 min-w-0 small">
          <i className="fa-regular fa-clock text-danger" aria-hidden="true" />
          <span className="fw-bold text-uppercase">Đang giữ {totalQuantity} vé</span>
          <span className="tc-hold-timer-clock fs-6" role="timer">
            {formatCountdown(remainingSeconds)}
          </span>
          <span className="text-light opacity-75 text-truncate" style={{ maxWidth: 340 }}>
            {eventTitle} · {formatVnd(subtotalAmount)}
          </span>
        </div>
        <Link
          href="/checkout"
          prefetch={false}
          className="btn btn-tc-primary btn-sm px-3"
        >
          Tiếp tục thanh toán
        </Link>
      </div>
    </div>
  );
}
