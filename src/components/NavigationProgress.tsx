"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const activeRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  function clearTimers() {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }

  function finish() {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimers();
    setProgress(1);
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 180);
    timersRef.current.push(hideTimer);
  }

  function start() {
    clearTimers();
    activeRef.current = true;
    setVisible(true);
    setProgress(0.22);

    timersRef.current.push(
      window.setTimeout(() => {
        if (activeRef.current) setProgress(0.58);
      }, 120),
    );
    timersRef.current.push(
      window.setTimeout(() => {
        if (activeRef.current) setProgress(0.84);
      }, 420),
    );
    timersRef.current.push(
      window.setTimeout(() => {
        finish();
      }, 6500),
    );
  }

  // Complete progress bar whenever Next.js commits a new URL
  const routeKey = `${pathname}?${searchParams.toString()}`;
  useEffect(() => {
    finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
        return;
      }

      try {
        const nextUrl = new URL(anchor.href, window.location.href);
        if (nextUrl.origin !== window.location.origin) return;
        const currentUrl = new URL(window.location.href);
        if (nextUrl.pathname === currentUrl.pathname && nextUrl.search === currentUrl.search) {
          return;
        }
        start();
      } catch {
        // Ignore malformed href
      }
    }

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible) return null;

  return (
    <div
      className="tc-nav-progress tc-no-print"
      role="progressbar"
      aria-label="Đang chuyển trang"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      style={{
        transform: `scaleX(${progress})`,
        opacity: progress >= 1 ? 0 : 1,
      }}
    />
  );
}
