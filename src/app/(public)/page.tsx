import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import {
  type CatalogPriceRange,
  type CatalogSort,
  type CatalogTimeRange,
  listPublicCatalogEvents,
  parseCatalogSearchParams,
  type RawCatalogSearchParams,
} from "@/features/event/catalog-queries";
import { CatalogFilters } from "@/features/event/components/CatalogFilters";
import { EventCard } from "@/features/event/components/EventCard";
import { HeroCarousel, type HeroSlideItem } from "@/features/event/components/HeroCarousel";

export const dynamic = "force-dynamic";

function buildPageHref(params: {
  keyword: string;
  category: string;
  sort: CatalogSort;
  timeRange: CatalogTimeRange;
  priceRange: CatalogPriceRange;
  page: number;
}): string {
  const qs = new URLSearchParams();
  if (params.keyword) qs.set("keyword", params.keyword);
  if (params.category) qs.set("category", params.category);
  if (params.sort !== "soonest") qs.set("sort", params.sort);
  if (params.timeRange !== "all") qs.set("timeRange", params.timeRange);
  if (params.priceRange !== "all") qs.set("priceRange", params.priceRange);
  if (params.page > 1) qs.set("page", String(params.page));
  const query = qs.toString();
  return query ? `/?${query}` : "/";
}

interface HomePageProps {
  searchParams: Promise<RawCatalogSearchParams>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const resolvedSearchParams = await searchParams;
  const params = parseCatalogSearchParams(resolvedSearchParams);

  let catalog: Awaited<ReturnType<typeof listPublicCatalogEvents>> | null = null;
  let loadError = false;

  try {
    catalog = await listPublicCatalogEvents(params);
  } catch {
    loadError = true;
  }

  const showHero =
    catalog !== null &&
    params.keyword.length === 0 &&
    params.category.length === 0 &&
    params.timeRange === "all" &&
    params.priceRange === "all" &&
    catalog.page === 1 &&
    catalog.featured.length > 0;

  const heroSlides: HeroSlideItem[] = showHero
    ? catalog!.featured.map((ev) => ({
        id: ev.id,
        title: ev.title,
        venueName: ev.venueName,
        coverImageUrl: ev.coverImageUrl,
        categoryName: ev.categoryName,
        startTime: ev.startTime.toISOString(),
        minPrice: ev.minPrice,
        saleBadge: ev.saleBadge,
      }))
    : [];

  const hasActiveFilter =
    params.keyword.length > 0 ||
    params.category.length > 0 ||
    params.timeRange !== "all" ||
    params.priceRange !== "all";

  return (
    <section className="container py-4">
      {loadError || !catalog ? (
        <>
          <h1 className="tc-section-title mb-4">Khám phá sự kiện</h1>
          <div className="tc-panel tc-panel-accent" role="alert">
            <h2 className="h5 fw-bold mb-2">Không thể tải danh sách sự kiện</h2>
            <p className="text-secondary mb-3">
              Hệ thống tạm thời gặp sự cố kết nối dữ liệu. Vui lòng thử tải lại trang sau ít phút.
            </p>
            <Link href="/" className="btn btn-tc-outline px-4 d-inline-flex align-items-center">
              Thử tải lại
            </Link>
          </div>
        </>
      ) : (
        <>
          {showHero && <HeroCarousel items={heroSlides} />}

          <h1 className="tc-section-title mb-4">Khám phá sự kiện</h1>

          <CatalogFilters
            categories={catalog.categories}
            keyword={params.keyword}
            category={params.category}
            sort={params.sort}
            timeRange={params.timeRange}
            priceRange={params.priceRange}
            total={catalog.total}
          />

          {catalog.items.length === 0 ? (
            <div className="tc-panel text-center py-5">
              <i
                className="fa-regular fa-calendar-xmark fa-2x text-secondary mb-3"
                aria-hidden="true"
              />
              <h2 className="h5 fw-bold mb-2">Không tìm thấy sự kiện nào</h2>
              <p className="text-secondary mb-4">
                {hasActiveFilter
                  ? "Không có sự kiện công khai nào khớp với bộ lọc hoặc từ khóa hiện tại."
                  : "Hiện chưa có sự kiện nào đang mở công khai. Vui lòng quay lại sau."}
              </p>
              {hasActiveFilter && (
                <Link
                  href="/"
                  className="btn btn-tc-dark px-4 d-inline-flex align-items-center"
                >
                  Đặt lại bộ lọc
                </Link>
              )}
            </div>
          ) : (
            <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-4">
              {catalog.items.map((event) => (
                <div key={event.id} className="col">
                  <EventCard event={event} />
                </div>
              ))}
            </div>
          )}

          <Pagination
            currentPage={catalog.page}
            totalPages={catalog.totalPages}
            buildHref={(targetPage) =>
              buildPageHref({
                keyword: params.keyword,
                category: params.category,
                sort: params.sort,
                timeRange: params.timeRange,
                priceRange: params.priceRange,
                page: targetPage,
              })
            }
            className="mt-5"
          />
        </>
      )}
    </section>
  );
}
