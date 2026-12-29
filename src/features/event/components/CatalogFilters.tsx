"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type {
  CatalogPriceRange,
  CatalogSort,
  CatalogTimeRange,
} from "../catalog-queries";
import type { EventCategoryOption } from "../queries";

interface CatalogFiltersProps {
  categories: EventCategoryOption[];
  keyword: string;
  category: string;
  sort: CatalogSort;
  timeRange: CatalogTimeRange;
  priceRange: CatalogPriceRange;
  total: number;
}

const SORT_OPTIONS: Array<{ value: CatalogSort; label: string }> = [
  { value: "soonest", label: "Sắp diễn ra" },
  { value: "price_asc", label: "Giá thấp đến cao" },
  { value: "price_desc", label: "Giá cao đến thấp" },
  { value: "newest", label: "Mới nhất" },
];

const TIME_OPTIONS: Array<{ value: CatalogTimeRange; label: string }> = [
  { value: "all", label: "Mọi thời gian" },
  { value: "this_week", label: "7 ngày tới" },
  { value: "this_month", label: "30 ngày tới" },
];

const PRICE_OPTIONS: Array<{ value: CatalogPriceRange; label: string }> = [
  { value: "all", label: "Mọi mức giá" },
  { value: "under_500k", label: "Dưới 500.000 đ" },
  { value: "500k_1500k", label: "500.000 – 1.500.000 đ" },
  { value: "over_1500k", label: "Trên 1.500.000 đ" },
];

export function buildCatalogUrl(params: {
  keyword?: string;
  category?: string;
  sort?: CatalogSort;
  timeRange?: CatalogTimeRange;
  priceRange?: CatalogPriceRange;
  page?: number;
}): string {
  const qs = new URLSearchParams();
  if (params.keyword) qs.set("keyword", params.keyword);
  if (params.category) qs.set("category", params.category);
  if (params.sort && params.sort !== "soonest") qs.set("sort", params.sort);
  if (params.timeRange && params.timeRange !== "all") qs.set("timeRange", params.timeRange);
  if (params.priceRange && params.priceRange !== "all") qs.set("priceRange", params.priceRange);
  if (params.page && params.page > 1) qs.set("page", String(params.page));
  const query = qs.toString();
  return query ? `/?${query}` : "/";
}

export function CatalogFilters({
  categories,
  keyword,
  category,
  sort,
  timeRange,
  priceRange,
  total,
}: CatalogFiltersProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const navigateWith = (overrides: {
    sort?: CatalogSort;
    timeRange?: CatalogTimeRange;
    priceRange?: CatalogPriceRange;
  }) => {
    startTransition(() => {
      router.push(
        buildCatalogUrl({
          keyword,
          category,
          sort: overrides.sort ?? sort,
          timeRange: overrides.timeRange ?? timeRange,
          priceRange: overrides.priceRange ?? priceRange,
          page: 1,
        }),
      );
    });
  };

  const hasAnyFilter =
    keyword.length > 0 ||
    category.length > 0 ||
    timeRange !== "all" ||
    priceRange !== "all" ||
    sort !== "soonest";

  return (
    <div className="mb-4">
      {/* Category pill bar */}
      <nav className="tc-category-bar mb-3" aria-label="Danh mục sự kiện">
        <Link
          href={buildCatalogUrl({ keyword, category: "", sort, timeRange, priceRange, page: 1 })}
          className={`tc-category-tab${category === "" ? " is-active" : ""}`}
          aria-current={category === "" ? "page" : undefined}
        >
          Tất cả
        </Link>
        {categories.map((cat) => {
          const isActive = category === cat.slug;
          return (
            <Link
              key={cat.id}
              href={buildCatalogUrl({
                keyword,
                category: cat.slug,
                sort,
                timeRange,
                priceRange,
                page: 1,
              })}
              className={`tc-category-tab${isActive ? " is-active" : ""}`}
              aria-current={isActive ? "page" : undefined}
            >
              {cat.name}
            </Link>
          );
        })}
      </nav>

      {/* Toolbar: result count + active filter chips + time/price/sort selects */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 py-2 border-top border-bottom">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <span className="small text-secondary tc-tabular" role="status" aria-live="polite">
            <strong className="text-dark">{total}</strong> sự kiện phù hợp
          </span>

          {keyword ? (
            <span className="tc-pill d-inline-flex align-items-center gap-1 py-0 pe-0">
              <span>Từ khóa: &ldquo;{keyword}&rdquo;</span>
              <Link
                href={buildCatalogUrl({
                  keyword: "",
                  category,
                  sort,
                  timeRange,
                  priceRange,
                  page: 1,
                })}
                className="text-dark text-decoration-none fw-bold d-inline-flex align-items-center justify-content-center px-2"
                style={{ minHeight: 36, minWidth: 36 }}
                aria-label="Xóa từ khóa tìm kiếm"
              >
                ×
              </Link>
            </span>
          ) : null}

          {hasAnyFilter ? (
            <Link
              href="/"
              className="btn btn-tc-outline btn-sm px-2 d-inline-flex align-items-center gap-1"
            >
              <i className="fa-solid fa-rotate-left" aria-hidden="true" />
              <span>Xóa bộ lọc</span>
            </Link>
          ) : null}
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
          <select
            id="catalog-time"
            name="timeRange"
            aria-label="Lọc theo thời gian"
            className="form-select"
            style={{ width: "auto", minWidth: 152 }}
            value={timeRange}
            disabled={isPending}
            onChange={(e) => navigateWith({ timeRange: e.target.value as CatalogTimeRange })}
          >
            {TIME_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            id="catalog-price"
            name="priceRange"
            aria-label="Lọc theo mức giá"
            className="form-select"
            style={{ width: "auto", minWidth: 175 }}
            value={priceRange}
            disabled={isPending}
            onChange={(e) => navigateWith({ priceRange: e.target.value as CatalogPriceRange })}
          >
            {PRICE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            id="catalog-sort"
            name="sort"
            aria-label="Sắp xếp sự kiện"
            className="form-select"
            style={{ width: "auto", minWidth: 165 }}
            value={sort}
            disabled={isPending}
            aria-busy={isPending}
            onChange={(e) => navigateWith({ sort: e.target.value as CatalogSort })}
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {isPending ? (
            <span
              className="small text-secondary d-inline-flex align-items-center"
              role="status"
              aria-live="polite"
            >
              <i className="fa-solid fa-circle-notch fa-spin" aria-hidden="true" />
              <span className="visually-hidden">Đang lọc danh sách sự kiện…</span>
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
