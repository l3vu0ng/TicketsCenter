import { describe, expect, it } from "vitest";
import {
  classifySaleBadge,
  escapeLikePattern,
  parseCatalogSearchParams,
} from "../catalog-queries";

describe("parseCatalogSearchParams", () => {
  it("returns sensible defaults when input is empty or undefined", () => {
    expect(parseCatalogSearchParams(undefined)).toEqual({
      keyword: "",
      category: "",
      sort: "soonest",
      timeRange: "all",
      priceRange: "all",
      page: 1,
      pageSize: 9,
    });
    expect(parseCatalogSearchParams({})).toEqual({
      keyword: "",
      category: "",
      sort: "soonest",
      timeRange: "all",
      priceRange: "all",
      page: 1,
      pageSize: 9,
    });
  });

  it("validates timeRange and priceRange with safe fallbacks", () => {
    expect(
      parseCatalogSearchParams({ timeRange: "this_week", priceRange: "under_500k" }),
    ).toMatchObject({ timeRange: "this_week", priceRange: "under_500k" });
    expect(
      parseCatalogSearchParams({ timeRange: "invalid", priceRange: "drop" }),
    ).toMatchObject({ timeRange: "all", priceRange: "all" });
  });

  it("trims and truncates keyword to 100 characters", () => {
    const longKeyword = `   ${"a".repeat(120)}   `;
    const parsed = parseCatalogSearchParams({ keyword: longKeyword });
    expect(parsed.keyword).toHaveLength(100);
    expect(parsed.keyword).toBe("a".repeat(100));
  });

  it("accepts valid sort options and falls back to soonest on invalid values", () => {
    expect(parseCatalogSearchParams({ sort: "soonest" }).sort).toBe("soonest");
    expect(parseCatalogSearchParams({ sort: "price_asc" }).sort).toBe("price_asc");
    expect(parseCatalogSearchParams({ sort: "price_desc" }).sort).toBe("price_desc");
    expect(parseCatalogSearchParams({ sort: "newest" }).sort).toBe("newest");
    expect(parseCatalogSearchParams({ sort: "DROP TABLE events" }).sort).toBe("soonest");
    expect(parseCatalogSearchParams({ sort: "" }).sort).toBe("soonest");
  });

  it("clamps negative, zero, and NaN page numbers to 1", () => {
    expect(parseCatalogSearchParams({ page: "-5" }).page).toBe(1);
    expect(parseCatalogSearchParams({ page: "0" }).page).toBe(1);
    expect(parseCatalogSearchParams({ page: "abc" }).page).toBe(1);
    expect(parseCatalogSearchParams({ page: "3" }).page).toBe(3);
  });

  it("clamps pageSize between 1 and 24 with default 9", () => {
    expect(parseCatalogSearchParams({ pageSize: "12" }).pageSize).toBe(12);
    expect(parseCatalogSearchParams({ pageSize: "100" }).pageSize).toBe(24);
    expect(parseCatalogSearchParams({ pageSize: "0" }).pageSize).toBe(9);
    expect(parseCatalogSearchParams({ pageSize: "-2" }).pageSize).toBe(9);
    expect(parseCatalogSearchParams({ pageSize: "nan" }).pageSize).toBe(9);
  });

  it("handles array searchParams by taking the first value and normalizes category slug", () => {
    const parsed = parseCatalogSearchParams({
      keyword: ["  rock  ", "jazz"],
      category: ["  Am-Nhac  ", "the-thao"],
      sort: ["price_asc", "newest"],
      page: ["2", "5"],
    });
    expect(parsed.keyword).toBe("rock");
    expect(parsed.category).toBe("am-nhac");
    expect(parsed.sort).toBe("price_asc");
    expect(parsed.page).toBe(2);
  });
});

describe("escapeLikePattern", () => {
  it("escapes SQL LIKE wildcards %, _, and backslash", () => {
    expect(escapeLikePattern("50% off_now\\test")).toBe("50\\% off\\_now\\\\test");
    expect(escapeLikePattern("normal text")).toBe("normal text");
    expect(escapeLikePattern("%%%___\\\\")).toBe("\\%\\%\\%\\_\\_\\_\\\\\\\\");
  });
});

describe("classifySaleBadge", () => {
  const saleStart = new Date("2026-06-01T10:00:00Z");
  const saleEnd = new Date("2026-06-10T10:00:00Z");

  it("returns UPCOMING_SALE before saleStart", () => {
    expect(classifySaleBadge(saleStart, saleEnd, new Date("2026-05-31T23:59:59Z"))).toBe(
      "UPCOMING_SALE",
    );
  });

  it("returns ON_SALE during [saleStart, saleEnd]", () => {
    expect(classifySaleBadge(saleStart, saleEnd, new Date("2026-06-01T10:00:00Z"))).toBe("ON_SALE");
    expect(classifySaleBadge(saleStart, saleEnd, new Date("2026-06-05T12:00:00Z"))).toBe("ON_SALE");
    expect(classifySaleBadge(saleStart, saleEnd, new Date("2026-06-10T10:00:00Z"))).toBe("ON_SALE");
  });

  it("returns SALE_ENDED after saleEnd", () => {
    expect(classifySaleBadge(saleStart, saleEnd, new Date("2026-06-10T10:00:01Z"))).toBe(
      "SALE_ENDED",
    );
  });
});
