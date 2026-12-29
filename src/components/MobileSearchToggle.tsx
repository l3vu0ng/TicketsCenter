"use client";

import { useEffect, useRef, useState } from "react";

export function MobileSearchToggle() {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);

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
            <form action="/" method="get" className="tc-search-bar w-100" role="search">
              <input
                ref={inputRef}
                type="search"
                name="keyword"
                className="form-control"
                placeholder="Tìm sự kiện, nghệ sĩ, địa điểm..."
                maxLength={100}
                aria-label="Tìm kiếm sự kiện"
              />
              <button type="submit" className="btn btn-tc-dark px-3 text-nowrap">
                Tìm
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
