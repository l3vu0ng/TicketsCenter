"use client";

import { useEffect, useRef, useState } from "react";
import type { EventSearchSuggestion } from "@/features/event/search-suggest";
import { LiveSearchBar } from "./LiveSearchBar";

export interface MobileSearchToggleProps {
  initialHotSuggestions: EventSearchSuggestion[];
}

export function MobileSearchToggle({ initialHotSuggestions }: MobileSearchToggleProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <div className="d-md-none">
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-tc-outline tc-mobile-search-btn"
        aria-expanded={open}
        aria-controls="mobile-header-search"
        aria-label={open ? "Đóng tìm kiếm sự kiện" : "Mở tìm kiếm sự kiện"}
        onClick={() => setOpen((prev) => !prev)}
      >
        <i className={`fa-solid ${open ? "fa-xmark" : "fa-magnifying-glass"}`} aria-hidden="true" />
      </button>

      {open ? (
        <div
          id="mobile-header-search"
          className="tc-mobile-search-panel position-absolute start-0 end-0 top-100 shadow-sm"
          style={{ zIndex: 1029 }}
        >
          <div className="container">
            <LiveSearchBar
              initialHotSuggestions={initialHotSuggestions}
              compactButton
              autoFocus
              onNavigate={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
