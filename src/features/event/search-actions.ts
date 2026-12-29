"use server";

import { z } from "zod";
import { getSearchSuggestions, type EventSearchSuggestion } from "./search-suggest";

const searchQuerySchema = z.string().max(100);

export async function searchEventSuggestionsAction(
  rawQuery: string,
): Promise<{ ok: true; data: EventSearchSuggestion[] } | { ok: false; error: string }> {
  const parsed = searchQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return { ok: false, error: "Từ khóa tìm kiếm không hợp lệ." };
  }

  const data = await getSearchSuggestions(parsed.data, 6);
  return { ok: true, data };
}
