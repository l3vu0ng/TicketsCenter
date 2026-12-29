export function normalizeVietnamese(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface HotScoreInput {
  soldCount: number;
  capacity: number;
  isOnSale: boolean;
  isUpcomingSale: boolean;
  daysUntilStart: number;
}

/**
 * Computes a deterministic popularity ("hotness") score for an event based on
 * real ticket sales, fill rate, sale status, and proximity to start time.
 */
export function computeEventHotScore(input: HotScoreInput): number {
  const sold = Math.max(0, input.soldCount);
  const capacity = Math.max(0, input.capacity);
  const fillRate = capacity > 0 ? Math.min(1, sold / capacity) : 0;

  let score = sold * 10 + Math.round(fillRate * 60);

  if (input.isOnSale) {
    score += 40;
  } else if (input.isUpcomingSale) {
    score += 15;
  }

  if (input.daysUntilStart < 0) {
    score -= 50;
  } else {
    score += Math.max(0, 30 - Math.min(30, Math.floor(input.daysUntilStart)));
  }

  return score;
}

export interface SearchableEventCandidate {
  id: string;
  title: string;
  venueName: string;
  venueAddress: string;
  categoryName: string;
  organizationName: string;
  coverImageUrl: string | null;
  startTimeIso: string;
  minPrice: number | null;
  soldCount: number;
  capacity: number;
  availableCount: number;
  saleBadge: "ON_SALE" | "UPCOMING_SALE" | "SALE_ENDED";
  hotScore: number;
}

export interface RankedEventSuggestion extends SearchableEventCandidate {
  isHot: boolean;
  isAlmostSoldOut: boolean;
  isSoldOut: boolean;
}

export function rankEventSuggestions(
  candidates: SearchableEventCandidate[],
  rawQuery: string,
  limit = 6,
): RankedEventSuggestion[] {
  const normalizedQuery = normalizeVietnamese(rawQuery);
  const tokens = normalizedQuery.length > 0 ? normalizedQuery.split(" ").filter(Boolean) : [];

  const scored: Array<{ item: SearchableEventCandidate; rankScore: number }> = [];

  for (const item of candidates) {
    if (tokens.length === 0) {
      scored.push({ item, rankScore: item.hotScore });
      continue;
    }

    const normTitle = normalizeVietnamese(item.title);
    const normVenue = normalizeVietnamese(`${item.venueName} ${item.venueAddress}`);
    const normMeta = normalizeVietnamese(`${item.categoryName} ${item.organizationName}`);
    const combined = `${normTitle} ${normVenue} ${normMeta}`;

    const allTokensMatch = tokens.every((tok) => combined.includes(tok));
    if (!allTokensMatch) continue;

    let matchBoost = 0;
    if (normTitle.startsWith(normalizedQuery)) {
      matchBoost += 60;
    } else if (normTitle.includes(normalizedQuery)) {
      matchBoost += 35;
    } else if (tokens.every((tok) => normTitle.includes(tok))) {
      matchBoost += 25;
    } else if (normVenue.includes(normalizedQuery)) {
      matchBoost += 15;
    } else {
      matchBoost += 8;
    }

    scored.push({ item, rankScore: item.hotScore + matchBoost });
  }

  scored.sort((a, b) => {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    if (b.item.hotScore !== a.item.hotScore) return b.item.hotScore - a.item.hotScore;
    return a.item.startTimeIso.localeCompare(b.item.startTimeIso);
  });

  const topHotThreshold =
    candidates.length > 0
      ? Math.max(
          50,
          [...candidates]
            .sort((a, b) => b.hotScore - a.hotScore)
            .slice(0, Math.min(3, candidates.length))
            .at(-1)?.hotScore ?? 50,
        )
      : 50;

  return scored.slice(0, Math.max(1, limit)).map(({ item }) => {
    const fillRate = item.capacity > 0 ? item.soldCount / item.capacity : 0;
    const isSoldOut = item.capacity > 0 && item.availableCount <= 0;
    const isAlmostSoldOut = !isSoldOut && item.capacity > 0 && item.availableCount / item.capacity <= 0.15;
    const isHot = !isSoldOut && (item.soldCount > 0 || fillRate >= 0.25 || item.hotScore >= topHotThreshold);

    return {
      ...item,
      isHot,
      isAlmostSoldOut,
      isSoldOut,
    };
  });
}
