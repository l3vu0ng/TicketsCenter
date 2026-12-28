import Link from "next/link";
import { StatusPill } from "@/components/StatusPill";
import { formatVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import type { PublicEventCard, SaleBadge } from "../catalog-queries";

interface EventCardProps {
  event: PublicEventCard;
}

const SALE_BADGE_META: Record<SaleBadge, { label: string; variant: "success" | "amber" | "neutral" }> = {
  ON_SALE: { label: "Đang mở bán", variant: "success" },
  UPCOMING_SALE: { label: "Sắp mở bán", variant: "amber" },
  SALE_ENDED: { label: "Hết hạn bán", variant: "neutral" },
};

export function EventCard({ event }: EventCardProps) {
  const badge = SALE_BADGE_META[event.saleBadge];
  const detailHref = `/events/${event.id}`;

  return (
    <article className="tc-event-card">
      <Link href={detailHref} className="tc-event-cover d-block text-decoration-none">
        {event.coverImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={event.coverImageUrl}
            alt={event.title}
            className="w-100 h-100 object-fit-cover"
          />
        ) : (
          <div className="tc-event-cover-fallback">
            <i className="fa-solid fa-ticket fa-2x mb-2 opacity-50" aria-hidden="true" />
            <span className="small text-uppercase fw-bold">{event.categoryName}</span>
          </div>
        )}
        <span className="tc-event-category-badge">{event.categoryName}</span>
        <span className="tc-event-sale-badge">
          <StatusPill status={event.saleBadge} label={badge.label} variant={badge.variant} />
        </span>
      </Link>

      <div className="p-3 d-flex flex-column flex-grow-1">
        <h2 className="h6 fw-bold mb-2 lh-base">
          <Link href={detailHref} className="text-dark text-decoration-none stretched-link-title">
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
          <Link
            href={detailHref}
            className="btn btn-tc-outline btn-sm px-3 d-inline-flex align-items-center"
          >
            Xem chi tiết
          </Link>
        </div>
      </div>
    </article>
  );
}
