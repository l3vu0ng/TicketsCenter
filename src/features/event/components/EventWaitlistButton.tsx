"use client";

import { type FormEvent, useState, useTransition } from "react";
import { EditorialModal } from "@/components/EditorialModal";
import { joinEventWaitlistAction } from "../waitlist-actions";

export interface EventWaitlistButtonProps {
  eventId: string;
  eventTitle: string;
  soldOutZones: Array<{ id: string; name: string }>;
  defaultEmail?: string;
  defaultName?: string;
}

export function EventWaitlistButton({
  eventId,
  eventTitle,
  soldOutZones,
  defaultEmail = "",
  defaultName = "",
}: EventWaitlistButtonProps) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(defaultEmail);
  const [fullName, setFullName] = useState(defaultName);
  const [zoneId, setZoneId] = useState(soldOutZones[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await joinEventWaitlistAction({
        eventId,
        zoneId: zoneId || null,
        email,
        fullName,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      setSuccessMsg(
        res.data.alreadyRegistered
          ? "Email này đã có trong danh sách chờ của sự kiện. Chúng tôi sẽ báo ngay khi có vé trống."
          : "Đăng ký danh sách chờ thành công! Chúng tôi sẽ gửi email ngay khi có ghế trống.",
      );
    });
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-tc-outline px-3 d-inline-flex align-items-center gap-2"
        onClick={() => {
          setError(null);
          setSuccessMsg(null);
          setOpen(true);
        }}
      >
        <i className="fa-regular fa-bell" aria-hidden="true" />
        <span>Nhận thông báo khi có vé trống</span>
      </button>

      <EditorialModal
        open={open}
        title="Đăng ký danh sách chờ (Waitlist)"
        variant="dark"
        busy={isPending}
        onClose={() => {
          if (!isPending) setOpen(false);
        }}
      >
        <form onSubmit={handleSubmit}>
          <div className="px-4 py-3 d-flex flex-column gap-3">
            <p className="small text-secondary mb-0">
              Để lại email cho sự kiện <strong className="text-dark">{eventTitle}</strong>. Khi có
              ghế nhả giữ chỗ hoặc vé hoàn, hệ thống sẽ ưu tiên gửi thông báo đến bạn.
            </p>

            {error ? (
              <div className="alert alert-danger py-2 small mb-0" role="alert">
                {error}
              </div>
            ) : null}

            {successMsg ? (
              <div className="alert alert-success py-2 small mb-0" role="status">
                {successMsg}
              </div>
            ) : null}

            {soldOutZones.length > 0 ? (
              <div>
                <label htmlFor="waitlist-zone" className="form-label small fw-semibold">
                  Khu vực quan tâm
                </label>
                <select
                  id="waitlist-zone"
                  className="form-select"
                  value={zoneId}
                  disabled={isPending}
                  onChange={(e) => setZoneId(e.target.value)}
                >
                  <option value="">Bất kỳ khu vực nào có vé</option>
                  {soldOutZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div>
              <label htmlFor="waitlist-name" className="form-label small fw-semibold">
                Họ và tên *
              </label>
              <input
                id="waitlist-name"
                type="text"
                className="form-control"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nguyễn Văn A"
                disabled={isPending}
                required
              />
            </div>

            <div>
              <label htmlFor="waitlist-email" className="form-label small fw-semibold">
                Email nhận thông báo *
              </label>
              <input
                id="waitlist-email"
                type="email"
                className="form-control"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                disabled={isPending}
                required
              />
            </div>
          </div>

          <div className="d-flex justify-content-end gap-2 px-4 py-3 border-top bg-light">
            <button
              type="button"
              className="btn btn-tc-outline px-4"
              disabled={isPending}
              onClick={() => setOpen(false)}
            >
              Đóng
            </button>
            {!successMsg ? (
              <button type="submit" className="btn btn-tc-primary px-4" disabled={isPending}>
                {isPending ? "Đang đăng ký..." : "Đăng ký nhận thông báo"}
              </button>
            ) : null}
          </div>
        </form>
      </EditorialModal>
    </>
  );
}
