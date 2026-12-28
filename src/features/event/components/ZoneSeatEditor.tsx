"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { formatVnd } from "@/lib/money";
import {
  createZoneAction,
  deleteZoneAction,
  generateSeatsForZoneAction,
  updateZoneAction,
} from "../actions";
import type { EventZoneDetail } from "../queries";
import { MAX_SEATS_PER_ZONE } from "../seat-grid";
import type { EventStatus, ZoneType } from "../validators";

interface Props {
  orgId: string;
  eventId: string;
  eventStatus: EventStatus;
  zones: EventZoneDetail[];
}

const PREVIEW_SEAT_LIMIT = 120;

export function ZoneSeatEditor({ orgId, eventId, eventStatus, zones }: Props) {
  const router = useRouter();
  const canEditLayout = eventStatus === "DRAFT" || eventStatus === "REJECTED";
  const isPublished = eventStatus === "PUBLISHED";
  const isLockedAll = eventStatus === "PENDING_APPROVAL" || eventStatus === "CANCELLED";

  // New zone form state
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<ZoneType>("SEATED");
  const [newPrice, setNewPrice] = useState("200000");
  const [newCapacity, setNewCapacity] = useState("100");
  const [creating, setCreating] = useState(false);

  // Per-zone edit drafts
  const [editDrafts, setEditDrafts] = useState<
    Record<string, { name: string; price: string; capacity: string }>
  >({});
  const [gridInputs, setGridInputs] = useState<
    Record<string, { rows: string; seatsPerRow: string }>
  >({});
  const [expandedPreviewZoneId, setExpandedPreviewZoneId] = useState<string | null>(
    zones.find((z) => z.type === "SEATED" && z.seats.length > 0)?.id ?? null,
  );

  const [busyZoneId, setBusyZoneId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteZone, setConfirmDeleteZone] = useState<EventZoneDetail | null>(null);
  const [confirmRegenZone, setConfirmRegenZone] = useState<{
    zone: EventZoneDetail;
    rows: string;
    seatsPerRow: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  function getDraft(z: EventZoneDetail) {
    return (
      editDrafts[z.id] ?? {
        name: z.name,
        price: String(z.price),
        capacity: z.capacity != null ? String(z.capacity) : "",
      }
    );
  }

  function getGridInput(z: EventZoneDetail) {
    return gridInputs[z.id] ?? { rows: "5", seatsPerRow: "10" };
  }

  async function handleCreateZone(e: FormEvent) {
    e.preventDefault();
    if (!canEditLayout) return;
    setCreating(true);
    setFeedback(null);

    try {
      const res = await createZoneAction({
        orgId,
        eventId,
        name: newName,
        type: newType,
        priceInput: newPrice,
        capacityInput: newType === "STANDING" ? newCapacity : undefined,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
      } else {
        setNewName("");
        setFeedback({ type: "success", text: `Đã thêm khu vực "${newName.trim()}".` });
        router.refresh();
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveZone(z: EventZoneDetail) {
    if (isLockedAll) return;
    const draft = getDraft(z);
    setBusyZoneId(z.id);
    setFeedback(null);

    try {
      const res = await updateZoneAction(
        isPublished
          ? {
              orgId,
              eventId,
              zoneId: z.id,
              priceOnly: true,
              priceInput: draft.price,
            }
          : {
              orgId,
              eventId,
              zoneId: z.id,
              name: draft.name,
              priceInput: draft.price,
              capacityInput: z.type === "STANDING" ? draft.capacity : null,
            },
      );
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
      } else {
        setFeedback({
          type: "success",
          text: isPublished
            ? `Đã cập nhật giá vé khu vực "${z.name}".`
            : `Đã cập nhật khu vực "${draft.name}".`,
        });
        router.refresh();
      }
    } finally {
      setBusyZoneId(null);
    }
  }

  async function handleDeleteZone() {
    if (!confirmDeleteZone) return;
    setBusyZoneId(confirmDeleteZone.id);
    setModalError(null);
    setFeedback(null);
    try {
      const res = await deleteZoneAction({
        orgId,
        eventId,
        zoneId: confirmDeleteZone.id,
      });
      if (!res.ok) {
        setModalError(res.error);
      } else {
        setFeedback({ type: "success", text: `Đã xóa khu vực "${confirmDeleteZone.name}".` });
        setConfirmDeleteZone(null);
        router.refresh();
      }
    } finally {
      setBusyZoneId(null);
    }
  }

  async function executeGenerateSeats(
    zone: EventZoneDetail,
    rows: string,
    seatsPerRow: string,
    inModal = false,
  ) {
    setBusyZoneId(zone.id);
    setModalError(null);
    setFeedback(null);
    try {
      const res = await generateSeatsForZoneAction({
        orgId,
        eventId,
        zoneId: zone.id,
        rowsInput: rows,
        seatsPerRowInput: seatsPerRow,
      });
      if (!res.ok) {
        if (inModal) {
          setModalError(res.error);
        } else {
          setFeedback({ type: "error", text: res.error });
        }
      } else {
        setFeedback({
          type: "success",
          text: `Đã tạo ${res.data.seatCount.toLocaleString("vi-VN")} ghế cho khu "${zone.name}".`,
        });
        setExpandedPreviewZoneId(zone.id);
        setConfirmRegenZone(null);
        router.refresh();
      }
    } finally {
      setBusyZoneId(null);
    }
  }

  const totalCapacity = useMemo(
    () =>
      zones.reduce((sum, z) => sum + (z.type === "SEATED" ? z.seatCount : (z.capacity ?? 0)), 0),
    [zones],
  );

  return (
    <section className="tc-panel">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom">
        <div>
          <h2 className="h5 fw-bold mb-1">2. Khu vực vé &amp; sơ đồ ghế</h2>
          <div className="small text-secondary tc-tabular">
            {zones.length} khu vực · Tổng sức chứa: {totalCapacity.toLocaleString("vi-VN")} vé
          </div>
        </div>
      </div>

      {feedback ? (
        <div
          role="alert"
          className={`mb-3 p-3 border small ${
            feedback.type === "error"
              ? "border-danger bg-danger-subtle text-danger-emphasis"
              : "border-success bg-success-subtle text-success-emphasis"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {isPublished ? (
        <div className="p-3 border bg-light small mb-3">
          Sau khi công khai, cấu trúc khu vực và sơ đồ ghế được khóa cứng. Bạn chỉ có thể cập nhật{" "}
          <strong>giá vé</strong> từng khu.
        </div>
      ) : null}

      {canEditLayout ? (
        <form onSubmit={handleCreateZone} className="border p-3 mb-4 bg-light">
          <div className="fw-bold small text-uppercase mb-3">Thêm khu vực mới</div>
          <div className="row g-2">
            <div className="col-md-5">
              <label htmlFor="new-zone-name" className="form-label small fw-bold">
                Tên khu vực
              </label>
              <input
                id="new-zone-name"
                type="text"
                className="form-control"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="VD: VIP A, Fanzone..."
                maxLength={120}
                required
              />
            </div>
            <div className="col-md-4">
              <label htmlFor="new-zone-type" className="form-label small fw-bold">
                Loại khu vực
              </label>
              <select
                id="new-zone-type"
                className="form-select"
                value={newType}
                onChange={(e) => setNewType(e.target.value as ZoneType)}
              >
                <option value="SEATED">Có ghế ngồi (SEATED)</option>
                <option value="STANDING">Đứng tự do (STANDING)</option>
              </select>
            </div>
            <div className="col-md-3">
              <label htmlFor="new-zone-price" className="form-label small fw-bold">
                Giá vé (VND)
              </label>
              <input
                id="new-zone-price"
                type="text"
                inputMode="numeric"
                className="form-control tc-tabular"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                required
              />
            </div>

            {newType === "STANDING" ? (
              <div className="col-md-5">
                <label htmlFor="new-zone-capacity" className="form-label small fw-bold">
                  Sức chứa (1–10.000.000)
                </label>
                <input
                  id="new-zone-capacity"
                  type="text"
                  inputMode="numeric"
                  className="form-control tc-tabular"
                  value={newCapacity}
                  onChange={(e) => setNewCapacity(e.target.value)}
                  required
                />
              </div>
            ) : (
              <div className="col-md-5 d-flex align-items-end">
                <span className="small text-secondary pb-2">
                  Sau khi thêm khu, tạo sơ đồ hàng × ghế bên dưới.
                </span>
              </div>
            )}

            <div className="col-md-7 d-flex align-items-end justify-content-end">
              <button type="submit" className="btn btn-tc-dark px-4" disabled={creating}>
                {creating ? "Đang thêm..." : "Thêm khu vực"}
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {zones.length === 0 ? (
        <div className="p-4 border text-center text-secondary small">
          Chưa có khu vực vé nào. Thêm ít nhất 1 khu vực trước khi gửi duyệt.
        </div>
      ) : (
        <div className="d-flex flex-column gap-3">
          {zones.map((z) => {
            const draft = getDraft(z);
            const grid = getGridInput(z);
            const isBusy = busyZoneId === z.id;
            const rowsNum = Number.parseInt(grid.rows, 10);
            const colsNum = Number.parseInt(grid.seatsPerRow, 10);
            const plannedTotal =
              Number.isFinite(rowsNum) && Number.isFinite(colsNum) && rowsNum > 0 && colsNum > 0
                ? rowsNum * colsNum
                : 0;

            // Group seats by row for preview
            const showPreview = expandedPreviewZoneId === z.id && z.seats.length > 0;
            const previewSeats = showPreview ? z.seats.slice(0, PREVIEW_SEAT_LIMIT) : [];
            const rowsMap = new Map<string, typeof previewSeats>();
            for (const s of previewSeats) {
              const list = rowsMap.get(s.rowName) ?? [];
              list.push(s);
              rowsMap.set(s.rowName, list);
            }

            return (
              <div key={z.id} className="border p-3 bg-white">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <div className="d-flex align-items-center gap-2 flex-wrap">
                    <span className="fw-bold">{z.name}</span>
                    <span className="tc-pill">
                      {z.type === "SEATED" ? "Có ghế ngồi" : "Đứng tự do"}
                    </span>
                    <span className="tc-price small">{formatVnd(z.price)}</span>
                  </div>
                  <span className="small text-secondary tc-tabular">
                    {z.type === "SEATED"
                      ? `${z.seatCount.toLocaleString("vi-VN")} ghế`
                      : `Sức chứa ${(z.capacity ?? 0).toLocaleString("vi-VN")} (đã bán ${z.soldQuantity}, giữ ${z.heldQuantity})`}
                  </span>
                </div>

                {!isLockedAll ? (
                  <div className="row g-2 align-items-end mb-3">
                    <div className="col-md-4">
                      <label htmlFor={`z-name-${z.id}`} className="form-label small fw-bold">
                        Tên khu
                      </label>
                      <input
                        id={`z-name-${z.id}`}
                        type="text"
                        className="form-control"
                        value={draft.name}
                        disabled={!canEditLayout || isBusy}
                        onChange={(e) =>
                          setEditDrafts((prev) => ({
                            ...prev,
                            [z.id]: { ...draft, name: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <div className="col-md-3">
                      <label htmlFor={`z-price-${z.id}`} className="form-label small fw-bold">
                        Giá (VND)
                      </label>
                      <input
                        id={`z-price-${z.id}`}
                        type="text"
                        inputMode="numeric"
                        className="form-control tc-tabular"
                        value={draft.price}
                        disabled={isBusy}
                        onChange={(e) =>
                          setEditDrafts((prev) => ({
                            ...prev,
                            [z.id]: { ...draft, price: e.target.value },
                          }))
                        }
                      />
                    </div>
                    {z.type === "STANDING" ? (
                      <div className="col-md-2">
                        <label htmlFor={`z-cap-${z.id}`} className="form-label small fw-bold">
                          Sức chứa
                        </label>
                        <input
                          id={`z-cap-${z.id}`}
                          type="text"
                          inputMode="numeric"
                          className="form-control tc-tabular"
                          value={draft.capacity}
                          disabled={!canEditLayout || isBusy}
                          onChange={(e) =>
                            setEditDrafts((prev) => ({
                              ...prev,
                              [z.id]: { ...draft, capacity: e.target.value },
                            }))
                          }
                        />
                      </div>
                    ) : null}

                    <div className="col d-flex gap-2 justify-content-end">
                      <button
                        type="button"
                        className="btn btn-tc-dark btn-sm px-3"
                        disabled={isBusy}
                        onClick={() => handleSaveZone(z)}
                      >
                        {isPublished ? "Lưu giá" : "Lưu"}
                      </button>
                      {canEditLayout ? (
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm px-3"
                          style={{ borderRadius: 0, minHeight: 44 }}
                          disabled={isBusy}
                          onClick={() => {
                            setModalError(null);
                            setConfirmDeleteZone(z);
                          }}
                        >
                          Xóa
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {z.type === "SEATED" ? (
                  <div className="border-top pt-3 mt-2">
                    {canEditLayout ? (
                      <div className="row g-2 align-items-end mb-3">
                        <div className="col-4">
                          <label htmlFor={`z-rows-${z.id}`} className="form-label small fw-bold">
                            Số hàng (1–1000)
                          </label>
                          <input
                            id={`z-rows-${z.id}`}
                            type="text"
                            inputMode="numeric"
                            className="form-control tc-tabular"
                            value={grid.rows}
                            disabled={isBusy}
                            onChange={(e) =>
                              setGridInputs((prev) => ({
                                ...prev,
                                [z.id]: { ...grid, rows: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div className="col-4">
                          <label htmlFor={`z-cols-${z.id}`} className="form-label small fw-bold">
                            Ghế/hàng (1–1000)
                          </label>
                          <input
                            id={`z-cols-${z.id}`}
                            type="text"
                            inputMode="numeric"
                            className="form-control tc-tabular"
                            value={grid.seatsPerRow}
                            disabled={isBusy}
                            onChange={(e) =>
                              setGridInputs((prev) => ({
                                ...prev,
                                [z.id]: { ...grid, seatsPerRow: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div className="col-4">
                          <button
                            type="button"
                            className="btn btn-tc-outline w-100"
                            disabled={isBusy || plannedTotal === 0 || plannedTotal > MAX_SEATS_PER_ZONE}
                            onClick={() => {
                              if (z.seatCount > 0) {
                                setModalError(null);
                                setConfirmRegenZone({
                                  zone: z,
                                  rows: grid.rows,
                                  seatsPerRow: grid.seatsPerRow,
                                });
                              } else {
                                void executeGenerateSeats(z, grid.rows, grid.seatsPerRow, false);
                              }
                            }}
                          >
                            {z.seatCount > 0 ? "Tạo lại ghế" : "Tạo sơ đồ"}
                          </button>
                        </div>
                        <div className="col-12 small tc-tabular">
                          {plannedTotal > MAX_SEATS_PER_ZONE ? (
                            <span className="text-danger">
                              Tổng {plannedTotal.toLocaleString("vi-VN")} ghế vượt quá giới hạn{" "}
                              {MAX_SEATS_PER_ZONE.toLocaleString("vi-VN")} ghế/khu.
                            </span>
                          ) : (
                            <span className="text-secondary">
                              Dự kiến tạo: {plannedTotal.toLocaleString("vi-VN")} ghế (tối đa{" "}
                              {MAX_SEATS_PER_ZONE.toLocaleString("vi-VN")}).
                            </span>
                          )}
                        </div>
                      </div>
                    ) : null}

                    {z.seatCount === 0 ? (
                      <div className="small text-danger">
                        Khu ngồi chưa có ghế. Bắt buộc tạo ít nhất 1 ghế trước khi gửi duyệt.
                      </div>
                    ) : (
                      <div>
                        <button
                          type="button"
                          className="btn btn-link p-0 text-dark small fw-bold text-decoration-none"
                          style={{ minHeight: 44 }}
                          onClick={() =>
                            setExpandedPreviewZoneId(showPreview ? null : z.id)
                          }
                        >
                          <i
                            className={`fa-solid ${showPreview ? "fa-chevron-up" : "fa-chevron-down"} me-2`}
                            aria-hidden="true"
                          />
                          {showPreview
                            ? "Ẩn xem trước sơ đồ ghế"
                            : `Xem trước sơ đồ ghế (${z.seatCount.toLocaleString("vi-VN")} ghế)`}
                        </button>

                        {showPreview ? (
                          <div className="mt-2 p-3 border bg-light overflow-auto">
                            <div className="d-flex flex-column gap-2">
                              {Array.from(rowsMap.entries()).map(([rowName, rowSeats]) => (
                                <div key={rowName} className="d-flex align-items-center gap-1">
                                  <span
                                    className="small fw-bold text-secondary tc-tabular"
                                    style={{ width: 32, flexShrink: 0 }}
                                  >
                                    {rowName}
                                  </span>
                                  <div className="d-flex gap-1">
                                    {rowSeats.map((s) => (
                                      <span
                                        key={s.id}
                                        className={`tc-seat tc-tabular ${
                                          s.status === "SOLD"
                                            ? "tc-seat-sold"
                                            : s.status === "HELD"
                                              ? "tc-seat-held"
                                              : ""
                                        }`}
                                        style={{ cursor: "default" }}
                                        title={`${s.label} (${s.status})`}
                                      >
                                        {s.label}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                            {z.seatCount > PREVIEW_SEAT_LIMIT ? (
                              <div className="small text-secondary mt-2">
                                Đang hiển thị {PREVIEW_SEAT_LIMIT} /{" "}
                                {z.seatCount.toLocaleString("vi-VN")} ghế đầu tiên.
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteZone !== null}
        title="Xóa khu vực vé"
        description={
          confirmDeleteZone ? (
            <span>
              Bạn có chắc chắn muốn xóa khu vực <strong>{confirmDeleteZone.name}</strong> cùng toàn
              bộ ghế thuộc khu vực này?
            </span>
          ) : null
        }
        confirmLabel="Xóa khu vực"
        variant="danger"
        loading={busyZoneId !== null}
        onConfirm={handleDeleteZone}
        onClose={() => {
          if (!busyZoneId) {
            setModalError(null);
            setConfirmDeleteZone(null);
          }
        }}
      >
        {modalError ? (
          <div role="alert" className="alert alert-danger rounded-0 py-2 px-3 small mt-2 mb-0">
            {modalError}
          </div>
        ) : null}
      </ConfirmModal>

      <ConfirmModal
        open={confirmRegenZone !== null}
        title="Tạo lại sơ đồ ghế"
        description={
          confirmRegenZone ? (
            <span>
              Thao tác này sẽ thay thế toàn bộ{" "}
              <strong>{confirmRegenZone.zone.seatCount.toLocaleString("vi-VN")} ghế</strong> hiện có
              của khu <strong>{confirmRegenZone.zone.name}</strong> bằng sơ đồ mới (
              {confirmRegenZone.rows} hàng × {confirmRegenZone.seatsPerRow} ghế).
            </span>
          ) : null
        }
        confirmLabel="Tạo lại sơ đồ"
        variant="dark"
        loading={busyZoneId !== null}
        onConfirm={() => {
          if (confirmRegenZone) {
            return executeGenerateSeats(
              confirmRegenZone.zone,
              confirmRegenZone.rows,
              confirmRegenZone.seatsPerRow,
              true,
            );
          }
        }}
        onClose={() => {
          if (!busyZoneId) {
            setModalError(null);
            setConfirmRegenZone(null);
          }
        }}
      >
        {modalError ? (
          <div role="alert" className="alert alert-danger rounded-0 py-2 px-3 small mt-2 mb-0">
            {modalError}
          </div>
        ) : null}
      </ConfirmModal>
    </section>
  );
}
