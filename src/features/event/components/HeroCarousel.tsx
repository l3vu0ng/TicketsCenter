"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusPill } from "@/components/StatusPill";
import { formatVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import type { SaleBadge } from "../catalog-queries";

export interface HeroSlideItem {
  id: string;
  title: string;
  venueName: string;
  coverImageUrl: string | null;
  categoryName: string;
  startTime: string;
  minPrice: number | null;
  saleBadge: SaleBadge;
}

interface HeroCarouselProps {
  items: HeroSlideItem[];
}

const SALE_BADGE_META: Record<SaleBadge, { label: string; variant: "success" | "amber" | "neutral" }> = {
  ON_SALE: { label: "Đang mở bán", variant: "success" },
  UPCOMING_SALE: { label: "Sắp mở bán", variant: "amber" },
  SALE_ENDED: { label: "Hết hạn bán", variant: "neutral" },
};

const AUTO_ROTATE_MS = 6000;

export function HeroCarousel({ items }: HeroCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const count = items.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;

  useEffect(() => {
    if (count <= 1 || paused) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return;

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % count);
    }, AUTO_ROTATE_MS);

    return () => window.clearInterval(timer);
  }, [count, paused]);

  if (count === 0) return null;

  const goPrev = () => setActiveIndex((prev) => (prev - 1 + count) % count);
  const goNext = () => setActiveIndex((prev) => (prev + 1) % count);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      goPrev();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      goNext();
    }
  };

  return (
    <section
      className="tc-hero mb-4"
      aria-label="Sự kiện nổi bật"
      aria-roledescription="carousel"
      onKeyDown={handleKeyDown}
    >
      <div
        className="tc-hero-track"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {items.map((slide, idx) => {
          const badge = SALE_BADGE_META[slide.saleBadge];
          const isCurrent = idx === safeIndex;

          return (
            <div
              key={slide.id}
              className="tc-hero-slide"
              role="group"
              aria-roledescription="slide"
              aria-label={`${idx + 1} / ${count}: ${slide.title}`}
              aria-hidden={!isCurrent}
            >
              {slide.coverImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={slide.coverImageUrl}
                  alt={slide.title}
                  className="tc-hero-image"
                />
              ) : (
                <div className="tc-hero-fallback" aria-hidden="true">
                  <i className="fa-solid fa-ticket fa-3x opacity-25" />
                </div>
              )}

              <div className="tc-hero-caption">
                <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                  <span className="tc-hero-eyebrow">{slide.categoryName}</span>
                  <StatusPill
                    status={slide.saleBadge}
                    label={badge.label}
                    variant={badge.variant}
                  />
                </div>

                <h2 className="tc-hero-title mb-2">{slide.title}</h2>

                <p className="tc-hero-meta mb-3">
                  <span className="me-3">
                    <i className="fa-regular fa-calendar me-1" aria-hidden="true" />
                    {formatVnDateTime(slide.startTime)}
                  </span>
                  <span>
                    <i className="fa-solid fa-location-dot me-1" aria-hidden="true" />
                    {slide.venueName}
                  </span>
                </p>

                <div className="d-flex flex-wrap align-items-center gap-3">
                  <span className="tc-hero-price tc-tabular">
                    {slide.minPrice !== null ? `Từ ${formatVnd(slide.minPrice)}` : "Đang cập nhật giá"}
                  </span>
                  <Link
                    href={`/events/${slide.id}`}
                    className="btn btn-tc-primary px-4 d-inline-flex align-items-center gap-2"
                    tabIndex={isCurrent ? 0 : -1}
                  >
                    <span>Xem chi tiết &amp; Mua vé</span>
                    <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {count > 1 && (
        <div className="tc-hero-controls">
          <button
            type="button"
            className="tc-hero-ctrl-btn"
            onClick={goPrev}
            aria-label="Sự kiện trước"
          >
            <i className="fa-solid fa-chevron-left" aria-hidden="true" />
          </button>

          <div className="tc-hero-dots" role="tablist" aria-label="Chọn sự kiện nổi bật">
            {items.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                className={`tc-hero-dot${idx === safeIndex ? " is-active" : ""}`}
                onClick={() => setActiveIndex(idx)}
                aria-label={`Chuyển đến sự kiện ${idx + 1}: ${slide.title}`}
                aria-current={idx === safeIndex ? "true" : undefined}
              />
            ))}
          </div>

          <button
            type="button"
            className="tc-hero-ctrl-btn"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Tiếp tục tự động chuyển banner" : "Tạm dừng tự động chuyển banner"}
            aria-pressed={paused}
          >
            <i className={`fa-solid ${paused ? "fa-play" : "fa-pause"}`} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="tc-hero-ctrl-btn"
            onClick={goNext}
            aria-label="Sự kiện tiếp theo"
          >
            <i className="fa-solid fa-chevron-right" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
