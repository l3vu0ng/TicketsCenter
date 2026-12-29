import { describe, expect, it } from "vitest";
import {
  computeEventHotScore,
  normalizeVietnamese,
  rankEventSuggestions,
  type SearchableEventCandidate,
} from "../text-search";

describe("normalizeVietnamese", () => {
  it("strips Vietnamese diacritics and converts đ/Đ to d", () => {
    expect(normalizeVietnamese("Sân Khấu Xóm Kịch: Loạn Triều")).toBe(
      "san khau xom kich: loan trieu",
    );
    expect(normalizeVietnamese("Đêm Nhạc Hà Nội — Đỉnh Cao")).toBe("dem nhac ha noi — dinh cao");
  });
});

describe("computeEventHotScore", () => {
  it("ranks events with more sold tickets and higher fill rate higher", () => {
    const busy = computeEventHotScore({
      soldCount: 80,
      capacity: 100,
      isOnSale: true,
      isUpcomingSale: false,
      daysUntilStart: 5,
    });
    const quiet = computeEventHotScore({
      soldCount: 2,
      capacity: 100,
      isOnSale: true,
      isUpcomingSale: false,
      daysUntilStart: 20,
    });
    expect(busy).toBeGreaterThan(quiet);
  });
});

describe("rankEventSuggestions", () => {
  const sample: SearchableEventCandidate[] = [
    {
      id: "ev-1",
      title: "Đêm Nhạc Trịnh Công Sơn",
      venueName: "Nhà Hát Lớn Hà Nội",
      venueAddress: "1 Tràng Tiền, Hà Nội",
      categoryName: "Âm nhạc",
      organizationName: "Saigon Sound",
      coverImageUrl: null,
      startTimeIso: "2027-01-15T12:00:00.000Z",
      minPrice: 400_000,
      soldCount: 10,
      capacity: 100,
      availableCount: 90,
      saleBadge: "ON_SALE",
      hotScore: 160,
    },
    {
      id: "ev-2",
      title: "Đêm Nhạc Giao Hưởng Mùa Xuân",
      venueName: "Nhà Hát TP.HCM",
      venueAddress: "7 Công Trường Lam Sơn, TP.HCM",
      categoryName: "Âm nhạc",
      organizationName: "HBSO",
      coverImageUrl: null,
      startTimeIso: "2027-01-10T12:00:00.000Z",
      minPrice: 600_000,
      soldCount: 92,
      capacity: 100,
      availableCount: 8,
      saleBadge: "ON_SALE",
      hotScore: 1030,
    },
    {
      id: "ev-3",
      title: "Sân Khấu Xóm Kịch: Loạn Triều",
      venueName: "Sân Khấu Xóm Kịch",
      venueAddress: "Quận 1, TP.HCM",
      categoryName: "Sân khấu",
      organizationName: "Xóm Kịch",
      coverImageUrl: null,
      startTimeIso: "2027-01-08T12:00:00.000Z",
      minPrice: 300_000,
      soldCount: 40,
      capacity: 100,
      availableCount: 60,
      saleBadge: "ON_SALE",
      hotScore: 480,
    },
  ];

  it("ranks empty query strictly by hotScore descending", () => {
    const res = rankEventSuggestions(sample, "", 5);
    expect(res.map((r) => r.id)).toEqual(["ev-2", "ev-3", "ev-1"]);
    expect(res[0]?.isAlmostSoldOut).toBe(true);
  });

  it("matches diacritic-free Vietnamese queries and prioritizes hotter matches", () => {
    const res = rankEventSuggestions(sample, "dem nhac", 5);
    expect(res.map((r) => r.id)).toEqual(["ev-2", "ev-1"]);

    const drama = rankEventSuggestions(sample, "loan trieu", 5);
    expect(drama.map((r) => r.id)).toEqual(["ev-3"]);
  });
});
