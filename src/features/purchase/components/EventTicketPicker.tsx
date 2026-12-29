"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type KeyboardEvent as ReactKeyboardEvent, useMemo, useRef, useState, useTransition } from "react";
import { FeedbackBanner } from "@/components/FeedbackBanner";
import { MAX_HOLD_TICKETS, formatCurrencyVnd, formatVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import { createHoldAction } from "../actions";
import { findBestAvailableSeats } from "../best-seats";
import type { EventSaleWindowState, SeatInventoryItem, ZoneInventoryItem } from "../queries";

export interface EventTicketPickerProps {
  eventId: string;
  saleState: EventSaleWindowState;
  saleStartIso: string;
  saleEndIso: string;
  zones: ZoneInventoryItem[];
  userState: "GUEST" | "UNVERIFIED" | "VERIFIED";
  hasActiveHold: boolean;
  activeHoldEventId: string | null;
}

function isVipZoneName(name: string): boolean {
  return /\bvip\b/i.test(name);
}

function getSeatAriaLabel(seat: SeatInventoryItem, selected: boolean): string {
  if (selected) return `Hàng ${seat.rowName} ghế ${seat.label} — Đang chọn`;
  if (seat.status === "AVAILABLE") return `Hàng ${seat.rowName} ghế ${seat.label} — Còn trống`;
  if (seat.status === "HELD") return `Hàng ${seat.rowName} ghế ${seat.label} — Đang được giữ`;
  return `Hàng ${seat.rowName} ghế ${seat.label} — Đã bán`;
}

export function EventTicketPicker({
  eventId,
  saleState,
  saleStartIso,
  saleEndIso,
  zones,
  userState,
  hasActiveHold,
  activeHoldEventId,
}: EventTicketPickerProps) {
  const router = useRouter();
  const [activeZoneId, setActiveZoneId] = useState<string>(() => zones[0]?.id ?? "");
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [standingQuantities, setStandingQuantities] = useState<Record<string, number>>({});
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const zoneTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function handleZoneTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    if (zones.length === 0) return;
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % zones.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + zones.length) % zones.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = zones.length - 1;
    }
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextZone = zones[nextIndex];
    if (!nextZone) return;
    setActiveZoneId(nextZone.id);
    zoneTabRefs.current[nextZone.id]?.focus();
  }

  const canSelect = saleState === "ON_SALE" && userState === "VERIFIED" && !hasActiveHold;

  // Lookup maps derived from current server inventory so refreshes automatically prune stale picks
  const { seatLookup, zoneLookup } = useMemo(() => {
    const zMap = new Map<string, ZoneInventoryItem>();
    const sMap = new Map<string, { seat: SeatInventoryItem; zone: ZoneInventoryItem }>();
    for (const z of zones) {
      zMap.set(z.id, z);
      for (const row of z.seatRows) {
        for (const seat of row.seats) {
          sMap.set(seat.id, { seat, zone: z });
        }
      }
    }
    return { seatLookup: sMap, zoneLookup: zMap };
  }, [zones]);

  const effectiveSeatIds = useMemo(
    () =>
      selectedSeatIds.filter((id) => {
        const entry = seatLookup.get(id);
        return entry?.seat.status === "AVAILABLE";
      }),
    [selectedSeatIds, seatLookup],
  );

  const effectiveSeatSet = useMemo(() => new Set(effectiveSeatIds), [effectiveSeatIds]);

  const effectiveStandingItems = useMemo(() => {
    const items: Array<{ zone: ZoneInventoryItem; quantity: number }> = [];
    for (const z of zones) {
      if (z.type !== "STANDING") continue;
      const raw = standingQuantities[z.id] ?? 0;
      const clamped = Math.max(0, Math.min(raw, z.availableQuantity, MAX_HOLD_TICKETS));
      if (clamped > 0) {
        items.push({ zone: z, quantity: clamped });
      }
    }
    return items;
  }, [zones, standingQuantities]);

  const selectedCountByZone = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of effectiveSeatIds) {
      const entry = seatLookup.get(id);
      if (entry) {
        counts.set(entry.zone.id, (counts.get(entry.zone.id) ?? 0) + 1);
      }
    }
    for (const item of effectiveStandingItems) {
      counts.set(item.zone.id, (counts.get(item.zone.id) ?? 0) + item.quantity);
    }
    return counts;
  }, [effectiveSeatIds, effectiveStandingItems, seatLookup]);

  const totalStanding = effectiveStandingItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalSelected = effectiveSeatIds.length + totalStanding;
  const remainingAllowance = Math.max(0, MAX_HOLD_TICKETS - totalSelected);

  const subtotalAmount = useMemo(() => {
    let total = 0;
    for (const id of effectiveSeatIds) {
      const entry = seatLookup.get(id);
      if (entry) total += entry.zone.price;
    }
    for (const item of effectiveStandingItems) {
      total += item.zone.price * item.quantity;
    }
    return total;
  }, [effectiveSeatIds, effectiveStandingItems, seatLookup]);

  const activeZone = zoneLookup.get(activeZoneId) ?? zones[0] ?? null;

  function toggleSeat(seatId: string) {
    if (!canSelect) return;
    setFeedbackError(null);

    if (effectiveSeatSet.has(seatId)) {
      setSelectedSeatIds((prev) => prev.filter((id) => id !== seatId));
      return;
    }

    if (totalSelected >= MAX_HOLD_TICKETS) {
      setFeedbackError(`Bạn chỉ có thể chọn tối đa ${MAX_HOLD_TICKETS} vé trong một lượt giữ chỗ.`);
      return;
    }

    setSelectedSeatIds((prev) => [...prev.filter((id) => seatLookup.get(id)?.seat.status === "AVAILABLE"), seatId]);
  }

  function handleQuickPickBestSeats(zone: ZoneInventoryItem, desiredCount: number) {
    if (!canSelect || zone.type !== "SEATED") return;
    setFeedbackError(null);

    const otherZoneSeatIds = effectiveSeatIds.filter((id) => seatLookup.get(id)?.zone.id !== zone.id);
    const maxForThisZone = Math.max(0, MAX_HOLD_TICKETS - otherZoneSeatIds.length - totalStanding);

    if (desiredCount > maxForThisZone) {
      setFeedbackError(
        `Bạn chỉ còn có thể chọn tối đa ${maxForThisZone} vé nữa trong lượt giữ chỗ này (giới hạn ${MAX_HOLD_TICKETS} vé).`,
      );
      return;
    }

    const picked = findBestAvailableSeats(zone.seatRows, desiredCount);
    if (picked.length === 0) {
      setFeedbackError(`Khu "${zone.name}" hiện không còn ghế trống.`);
      return;
    }

    setSelectedSeatIds([...otherZoneSeatIds, ...picked]);
  }

  function updateStandingQuantity(zone: ZoneInventoryItem, delta: number) {
    if (!canSelect) return;
    setFeedbackError(null);

    const current = Math.min(standingQuantities[zone.id] ?? 0, zone.availableQuantity);
    const next = current + delta;
    if (next < 0) return;
    if (delta > 0 && remainingAllowance <= 0) {
      setFeedbackError(`Bạn chỉ có thể chọn tối đa ${MAX_HOLD_TICKETS} vé trong một lượt giữ chỗ.`);
      return;
    }
    if (next > zone.availableQuantity) {
      setFeedbackError(`Khu "${zone.name}" chỉ còn ${zone.availableQuantity} vé trống.`);
      return;
    }

    setStandingQuantities((prev) => {
      const updated = { ...prev };
      if (next === 0) {
        delete updated[zone.id];
      } else {
        updated[zone.id] = next;
      }
      return updated;
    });
  }

  function handleCreateHold() {
    if (!canSelect || totalSelected === 0) return;
    setFeedbackError(null);

    startTransition(async () => {
      const result = await createHoldAction({
        eventId,
        seatIds: effectiveSeatIds,
        standingItems: effectiveStandingItems.map((item) => ({
          zoneId: item.zone.id,
          quantity: item.quantity,
        })),
      });

      if (!result.ok) {
        setFeedbackError(result.error);
        if (
          result.code === "SEAT_UNAVAILABLE" ||
          result.code === "INSUFFICIENT_CAPACITY" ||
          result.code === "ACTIVE_HOLD_EXISTS" ||
          result.code === "OUTSIDE_SALE_WINDOW" ||
          result.code === "EVENT_NOT_AVAILABLE"
        ) {
          router.refresh();
        }
        return;
      }

      router.push("/checkout");
      router.refresh();
    });
  }

  const loginHref = `/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`;

  return (
    <section id="booking-section" className="mb-5" aria-labelledby="booking-heading">
      <div className="d-flex flex-wrap align-items-end justify-content-between gap-2 mb-3">
        <div>
          <h2 id="booking-heading" className="tc-section-title mb-1">
            Chọn vé &amp; Sơ đồ vị trí
          </h2>
          <p className="small text-secondary mb-0">
            Tồn kho được đối chiếu trực tiếp từ máy chủ.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-tc-outline btn-sm px-3"
          onClick={() => {
            setFeedbackError(null);
            router.refresh();
          }}
        >
          <i className="fa-solid fa-rotate-right me-2" aria-hidden="true" />
          Cập nhật tình trạng vé
        </button>
      </div>

      {/* Sale window / auth / active-hold guidance banners */}
      {saleState === "UPCOMING_SALE" ? (
        <FeedbackBanner
          variant="warning"
          className="mb-4"
          message={
            <>
              <strong className="d-block mb-1">Chưa đến thời gian mở bán vé</strong>
              <span className="tc-tabular fw-normal">
                Mở bán từ {formatVnDateTime(saleStartIso)} đến {formatVnDateTime(saleEndIso)} (giờ
                Việt Nam).
              </span>
            </>
          }
        />
      ) : null}

      {saleState === "SALE_ENDED" ? (
        <div
          className="mb-4 px-3 py-3 small"
          style={{
            backgroundColor: "var(--status-subtle-bg)",
            color: "var(--status-subtle-fg)",
            border: "1px solid var(--status-subtle-bd)",
          }}
          role="status"
        >
          <strong className="d-block mb-1 text-dark">Đã kết thúc thời gian bán vé</strong>
          <span className="tc-tabular">
            Cổng bán vé đã đóng vào lúc {formatVnDateTime(saleEndIso)}.
          </span>
        </div>
      ) : null}

      {saleState === "ON_SALE" && userState === "GUEST" ? (
        <div className="tc-panel tc-panel-accent mb-4">
          <p className="fw-bold mb-1">Đăng nhập để giữ chỗ và mua vé</p>
          <p className="small text-secondary mb-0">
            Bạn có thể xem trước sơ đồ khu vực và ghế bên dưới, sau đó đăng nhập ở khung bên phải
            để chọn vé.
          </p>
        </div>
      ) : null}

      {saleState === "ON_SALE" && userState === "UNVERIFIED" ? (
        <div className="tc-callout mb-4 d-flex flex-wrap align-items-center justify-content-between gap-3" role="alert">
          <div>
            <strong className="d-block mb-1">Tài khoản chưa xác minh email</strong>
            <span>
              Vui lòng xác minh địa chỉ email bằng mã OTP 6 số trước khi giữ chỗ và thanh toán vé.
            </span>
          </div>
          <Link
            href="/verify-email"
            className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
          >
            Xác minh email ngay
          </Link>
        </div>
      ) : null}

      {saleState === "ON_SALE" && userState === "VERIFIED" && hasActiveHold ? (
        <div
          className="mb-4 p-3 d-flex flex-wrap align-items-center justify-content-between gap-3"
          style={{
            backgroundColor: "var(--gray-bg)",
            color: "var(--black)",
            border: "1px solid var(--black)",
          }}
          role="status"
        >
          <div>
            <strong className="d-block mb-1">Bạn đang có một lượt giữ chỗ đang hoạt động</strong>
            <span className="small">
              {activeHoldEventId === eventId
                ? "Mỗi tài khoản chỉ giữ tối đa 1 lượt tại một thời điểm. Hãy tiếp tục thanh toán hoặc hủy lượt giữ chỗ ở thanh đếm ngược phía trên."
                : "Bạn đang giữ vé ở một sự kiện khác. Hãy hoàn tất thanh toán hoặc hủy lượt giữ chỗ ở thanh đếm ngược phía trên để đặt vé mới."}
            </span>
          </div>
          <Link
            href="/checkout"
            className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
          >
            Đi tới thanh toán
          </Link>
        </div>
      ) : null}

      {zones.length === 0 ? (
        <div className="tc-panel text-center py-5">
          <p className="text-secondary mb-0">Sự kiện chưa cấu hình khu vực vé.</p>
        </div>
      ) : (
        <div className="row g-4 align-items-start">
          {/* Left column: zone tabs + standing/seated picker */}
          <div className="col-lg-8">
            <div className="mb-3">
              <p className="small fw-bold text-uppercase text-secondary mb-2">
                1. Chọn khu vực vé ({zones.length})
              </p>
              <div className="tc-zone-tabs" role="tablist" aria-label="Danh sách khu vực vé">
                {zones.map((zone, zoneIndex) => {
                  const isActive = activeZone?.id === zone.id;
                  const pickedCount = selectedCountByZone.get(zone.id) ?? 0;
                  const soldOut = zone.availableQuantity <= 0;

                  return (
                    <button
                      key={zone.id}
                      ref={(el) => {
                        zoneTabRefs.current[zone.id] = el;
                      }}
                      id={`zone-tab-${zone.id}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-controls={`zone-panel-${zone.id}`}
                      tabIndex={isActive ? 0 : -1}
                      className={`tc-zone-tab${isActive ? " is-active" : ""}`}
                      onClick={() => setActiveZoneId(zone.id)}
                      onKeyDown={(e) => handleZoneTabKeyDown(e, zoneIndex)}
                    >
                      <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                        <span className="fw-bold small text-truncate">{zone.name}</span>
                        {pickedCount > 0 ? (
                          <span className="badge bg-danger tc-tabular">{pickedCount}</span>
                        ) : null}
                      </div>
                      <div className="small fw-bold tc-tabular">
                        {formatVnd(zone.price)}
                      </div>
                      <div className="small text-secondary tc-tabular mt-1">
                        {zone.type === "SEATED" ? "Ghế ngồi" : "Vé đứng"} ·{" "}
                        {soldOut ? "Hết vé" : `Còn ${zone.availableQuantity.toLocaleString("vi-VN")}`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeZone ? (
              <div
                id={`zone-panel-${activeZone.id}`}
                className="tc-panel"
                role="tabpanel"
                aria-labelledby={`zone-tab-${activeZone.id}`}
              >
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom">
                  <div>
                    <h3 className="h5 fw-bold mb-1">{activeZone.name}</h3>
                    <p className="small text-secondary mb-0 tc-tabular">
                      {activeZone.type === "SEATED" ? "Khu ghế ngồi" : "Khu vé đứng"} · Còn{" "}
                      <strong>{activeZone.availableQuantity.toLocaleString("vi-VN")}</strong> /{" "}
                      {activeZone.totalSeats.toLocaleString("vi-VN")} chỗ trống
                    </p>
                  </div>
                  <span className="tc-price fs-5 tc-tabular">{formatVnd(activeZone.price)}</span>
                </div>

                {activeZone.type === "STANDING" ? (
                  <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 py-2">
                    <div>
                      <p className="fw-semibold mb-1">Số lượng vé đứng</p>
                      <p className="small text-secondary mb-0">
                        Có thể kết hợp nhiều khu vực trong cùng một lượt chọn.
                      </p>
                    </div>
                    <div className="d-flex align-items-center gap-2">
                      <button
                        type="button"
                        className="btn btn-tc-outline tc-stepper-btn"
                        aria-label={`Giảm số lượng khu ${activeZone.name}`}
                        disabled={!canSelect || (standingQuantities[activeZone.id] ?? 0) <= 0}
                        onClick={() => updateStandingQuantity(activeZone, -1)}
                      >
                        <i className="fa-solid fa-minus" aria-hidden="true" />
                      </button>
                      <span
                        className="px-3 fw-bold fs-5 tc-tabular text-center"
                        style={{ minWidth: 48 }}
                        aria-live="polite"
                      >
                        {Math.min(
                          standingQuantities[activeZone.id] ?? 0,
                          activeZone.availableQuantity,
                        )}
                      </span>
                      <button
                        type="button"
                        className="btn btn-tc-outline tc-stepper-btn"
                        aria-label={`Tăng số lượng khu ${activeZone.name}`}
                        disabled={
                          !canSelect ||
                          remainingAllowance <= 0 ||
                          (standingQuantities[activeZone.id] ?? 0) >= activeZone.availableQuantity
                        }
                        onClick={() => updateStandingQuantity(activeZone, 1)}
                      >
                        <i className="fa-solid fa-plus" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    {canSelect && activeZone.availableQuantity > 0 ? (
                      <div className="tc-best-seat-bar mb-3">
                        <span className="small fw-semibold text-dark">
                          <i className="fa-solid fa-wand-magic-sparkles text-danger me-2" aria-hidden="true" />
                          Chọn nhanh ghế đẹp liền kề:
                        </span>
                        <div className="d-flex flex-wrap gap-2">
                          {[1, 2, 3, 4].map((qty) => (
                            <button
                              key={qty}
                              type="button"
                              className="btn btn-tc-outline btn-sm px-3 tc-tabular"
                              disabled={qty > activeZone.availableQuantity}
                              onClick={() => handleQuickPickBestSeats(activeZone, qty)}
                            >
                              {qty} ghế
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <div className="tc-seat-stage" aria-hidden="true">
                      Sân khấu
                    </div>

                    {activeZone.seatRows.length === 0 ? (
                      <p className="text-secondary small mb-0">Khu vực này chưa có sơ đồ ghế.</p>
                    ) : (
                      <div className="tc-seat-map-scroll">
                        {activeZone.seatRows.map((row) => {
                          const vip = isVipZoneName(activeZone.name);
                          return (
                            <div key={row.rowName} className="tc-seat-row">
                              <span className="tc-seat-row-label" aria-hidden="true">
                                {row.rowName}
                              </span>
                              {row.seats.map((seat) => {
                                const isSelected = effectiveSeatSet.has(seat.id);
                                const isAvailable = seat.status === "AVAILABLE";
                                const seatClasses = ["tc-seat", "tc-tabular"];
                                if (vip && (isAvailable || isSelected)) {
                                  seatClasses.push("tc-seat-vip");
                                }
                                if (isSelected) {
                                  seatClasses.push("tc-seat-selected");
                                } else if (seat.status === "HELD") {
                                  seatClasses.push("tc-seat-held");
                                } else if (seat.status === "SOLD") {
                                  seatClasses.push("tc-seat-sold");
                                }
                                if (!canSelect && isAvailable) {
                                  seatClasses.push("tc-seat-readonly");
                                }

                                return (
                                  <button
                                    key={seat.id}
                                    type="button"
                                    className={seatClasses.join(" ")}
                                    disabled={!isAvailable || !canSelect}
                                    aria-pressed={isSelected}
                                    aria-label={getSeatAriaLabel(seat, isSelected)}
                                    onClick={() => toggleSeat(seat.id)}
                                  >
                                    {seat.label}
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Seat Legend (SPEC §4.1 exact states) */}
                    <div
                      className="d-flex flex-wrap align-items-center gap-3 pt-3 mt-3 border-top small text-secondary"
                      aria-label="Chú thích trạng thái ghế"
                    >
                      <span className="d-inline-flex align-items-center gap-2">
                        <span
                          className="tc-seat-legend-swatch tc-seat-legend-available"
                          aria-hidden="true"
                        />
                        Ghế trống
                      </span>
                      <span className="d-inline-flex align-items-center gap-2">
                        <span
                          className="tc-seat-legend-swatch tc-seat-legend-selected"
                          aria-hidden="true"
                        />
                        Đang chọn
                      </span>
                      {isVipZoneName(activeZone.name) ? (
                        <span className="d-inline-flex align-items-center gap-2">
                          <span
                            className="tc-seat-legend-swatch tc-seat-legend-vip"
                            aria-hidden="true"
                          />
                          Khu VIP
                        </span>
                      ) : null}
                      <span className="d-inline-flex align-items-center gap-2">
                        <span
                          className="tc-seat-legend-swatch tc-seat-legend-held"
                          aria-hidden="true"
                        />
                        Đang giữ
                      </span>
                      <span className="d-inline-flex align-items-center gap-2">
                        <span
                          className="tc-seat-legend-swatch tc-seat-legend-sold"
                          aria-hidden="true"
                        />
                        Đã bán
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Right column: live selection summary */}
          <div className="col-lg-4">
            <aside
              className="tc-panel tc-panel-accent tc-booking-sidebar-sticky"
              aria-label="Tóm tắt vé đã chọn"
            >
              <div className="d-flex align-items-center justify-content-between mb-3">
                <h3 className="h5 fw-bold mb-0">Vé đã chọn</h3>
                <span className="small fw-bold tc-tabular">
                  {totalSelected} / {MAX_HOLD_TICKETS} vé
                </span>
              </div>

              {totalSelected === 0 ? (
                <p className="small text-secondary py-3 border-top border-bottom mb-3">
                  Chưa chọn vé nào. Hãy chọn ghế trống hoặc số lượng vé đứng ở khu vực bên trái.
                </p>
              ) : (
                <ul className="list-unstyled border-top border-bottom py-2 mb-3 d-flex flex-column gap-2">
                  {effectiveSeatIds.map((seatId) => {
                    const entry = seatLookup.get(seatId);
                    if (!entry) return null;
                    return (
                      <li
                        key={seatId}
                        className="d-flex align-items-center justify-content-between gap-2 small"
                      >
                        <div>
                          <span className="fw-semibold">{entry.zone.name}</span>
                          <span className="text-secondary"> · Ghế {entry.seat.label}</span>
                        </div>
                        <div className="d-flex align-items-center gap-2">
                          <span className="fw-semibold tc-tabular">
                            {formatVnd(entry.zone.price)}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm border-0 p-0 text-secondary d-inline-flex align-items-center justify-content-center"
                            style={{ minHeight: 44, minWidth: 44 }}
                            aria-label={`Bỏ chọn ghế ${entry.seat.label}`}
                            onClick={() => toggleSeat(seatId)}
                          >
                            <i className="fa-solid fa-xmark" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}

                  {effectiveStandingItems.map(({ zone, quantity }) => (
                    <li
                      key={zone.id}
                      className="d-flex align-items-center justify-content-between gap-2 small"
                    >
                      <div>
                        <span className="fw-semibold">{zone.name}</span>
                        <span className="text-secondary tc-tabular"> × {quantity}</span>
                      </div>
                      <div className="d-flex align-items-center gap-2">
                        <span className="fw-semibold tc-tabular">
                          {formatVnd(zone.price * quantity)}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm border-0 p-0 text-secondary d-inline-flex align-items-center justify-content-center"
                          style={{ minHeight: 44, minWidth: 44 }}
                          aria-label={`Bỏ chọn khu ${zone.name}`}
                          onClick={() => updateStandingQuantity(zone, -quantity)}
                        >
                          <i className="fa-solid fa-xmark" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="d-flex align-items-baseline justify-content-between mb-2">
                <span className="text-secondary small">Tạm tính</span>
                <strong className="tc-price fs-4 tc-tabular">
                  {totalSelected === 0 ? formatCurrencyVnd(0) : formatVnd(subtotalAmount)}
                </strong>
              </div>

              <p className="small text-secondary mb-3">
                Tối đa {MAX_HOLD_TICKETS} vé / lượt · Giữ chỗ 10 phút sau khi máy chủ xác nhận.
              </p>

              {feedbackError ? (
                <FeedbackBanner
                  variant="danger"
                  message={feedbackError}
                  onDismiss={() => setFeedbackError(null)}
                  className="mb-3"
                />
              ) : null}

              {userState === "GUEST" ? (
                <Link
                  href={loginHref}
                  className="btn btn-tc-primary w-100 d-inline-flex align-items-center justify-content-center"
                >
                  Đăng nhập để giữ chỗ
                </Link>
              ) : userState === "UNVERIFIED" ? (
                <Link
                  href="/verify-email"
                  className="btn btn-tc-primary w-100 d-inline-flex align-items-center justify-content-center"
                >
                  Xác minh email để đặt vé
                </Link>
              ) : hasActiveHold ? (
                <Link
                  href="/checkout"
                  className="btn btn-tc-dark w-100 d-inline-flex align-items-center justify-content-center"
                >
                  Tiếp tục thanh toán
                </Link>
              ) : (
                <button
                  type="button"
                  className="btn btn-tc-primary w-100"
                  disabled={saleState !== "ON_SALE" || totalSelected === 0 || isPending}
                  onClick={handleCreateHold}
                >
                  {isPending ? "Đang giữ chỗ..." : "Giữ chỗ & Thanh toán"}
                </button>
              )}
            </aside>
          </div>
        </div>
      )}
    </section>
  );
}
