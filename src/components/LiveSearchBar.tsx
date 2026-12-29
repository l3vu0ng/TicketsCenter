"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { searchEventSuggestionsAction } from "@/features/event/search-actions";
import type { EventSearchSuggestion } from "@/features/event/search-suggest";
import { formatVnd } from "@/lib/money";
import { normalizeVietnamese } from "@/lib/text-search";
import { formatVnDateTime } from "@/lib/time";

const RECENT_STORAGE_KEY = "tc_recent_searches";
const MAX_RECENT = 4;

function readRecentSearches(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): string[] {
  const cleaned = term.trim().slice(0, 100);
  if (!cleaned || typeof window === "undefined") return readRecentSearches();
  const prev = readRecentSearches().filter(
    (item) => normalizeVietnamese(item) !== normalizeVietnamese(cleaned),
  );
  const next = [cleaned, ...prev].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

function removeRecentSearch(term: string): string[] {
  if (typeof window === "undefined") return [];
  const next = readRecentSearches().filter((item) => item !== term);
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

function highlightMatch(text: string, query: string): ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return text;

  const normQuery = normalizeVietnamese(trimmed);
  if (!normQuery) return text;

  // Map normalized characters back to original string indices
  const chars = Array.from(text);
  const normChars: string[] = [];
  const indexMap: number[] = [];

  for (let i = 0; i < chars.length; i++) {
    const piece = normalizeVietnamese(chars[i] ?? "");
    for (const ch of piece) {
      normChars.push(ch);
      indexMap.push(i);
    }
  }

  const normText = normChars.join("");
  const matchIdx = normText.indexOf(normQuery);
  if (matchIdx < 0) return text;

  const startCharIdx = indexMap[matchIdx] ?? 0;
  const endCharIdx = (indexMap[matchIdx + normQuery.length - 1] ?? startCharIdx) + 1;

  return (
    <>
      {chars.slice(0, startCharIdx).join("")}
      <mark className="tc-search-highlight">{chars.slice(startCharIdx, endCharIdx).join("")}</mark>
      {chars.slice(endCharIdx).join("")}
    </>
  );
}

export interface LiveSearchBarProps {
  initialHotSuggestions: EventSearchSuggestion[];
  className?: string;
  compactButton?: boolean;
  autoFocus?: boolean;
  onNavigate?: () => void;
}

export function LiveSearchBar({
  initialHotSuggestions,
  className = "",
  compactButton = false,
  autoFocus = false,
  onNavigate,
}: LiveSearchBarProps) {
  const router = useRouter();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cacheRef = useRef<Map<string, EventSearchSuggestion[]>>(
    new Map([["", initialHotSuggestions]]),
  );
  const requestIdRef = useRef(0);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<EventSearchSuggestion[]>(initialHotSuggestions);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    setRecentSearches(readRecentSearches());
  }, []);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    const cacheKey = normalizeVietnamese(trimmed);

    if (cacheRef.current.has(cacheKey)) {
      setSuggestions(cacheRef.current.get(cacheKey) ?? []);
      setLoading(false);
      return;
    }

    const reqId = ++requestIdRef.current;
    setLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await searchEventSuggestionsAction(trimmed);
        if (reqId !== requestIdRef.current) return;
        if (res.ok) {
          cacheRef.current.set(cacheKey, res.data);
          setSuggestions(res.data);
        }
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [query]);

  function navigateToCatalogSearch(term: string) {
    const cleaned = term.trim();
    if (cleaned) {
      setRecentSearches(saveRecentSearch(cleaned));
    }
    setOpen(false);
    setActiveIndex(-1);
    onNavigate?.();
    router.push(cleaned ? `/?keyword=${encodeURIComponent(cleaned)}` : "/");
  }

  function navigateToEvent(eventId: string) {
    const cleaned = query.trim();
    if (cleaned) {
      setRecentSearches(saveRecentSearch(cleaned));
    }
    setOpen(false);
    setActiveIndex(-1);
    onNavigate?.();
    router.push(`/events/${eventId}`);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeIndex >= 0 && suggestions[activeIndex]) {
      navigateToEvent(suggestions[activeIndex]!.id);
      return;
    }
    navigateToCatalogSearch(query);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setOpen(true);
      return;
    }

    if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (!open || suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    }
  }

  const trimmedQuery = query.trim();
  const showRecent = trimmedQuery.length === 0 && recentSearches.length > 0;

  return (
    <div ref={containerRef} className={`tc-live-search-wrap ${className}`}>
      <form
        action="/"
        method="get"
        className="tc-search-bar w-100"
        role="search"
        onSubmit={handleSubmit}
      >
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          name="keyword"
          value={query}
          autoComplete="off"
          className="form-control"
          placeholder="Tìm sự kiện, nghệ sĩ, địa điểm..."
          maxLength={100}
          aria-label="Tìm kiếm sự kiện"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeIndex >= 0 && suggestions[activeIndex]
              ? `${listboxId}-opt-${activeIndex}`
              : undefined
          }
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
        />
        {query.length > 0 ? (
          <button
            type="button"
            className="tc-search-clear-btn"
            aria-label="Xóa từ khóa"
            onClick={() => {
              setQuery("");
              setActiveIndex(-1);
              inputRef.current?.focus();
            }}
          >
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="submit"
          className={`btn btn-tc-dark ${compactButton ? "px-3 text-nowrap" : ""}`}
        >
          {compactButton ? (
            "Tìm"
          ) : (
            <>
              <i className="fa-solid fa-magnifying-glass d-lg-none" aria-hidden="true" />
              <span className="d-none d-lg-inline">Tìm kiếm</span>
              <span className="visually-hidden d-lg-none">Tìm kiếm</span>
            </>
          )}
        </button>
      </form>

      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Gợi ý sự kiện"
          className="tc-search-suggest"
        >
          {showRecent ? (
            <div className="tc-search-suggest-section border-bottom">
              <div className="tc-search-suggest-heading">Tìm kiếm gần đây</div>
              <div className="d-flex flex-wrap gap-2 px-3 pb-2">
                {recentSearches.map((term) => (
                  <span key={term} className="tc-recent-chip">
                    <button
                      type="button"
                      className="tc-recent-chip-btn"
                      onClick={() => {
                        setQuery(term);
                        setActiveIndex(-1);
                        inputRef.current?.focus();
                      }}
                    >
                      <i className="fa-solid fa-clock-rotate-left me-1" aria-hidden="true" />
                      {term}
                    </button>
                    <button
                      type="button"
                      className="tc-recent-chip-del"
                      aria-label={`Xóa lịch sử ${term}`}
                      onClick={() => setRecentSearches(removeRecentSearch(term))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div className="tc-search-suggest-section">
            <div className="d-flex align-items-center justify-content-between tc-search-suggest-heading">
              <span>
                {trimmedQuery.length > 0
                  ? "Sự kiện phù hợp — xếp theo độ hot"
                  : "Sự kiện đang hot"}
              </span>
              {loading ? (
                <span className="text-secondary" aria-live="polite">
                  <i className="fa-solid fa-circle-notch fa-spin" aria-hidden="true" />
                </span>
              ) : null}
            </div>

            {suggestions.length === 0 ? (
              <div className="px-3 py-3 small text-secondary">
                {loading
                  ? "Đang tìm sự kiện liên quan..."
                  : `Không thấy sự kiện nào khớp với "${trimmedQuery}".`}
              </div>
            ) : (
              <ul className="list-unstyled m-0">
                {suggestions.map((item, idx) => {
                  const isHighlighted = idx === activeIndex;
                  return (
                    <li
                      key={item.id}
                      id={`${listboxId}-opt-${idx}`}
                      role="option"
                      aria-selected={isHighlighted}
                    >
                      <Link
                        href={`/events/${item.id}`}
                        prefetch={false}
                        className={`tc-search-suggest-item${isHighlighted ? " is-active" : ""}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          if (trimmedQuery) {
                            setRecentSearches(saveRecentSearch(trimmedQuery));
                          }
                          setOpen(false);
                          onNavigate?.();
                        }}
                      >
                        <div className="tc-search-suggest-thumb">
                          {item.coverImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.coverImageUrl}
                              alt=""
                              className="w-100 h-100 object-fit-cover"
                            />
                          ) : (
                            <i className="fa-solid fa-ticket opacity-50" aria-hidden="true" />
                          )}
                        </div>
                        <div className="tc-search-suggest-body">
                          <div className="tc-search-suggest-title-row">
                            <span className="tc-search-suggest-title fw-bold small text-dark">
                              {highlightMatch(item.title, trimmedQuery)}
                            </span>
                            {item.isSoldOut ? (
                              <span className="tc-suggest-tag tc-suggest-tag-muted">Hết vé</span>
                            ) : item.isAlmostSoldOut ? (
                              <span className="tc-suggest-tag tc-suggest-tag-hot">Sắp hết</span>
                            ) : item.isHot ? (
                              <span className="tc-suggest-tag tc-suggest-tag-hot">Hot</span>
                            ) : null}
                          </div>
                          <div className="tc-search-suggest-meta tc-tabular">
                            {formatVnDateTime(item.startTimeIso)} · {item.venueName}
                          </div>
                        </div>
                        <div className="tc-price tc-search-suggest-price small tc-tabular">
                          {item.minPrice !== null ? formatVnd(item.minPrice) : "Cập nhật"}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {trimmedQuery.length > 0 ? (
            <button
              type="button"
              className="tc-search-suggest-footer"
              onClick={() => navigateToCatalogSearch(trimmedQuery)}
            >
              <span className="tc-search-suggest-footer-text">
                Xem tất cả kết quả cho <strong>&ldquo;{trimmedQuery}&rdquo;</strong>
              </span>
              <i className="fa-solid fa-arrow-right flex-shrink-0" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
