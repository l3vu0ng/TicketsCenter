import Link from "next/link";

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  buildHref?: (page: number) => string;
  onPageChange?: (page: number) => void;
  className?: string;
}

function getVisiblePages(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }

  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);

  return pages;
}

export function Pagination({
  currentPage,
  totalPages,
  buildHref,
  onPageChange,
  className,
}: PaginationProps) {
  if (totalPages <= 1) return null;

  const safeCurrent = Math.min(Math.max(1, currentPage), totalPages);
  const pages = getVisiblePages(safeCurrent, totalPages);

  const renderControl = (
    key: string,
    label: string,
    targetPage: number,
    disabled: boolean,
    active = false,
    ariaLabel?: string,
  ) => {
    const baseClass = `btn d-inline-flex align-items-center justify-content-center tc-tabular ${
      active ? "btn-tc-dark" : "btn-tc-outline"
    }`;
    const style = { minWidth: 44, minHeight: 44, borderRadius: 0 };

    if (disabled || active) {
      return (
        <button
          key={key}
          type="button"
          className={baseClass}
          style={style}
          disabled={disabled}
          aria-current={active ? "page" : undefined}
          aria-label={ariaLabel}
        >
          {label}
        </button>
      );
    }

    if (buildHref) {
      return (
        <Link
          key={key}
          href={buildHref(targetPage)}
          className={baseClass}
          style={style}
          aria-label={ariaLabel}
        >
          {label}
        </Link>
      );
    }

    return (
      <button
        key={key}
        type="button"
        className={baseClass}
        style={style}
        aria-label={ariaLabel}
        onClick={() => onPageChange?.(targetPage)}
      >
        {label}
      </button>
    );
  };

  return (
    <nav
      aria-label="Phân trang"
      className={`d-flex flex-wrap align-items-center justify-content-center gap-2${className ? ` ${className}` : ""}`}
    >
      {renderControl("prev", "←", safeCurrent - 1, safeCurrent <= 1, false, "Trang trước")}

      {pages.map((item, idx) =>
        item === "ellipsis" ? (
          <span
            key={`ellipsis-${idx}`}
            className="d-inline-flex align-items-center justify-content-center text-secondary px-1"
            style={{ minHeight: 44 }}
            aria-hidden="true"
          >
            …
          </span>
        ) : (
          renderControl(
            `page-${item}`,
            String(item),
            item,
            false,
            item === safeCurrent,
            `Trang ${item}`,
          )
        ),
      )}

      {renderControl("next", "→", safeCurrent + 1, safeCurrent >= totalPages, false, "Trang sau")}
    </nav>
  );
}
