"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { formatVnd } from "@/lib/money";
import { cancelHoldAction } from "../actions";

export interface HoldCountdownBarProps {
  holdId: string;
  eventId: string;
  currentEventId: string;
  eventTitle: string;
  expiresAtIso: string;
  serverNowIso: string;
  totalQuantity: number;
  subtotalAmount: number;
  hideCheckoutLink?: boolean;
}

function getRemainingSeconds(expiresAtMs: number, nowMs: number = Date.now()): number {
  return Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
}

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function HoldCountdownBar({
  holdId,
  eventId,
  currentEventId,
  eventTitle,
  expiresAtIso,
  serverNowIso,
  totalQuantity,
  subtotalAmount,
  hideCheckoutLink = false,
}: HoldCountdownBarProps) {
  const router = useRouter();
  const expiresAtMs = new Date(expiresAtIso).getTime();
  const serverNowMs = new Date(serverNowIso).getTime();
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    getRemainingSeconds(expiresAtMs, serverNowMs),
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const refreshedOnExpiryRef = useRef(false);

  useEffect(() => {
    refreshedOnExpiryRef.current = false;
    const clockOffsetMs = serverNowMs - Date.now();
    const initialRemaining = getRemainingSeconds(expiresAtMs, Date.now() + clockOffsetMs);
    setRemainingSeconds(initialRemaining);

    if (initialRemaining === 0) {
      refreshedOnExpiryRef.current = true;
      router.refresh();
      return;
    }

    const timer = window.setInterval(() => {
      const next = getRemainingSeconds(expiresAtMs, Date.now() + clockOffsetMs);
      setRemainingSeconds(next);
      if (next === 0 && !refreshedOnExpiryRef.current) {
        refreshedOnExpiryRef.current = true;
        window.clearInterval(timer);
        router.refresh();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [expiresAtMs, serverNowMs, router]);

  function handleConfirmCancel() {
    setCancelError(null);
    startTransition(async () => {
      const result = await cancelHoldAction({ holdId });
      if (!result.ok) {
        setCancelError(result.error);
        return;
      }
      setModalOpen(false);
      router.refresh();
    });
  }

  const isExpired = remainingSeconds <= 0;
  const isOtherEvent = eventId !== currentEventId;

  return (
    <>
      <div className="tc-hold-bar-sticky" role="region" aria-label="Lượt giữ chỗ hiện tại">
        <div className="tc-hold-timer">
          <div className="container d-flex flex-wrap align-items-center justify-content-between gap-3 px-0">
            <div className="d-flex flex-wrap align-items-center gap-3">
              <div className="d-flex align-items-center gap-2">
                <i className="fa-regular fa-clock text-danger" aria-hidden="true" />
                <span className="small text-uppercase fw-bold">Đang giữ chỗ</span>
                <span
                  className="tc-hold-timer-clock"
                  role="timer"
                  aria-label="Thời gian giữ chỗ còn lại"
                >
                  {isExpired ? "00:00" : formatCountdown(remainingSeconds)}
                </span>
              </div>

              <div className="small tc-tabular text-light opacity-75">
                {totalQuantity} vé · {formatVnd(subtotalAmount)}
                {isOtherEvent ? (
                  <>
                    {" · "}
                    <Link
                      href={`/events/${eventId}`}
                      className="text-white text-decoration-underline"
                    >
                      {eventTitle}
                    </Link>
                  </>
                ) : null}
              </div>
            </div>

            <div className="d-flex flex-wrap align-items-center gap-2">
              {isExpired ? (
                <button
                  type="button"
                  className="btn btn-outline-light btn-sm px-3"
                  onClick={() => router.refresh()}
                >
                  Cập nhật lại
                </button>
              ) : (
                <>
                  {!hideCheckoutLink ? (
                    <Link
                      href="/checkout"
                      className="btn btn-tc-primary px-3 d-inline-flex align-items-center"
                    >
                      Tiếp tục thanh toán
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-outline-light px-3"
                    onClick={() => {
                      setCancelError(null);
                      setModalOpen(true);
                    }}
                  >
                    Hủy giữ chỗ
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={modalOpen}
        title="Hủy lượt giữ chỗ hiện tại?"
        description="Toàn bộ ghế và số lượng vé bạn đang giữ sẽ được giải phóng ngay lập tức cho người mua khác."
        confirmLabel="Xác nhận hủy giữ chỗ"
        cancelLabel="Giữ lại"
        variant="danger"
        loading={isPending}
        onConfirm={handleConfirmCancel}
        onClose={() => {
          if (!isPending) {
            setCancelError(null);
            setModalOpen(false);
          }
        }}
      >
        {cancelError ? (
          <div className="alert alert-danger py-2 small mb-0" role="alert">
            {cancelError}
          </div>
        ) : null}
      </ConfirmModal>
    </>
  );
}
