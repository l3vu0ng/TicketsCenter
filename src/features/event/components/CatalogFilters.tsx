"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CatalogSort } from "../catalog-queries";
import type { EventCategoryOption } from "../queries";

interface CatalogFiltersProps {
  categories: EventCategoryOption[];
  keyword: string;
  category: string;
  sort: CatalogSort;
  total: number;
}

const SORT_OPTIONS: Array<{ value: CatalogSort; label: string }> = [
  { value: "soonest", label: "Sắp diễn ra" },
  { value: "price_asc", label: "Giá thấp đến cao" },
  { value: "price_desc", label: "Giá cao đến thấp" },
  { value: "newest", label: "Mới nhất" },
];

export function buildCatalogUrl(params: {
  keyword?: string;
  category?: string;
  sort?: CatalogSort;
  page?: number;
}): string {
  const qs = new URLSearchParams();
  if (params.keyword) qs.set("keyword", params.keyword);
  if (params.category) qs.set("category", params.category);
  if (params.sort && params.sort !== "soonest") qs.set("sort", params.sort);
  if (params.page && params.page > 1) qs.set("page", String(params.page));
  const query = qs.toString();
  return query ? `/?${query}` : "/";
}

export function CatalogFilters({
  categories,
  keyword,
  category,
  sort,
  total,
}: CatalogFiltersProps) {
  const router = useRouter();

  const handleSortChange = (nextSort: string) => {
    router.push(
      buildCatalogUrl({
        keyword,
        category,
        sort: nextSort as CatalogSort,
        page: 1,
      }),
    );
  };

  return (
    <div className="mb-4">
      {/* Mobile search bar (PublicHeader hides search on < md) */}
      <form
        action="/"
        method="get"
        className="tc-search-bar d-flex d-md-none mb-3"
        role="search"
        aria-label="Tìm kiếm sự kiện trên di động"
      >
        {category && <input type="hidden" name="category" value={category} />}
        {sort !== "soonest" && <input type="hidden" name="sort" value={sort} />}
        <input
          key={keyword}
          type="search"
          name="keyword"
          defaultValue={keyword}
          className="form-control"
          placeholder="Tìm sự kiện, nghệ sĩ, địa điểm..."
          maxLength={100}
          aria-label="Từ khóa tìm kiếm"
        />
        <button type="submit" className="btn btn-tc-dark px-3">
          Tìm
        </button>
      </form>

      {/* Category pill bar */}
      <nav className="tc-category-bar mb-3" aria-label="Danh mục sự kiện">
        <Link
          href={buildCatalogUrl({ keyword, category: "", sort, page: 1 })}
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
              href={buildCatalogUrl({ keyword, category: cat.slug, sort, page: 1 })}
              className={`tc-category-tab${isActive ? " is-active" : ""}`}
              aria-current={isActive ? "page" : undefined}
            >
              {cat.name}
            </Link>
          );
        })}
      </nav>

      {/* Toolbar: result count + active keyword chip + sort select */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 py-2 border-top border-bottom">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <span className="small text-secondary tc-tabular" role="status" aria-live="polite">
            <strong className="text-dark">{total}</strong> sự kiện phù hợp
          </span>

          {keyword && (
            <span className="tc-pill d-inline-flex align-items-center gap-1 py-0 pe-0">
              <span>Từ khóa: &ldquo;{keyword}&rdquo;</span>
              <Link
                href={buildCatalogUrl({ keyword: "", category, sort, page: 1 })}
                className="text-dark text-decoration-none fw-bold d-inline-flex align-items-center justify-content-center px-2"
                style={{ minHeight: 44, minWidth: 44 }}
                aria-label="Xóa từ khóa tìm kiếm"
              >
                ×
              </Link>
            </span>
          )}
        </div>

        <div className="d-flex align-items-center gap-2">
          <label htmlFor="catalog-sort" className="small fw-semibold text-secondary mb-0 text-nowrap">
            Sắp xếp
          </label>
          <select
            id="catalog-sort"
            name="sort"
            className="form-select"
            style={{ width: "auto", minWidth: 190 }}
            value={sort}
            onChange={(e) => handleSortChange(e.target.value)}
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
