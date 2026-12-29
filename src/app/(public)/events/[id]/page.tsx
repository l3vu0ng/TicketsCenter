import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";
import { EventWaitlistButton } from "@/features/event/components/EventWaitlistButton";
import { EventTicketPicker } from "@/features/purchase/components/EventTicketPicker";
import { HoldCountdownBar } from "@/features/purchase/components/HoldCountdownBar";
import {
  type EventSaleWindowState,
  getEventDetailWithInventory,
} from "@/features/purchase/queries";
import { formatVnd } from "@/lib/money";
import { getCurrentUser } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chi tiết sự kiện",
};

const SALE_STATE_META: Record<
  EventSaleWindowState,
  { label: string; variant: "success" | "amber" | "neutral" }
> = {
  ON_SALE: { label: "Đang mở bán", variant: "success" },
  UPCOMING_SALE: { label: "Sắp mở bán", variant: "amber" },
  SALE_ENDED: { label: "Hết hạn bán", variant: "neutral" },
};

interface EventDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function EventDetailPage({ params }: EventDetailPageProps) {
  const { id } = await params;
  const currentUser = await getCurrentUser();
  const event = await getEventDetailWithInventory(id, currentUser?.id ?? null);

  if (!event) {
    notFound();
  }

  const saleBadge = SALE_STATE_META[event.saleState];
  const serverNowIso = new Date().toISOString();
  const userState = !currentUser
    ? "GUEST"
    : currentUser.emailVerified
      ? "VERIFIED"
      : "UNVERIFIED";

  const soldOutZones = event.zones
    .filter((z) => z.availableQuantity <= 0)
    .map((z) => ({ id: z.id, name: z.name }));
  const totalAvailable = event.zones.reduce((sum, z) => sum + z.availableQuantity, 0);
  const showWaitlist =
    event.saleState === "ON_SALE" && (totalAvailable === 0 || soldOutZones.length > 0);

  return (
    <>
      {event.activeUserHold ? (
        <HoldCountdownBar
          holdId={event.activeUserHold.holdId}
          eventId={event.activeUserHold.eventId}
          currentEventId={event.id}
          eventTitle={event.activeUserHold.eventTitle}
          expiresAtIso={event.activeUserHold.expiresAt.toISOString()}
          serverNowIso={serverNowIso}
          totalQuantity={event.activeUserHold.totalQuantity}
          subtotalAmount={event.activeUserHold.subtotalAmount}
        />
      ) : null}

      <article className="container py-4 py-md-5">
        {/* Breadcrumb */}
        <nav aria-label="Đường dẫn trang" className="mb-4">
          <ol className="breadcrumb small mb-0">
            <li className="breadcrumb-item">
              <Link href="/" className="text-secondary text-decoration-none">
                Trang chủ
              </Link>
            </li>
            <li className="breadcrumb-item">
              <Link
                href={`/?category=${encodeURIComponent(event.category.slug)}`}
                className="text-secondary text-decoration-none"
              >
                {event.category.name}
              </Link>
            </li>
            <li className="breadcrumb-item active text-dark fw-semibold" aria-current="page">
              {event.title}
            </li>
          </ol>
        </nav>

        {/* Event Hero */}
        <section className="row g-4 align-items-start mb-5">
          <div className="col-lg-6">
            <div className="tc-event-cover border">
              {event.coverImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={event.coverImageUrl}
                  alt={event.title}
                  className="w-100 h-100 object-fit-cover"
                />
              ) : (
                <div className="tc-event-cover-fallback">
                  <i className="fa-solid fa-ticket fa-3x mb-2 opacity-50" aria-hidden="true" />
                  <span className="small text-uppercase fw-bold">{event.category.name}</span>
                </div>
              )}
              <span className="tc-event-category-badge">{event.category.name}</span>
            </div>
          </div>

          <div className="col-lg-6">
            <div className="mb-2">
              <StatusPill
                status={event.saleState}
                label={saleBadge.label}
                variant={saleBadge.variant}
              />
            </div>

            <h1 className="h2 fw-bold lh-sm mb-3">{event.title}</h1>

            <dl className="row g-2 small mb-4">
              <dt className="col-sm-4 text-secondary fw-semibold">Thời gian diễn ra</dt>
              <dd className="col-sm-8 mb-1 tc-tabular">
                <i className="fa-regular fa-calendar me-2" aria-hidden="true" />
                {formatVnDateTime(event.startTime)} — {formatVnDateTime(event.endTime)}
              </dd>

              <dt className="col-sm-4 text-secondary fw-semibold">Địa điểm</dt>
              <dd className="col-sm-8 mb-1">
                <i className="fa-solid fa-location-dot me-2" aria-hidden="true" />
                <strong>{event.venueName}</strong>
                <div className="text-secondary mt-1">{event.venueAddress}</div>
              </dd>

              <dt className="col-sm-4 text-secondary fw-semibold">Ban tổ chức</dt>
              <dd className="col-sm-8 mb-1">
                <Link
                  href={`/organizers/${event.organization.id}`}
                  className="fw-semibold text-dark text-decoration-underline"
                >
                  {event.organization.name}
                </Link>
              </dd>

              <dt className="col-sm-4 text-secondary fw-semibold">Thời gian bán vé</dt>
              <dd className="col-sm-8 mb-0 tc-tabular">
                {formatVnDateTime(event.saleStart)} — {formatVnDateTime(event.saleEnd)}
              </dd>
            </dl>

            <div className="tc-panel d-flex flex-wrap align-items-center justify-content-between gap-3">
              <div>
                <span className="d-block small text-uppercase text-secondary fw-bold">
                  Giá vé từ
                </span>
                <strong className="tc-price fs-4 tc-tabular">
                  {event.minPrice !== null ? formatVnd(event.minPrice) : "Đang cập nhật"}
                </strong>
              </div>
              <div className="d-flex flex-wrap gap-2">
                {showWaitlist ? (
                  <EventWaitlistButton
                    eventId={event.id}
                    eventTitle={event.title}
                    soldOutZones={soldOutZones}
                    defaultEmail={currentUser?.email ?? ""}
                    defaultName={currentUser?.name ?? ""}
                  />
                ) : null}
                {totalAvailable > 0 || event.saleState !== "ON_SALE" ? (
                  <a
                    href="#booking-section"
                    className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
                  >
                    Chọn vé &amp; Vị trí
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Seat & Standing Zone Picker */}
        <EventTicketPicker
          eventId={event.id}
          saleState={event.saleState}
          saleStartIso={event.saleStart.toISOString()}
          saleEndIso={event.saleEnd.toISOString()}
          zones={event.zones}
          userState={userState}
          hasActiveHold={event.activeUserHold !== null}
          activeHoldEventId={event.activeUserHold?.eventId ?? null}
        />

        {/* Event Description & Collapsible Zone Summary Table */}
        <section aria-labelledby="event-info-heading">
          <h2 id="event-info-heading" className="tc-section-title">
            Thông tin sự kiện
          </h2>
          <div className="tc-panel mb-3">
            <p className="mb-0 lh-lg" style={{ whiteSpace: "pre-line" }}>
              {event.description}
            </p>
          </div>

          <details className="tc-panel p-0">
            <summary
              className="px-4 py-3 fw-bold small"
              style={{ cursor: "pointer", minHeight: 44 }}
            >
              Xem bảng giá tất cả khu vực ({event.zones.length})
            </summary>
            <div className="table-responsive border-top">
              <table className="table table-sm align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th scope="col" className="ps-4 py-2">
                      Khu vực
                    </th>
                    <th scope="col" className="py-2">
                      Loại
                    </th>
                    <th scope="col" className="py-2 text-end">
                      Giá vé
                    </th>
                    <th scope="col" className="pe-4 py-2 text-end">
                      Còn trống
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {event.zones.map((zone) => (
                    <tr key={zone.id}>
                      <td className="ps-4 py-2 fw-semibold">{zone.name}</td>
                      <td className="py-2 small text-secondary">
                        {zone.type === "SEATED" ? "Ghế ngồi" : "Vé đứng"}
                      </td>
                      <td className="py-2 text-end fw-semibold tc-tabular">
                        {formatVnd(zone.price)}
                      </td>
                      <td className="pe-4 py-2 text-end tc-tabular">
                        {zone.availableQuantity > 0 ? (
                          <span className="text-success fw-semibold">
                            {zone.availableQuantity.toLocaleString("vi-VN")}
                          </span>
                        ) : (
                          <span className="text-secondary">Hết vé</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      </article>
    </>
  );
}
