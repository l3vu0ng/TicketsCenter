import Link from "next/link";
import { StatusPill } from "@/components/StatusPill";
import { formatVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import type { PublicEventCard } from "../catalog-queries";
import { SALE_BADGE_META } from "../sale-badge";

interface EventCardProps {
  event: PublicEventCard;
}

export function EventCard({ event }: EventCardProps) {
  const badge = SALE_BADGE_META[event.saleBadge];
  const detailHref = `/events/${event.id}`;

  return (
    <article className="tc-event-card position-relative">
      <div className="tc-event-cover">
        {event.coverImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={event.coverImageUrl}
            alt={event.title}
            loading="lazy"
            className="w-100 h-100 object-fit-cover"
          />
        ) : (
          <div className="tc-event-cover-fallback" aria-hidden="true">
            <i className="fa-solid fa-ticket fa-2x mb-2 opacity-50" />
            <span className="small text-uppercase fw-bold">{event.categoryName}</span>
          </div>
        )}
        <span className="tc-event-category-badge">{event.categoryName}</span>
        {event.saleBadge !== "ON_SALE" ? (
          <span className="tc-event-sale-badge">
            <StatusPill status={event.saleBadge} label={badge.label} variant={badge.variant} />
          </span>
        ) : null}
      </div>

      <div className="p-3 d-flex flex-column flex-grow-1">
        <h2 className="h6 fw-bold mb-2 lh-base">
          <Link href={detailHref} prefetch={false} className="text-dark text-decoration-none stretched-link">
            {event.title}
          </Link>
        </h2>

        <p className="small text-secondary mb-1 tc-tabular">
          <i className="fa-regular fa-calendar me-2" aria-hidden="true" />
          {formatVnDateTime(event.startTime)}
        </p>

        <p className="small text-secondary mb-3 text-truncate" title={event.venueName}>
          <i className="fa-solid fa-location-dot me-2" aria-hidden="true" />
          {event.venueName}
        </p>

        <div className="mt-auto pt-3 border-top d-flex align-items-center justify-content-between gap-2">
          <span className="tc-price tc-tabular">
            {event.minPrice !== null ? `Từ ${formatVnd(event.minPrice)}` : "Đang cập nhật"}
          </span>
          <span className="tc-event-card-arrow small fw-semibold" aria-hidden="true">
            <i className="fa-solid fa-arrow-right" />
          </span>
        </div>
      </div>
    </article>
  );
}
