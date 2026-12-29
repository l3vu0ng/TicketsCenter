"use client";

import type { Html5Qrcode } from "html5-qrcode";
import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { formatVnDateTime } from "@/lib/time";
import {
  type SerializedRecentCheckInLog,
  type SerializedScanOutcome,
  scanTicketAction,
} from "../actions";
import type { ScannerEventStats } from "../queries";
import {
  type CheckInDbResult,
  type CheckInWindowState,
  getCheckInDetailLabel,
} from "../validators";

type ScanMode = "camera" | "file" | "manual";

export interface QrScannerWorkbenchProps {
  event: {
    id: string;
    title: string;
    venueName: string;
    venueAddress: string;
    categoryName: string;
    organizationName: string;
    status: string;
    archivedAt: string | null;
    startTime: string;
    endTime: string;
    checkInOpenAt: string;
  };
  memberRole: "MANAGER" | "CHECK_IN_STAFF";
  windowOpen: boolean;
  windowState: CheckInWindowState;
  initialStats: ScannerEventStats;
  initialLogs: SerializedRecentCheckInLog[];
}

const SCAN_MODES: ScanMode[] = ["camera", "file", "manual"];
const SAME_CODE_DEBOUNCE_MS = 2500;

function mapCameraErrorMessage(err: unknown): string {
  const name = err instanceof Error ? err.name.toLowerCase() : "";
  const raw = err instanceof Error ? err.message.toLowerCase() : String(err ?? "").toLowerCase();

  if (
    name.includes("notallowed") ||
    name.includes("permission") ||
    raw.includes("permission") ||
    raw.includes("denied")
  ) {
    return "Trình duyệt chưa được cấp quyền dùng camera. Hãy cho phép quyền camera trong cài đặt trình duyệt rồi thử lại, hoặc chuyển sang tab Ảnh QR / Nhập mã.";
  }

  if (
    name.includes("notfound") ||
    name.includes("devicesnotfound") ||
    raw.includes("no camera") ||
    raw.includes("not found")
  ) {
    return "Không tìm thấy camera trên thiết bị này. Vui lòng chuyển sang tab Ảnh QR hoặc Nhập mã để tiếp tục soát vé.";
  }

  if (name.includes("notreadable") || name.includes("trackstart") || raw.includes("in use")) {
    return "Camera đang được ứng dụng khác sử dụng hoặc tạm thời không phản hồi. Hãy đóng ứng dụng khác rồi thử lại, hoặc chuyển sang tab Ảnh QR / Nhập mã.";
  }

  if (name.includes("security") || raw.includes("https") || raw.includes("secure context")) {
    return "Trình duyệt chỉ cho phép mở camera trên kết nối bảo mật (HTTPS). Vui lòng mở đúng địa chỉ bảo mật hoặc chuyển sang tab Ảnh QR / Nhập mã.";
  }

  return "Không thể khởi động camera. Vui lòng kiểm tra quyền truy cập camera của trình duyệt hoặc chuyển sang tab Ảnh QR / Nhập mã.";
}

const WINDOW_BADGE: Record<CheckInWindowState, { label: string; bg: string; color: string; border: string }> = {
  OPEN: { label: "Đang mở soát vé", bg: "#0f2e1c", color: "#86efac", border: "#15803d" },
  NOT_YET_OPEN: { label: "Chưa tới giờ mở cổng", bg: "#332406", color: "#fde68a", border: "#b45309" },
  ENDED: { label: "Đã kết thúc", bg: "#262626", color: "#d4d4d4", border: "#525252" },
  CANCELLED: { label: "Sự kiện đã hủy", bg: "#380b0e", color: "#fca5a5", border: "#e50914" },
  UNAVAILABLE: { label: "Chưa mở soát vé", bg: "#262626", color: "#d4d4d4", border: "#525252" },
};

function resultTone(result: CheckInDbResult): { bg: string; fg: string; border: string; badge: string } {
  if (result === "SUCCESS") {
    return { bg: "#0f2e1c", fg: "#dcfce7", border: "#22c55e", badge: "Hợp lệ" };
  }
  if (result === "ALREADY_USED") {
    return { bg: "#332406", fg: "#fef3c7", border: "#f59e0b", badge: "Đã dùng" };
  }
  return { bg: "#380b0e", fg: "#fee2e2", border: "#e50914", badge: "Từ chối" };
}

function playBeep(isSuccess: boolean, audioCtxRef: { current: AudioContext | null }) {
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;

    const ctx = audioCtxRef.current ?? new AudioCtor();
    audioCtxRef.current = ctx;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => undefined);
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isSuccess ? "sine" : "sawtooth";
    osc.frequency.setValueAtTime(isSuccess ? 880 : 220, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (isSuccess ? 0.14 : 0.24));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (isSuccess ? 0.15 : 0.25));
  } catch {
    // Autoplay or audio device restriction; silently ignore
  }
}

export function QrScannerWorkbench({
  event,
  memberRole,
  windowOpen,
  windowState,
  initialStats,
  initialLogs,
}: QrScannerWorkbenchProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const readerId = `tc-qr-reader-${safeId}`;
  const fileReaderId = `tc-qr-file-${safeId}`;

  const [mode, setMode] = useState<ScanMode>("camera");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const [outcome, setOutcome] = useState<SerializedScanOutcome | null>(null);
  const [stats, setStats] = useState<ScannerEventStats>(initialStats);
  const [recentLogs, setRecentLogs] = useState<SerializedRecentCheckInLog[]>(initialLogs);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cameraAttemptRef = useRef(0);
  const inFlightRef = useRef(false);
  const lastDecodedRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const audioCtxRef = useRef<AudioContext | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modeTabRefs = useRef<Record<ScanMode, HTMLButtonElement | null>>({
    camera: null,
    file: null,
    manual: null,
  });

  function handleModeTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, currentMode: ScanMode) {
    const index = SCAN_MODES.indexOf(currentMode);
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % SCAN_MODES.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + SCAN_MODES.length) % SCAN_MODES.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = SCAN_MODES.length - 1;
    }
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextMode = SCAN_MODES[nextIndex];
    if (!nextMode) return;
    setMode(nextMode);
    modeTabRefs.current[nextMode]?.focus();
  }

  const stopCamera = useCallback(async () => {
    cameraAttemptRef.current += 1;
    const instance = scannerRef.current;
    scannerRef.current = null;
    setCameraActive(false);
    setCameraStarting(false);
    if (!instance) return;
    try {
      await instance.stop();
    } catch {
      // Ignore if already stopped
    }
    try {
      instance.clear();
    } catch {
      // Ignore clear errors
    }
  }, []);

  const submitScan = useCallback(
    async (rawCode: string, fromCamera: boolean) => {
      const trimmed = rawCode.trim();
      if (!trimmed) {
        setActionError("Vui lòng nhập mã vé hoặc quét mã QR.");
        return;
      }

      if (fromCamera) {
        const nowMs = Date.now();
        if (
          lastDecodedRef.current.code === trimmed &&
          nowMs - lastDecodedRef.current.at < SAME_CODE_DEBOUNCE_MS
        ) {
          return;
        }
        if (inFlightRef.current) return;
        lastDecodedRef.current = { code: trimmed, at: nowMs };
      } else if (inFlightRef.current) {
        return;
      }

      inFlightRef.current = true;
      setSubmitting(true);
      setActionError(null);

      try {
        const res = await scanTicketAction({
          eventId: event.id,
          rawInput: trimmed,
        });

        if (!res.ok) {
          setActionError(res.error);
          if (soundEnabled) playBeep(false, audioCtxRef);
          return;
        }

        setOutcome(res.data.outcome);
        setStats(res.data.stats);
        setRecentLogs(res.data.recentLogs);
        if (soundEnabled) playBeep(res.data.outcome.ok, audioCtxRef);

        if (!fromCamera && mode === "manual") {
          setManualInput("");
        }
      } catch {
        setActionError("Mất kết nối tới máy chủ soát vé. Vui lòng thử lại.");
        if (soundEnabled) playBeep(false, audioCtxRef);
      } finally {
        inFlightRef.current = false;
        setSubmitting(false);
      }
    },
    [event.id, mode, soundEnabled],
  );

  const submitScanRef = useRef(submitScan);
  useEffect(() => {
    submitScanRef.current = submitScan;
  }, [submitScan]);

  const startCamera = useCallback(async () => {
    if (scannerRef.current || cameraStarting) return;
    const attemptId = ++cameraAttemptRef.current;
    setCameraError(null);
    setActionError(null);
    setCameraStarting(true);

    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (cameraAttemptRef.current !== attemptId) return;

      const container = document.getElementById(readerId);
      if (!container) {
        throw new Error("Không tìm thấy khung hiển thị camera.");
      }

      const instance = new Html5Qrcode(readerId);
      scannerRef.current = instance;

      await instance.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          void submitScanRef.current(decodedText, true);
        },
        () => {
          // Ignore per-frame decode misses
        },
      );
      if (cameraAttemptRef.current !== attemptId || scannerRef.current !== instance) {
        await instance.stop().catch(() => undefined);
        if (!scannerRef.current) {
          try {
            instance.clear();
          } catch {
            // Ignore clear errors
          }
        }
        return;
      }
      setCameraActive(true);
    } catch (err) {
      if (cameraAttemptRef.current !== attemptId) return;
      setCameraError(mapCameraErrorMessage(err));
      await stopCamera();
    } finally {
      if (cameraAttemptRef.current === attemptId) {
        setCameraStarting(false);
      }
    }
  }, [cameraStarting, readerId, stopCamera]);

  useEffect(() => {
    if (mode !== "camera") {
      void stopCamera();
    }
  }, [mode, stopCamera]);

  useEffect(() => {
    return () => {
      cameraAttemptRef.current += 1;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        void instance
          .stop()
          .catch(() => undefined)
          .finally(() => {
            try {
              instance.clear();
            } catch {
              // Ignore clear errors
            }
          });
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
    };
  }, []);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setActionError(null);
    setCameraError(null);

    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const fileScanner = new Html5Qrcode(fileReaderId);
      try {
        const decodedText = await fileScanner.scanFile(file, false);
        await submitScan(decodedText, false);
      } finally {
        try {
          fileScanner.clear();
        } catch {
          // Ignore cleanup errors
        }
      }
    } catch {
      setActionError("Không đọc được mã QR từ ảnh đã chọn. Vui lòng chọn ảnh rõ nét hơn.");
      if (soundEnabled) playBeep(false, audioCtxRef);
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleManualSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submitScan(manualInput, false);
  }

  const windowBadge = WINDOW_BADGE[windowState];
  const progressPct =
    stats.totalIssued > 0 ? Math.min(100, Math.round((stats.totalUsed / stats.totalIssued) * 100)) : 0;

  return (
    <div>
      {/* Header metadata */}
      <div className="mb-4 pb-3" style={{ borderBottom: "1px solid #333333" }}>
        <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
          <span
            className="px-2 py-1 small fw-bold text-uppercase"
            style={{
              background: windowBadge.bg,
              color: windowBadge.color,
              border: `1px solid ${windowBadge.border}`,
              fontSize: "0.7rem",
              letterSpacing: "0.06em",
            }}
          >
            {windowBadge.label}
          </span>
          {event.archivedAt ? (
            <span
              className="px-2 py-1 small fw-bold text-uppercase"
              style={{
                background: "#262626",
                color: "#e5e5e5",
                border: "1px solid #525252",
                fontSize: "0.7rem",
                letterSpacing: "0.06em",
              }}
            >
              Đã lưu trữ · Vé hợp lệ vẫn check-in
            </span>
          ) : null}
          <span
            className="px-2 py-1 small fw-bold text-uppercase"
            style={{
              background: "#191919",
              color: "#d4d4d4",
              border: "1px solid #333333",
              fontSize: "0.7rem",
              letterSpacing: "0.06em",
            }}
          >
            {memberRole === "MANAGER" ? "Quản lý" : "Nhân viên soát vé"}
          </span>
        </div>

        <h1 className="h4 fw-bold text-white mb-1">{event.title}</h1>
        <p className="small mb-0 tc-tabular" style={{ color: "#b5b5b5" }}>
          {event.organizationName} · {event.venueName} · Mở cổng:{" "}
          {formatVnDateTime(event.checkInOpenAt)} · Bắt đầu: {formatVnDateTime(event.startTime)} ·
          Kết thúc: {formatVnDateTime(event.endTime)}
        </p>
      </div>

      {!windowOpen ? (
        <div
          role="alert"
          className="mb-4 p-3 small"
          style={{
            background: "#332406",
            border: "1px solid #b45309",
            color: "#fef3c7",
          }}
        >
          <i className="fa-solid fa-clock me-2" aria-hidden="true" />
          {windowState === "CANCELLED"
            ? "Sự kiện đã hủy. Mọi lượt quét mới sẽ bị từ chối với trạng thái Sự kiện đã hủy."
            : "Ngoài giờ mở cổng (mở trước 60 phút và đóng khi sự kiện kết thúc). Mọi lượt quét mới sẽ bị từ chối."}
        </div>
      ) : null}

      <div className="row g-4 mb-4">
        {/* Left: 3-mode Scanner Controls */}
        <div className="col-lg-6">
          <section
            className="p-4 h-100"
            style={{ background: "#191919", border: "1px solid #333333" }}
          >
            <div className="d-flex flex-wrap gap-2 mb-3" role="tablist" aria-label="Chế độ soát vé">
              <button
                ref={(el) => {
                  modeTabRefs.current.camera = el;
                }}
                type="button"
                role="tab"
                aria-selected={mode === "camera"}
                tabIndex={mode === "camera" ? 0 : -1}
                className="btn px-3 flex-fill"
                style={{
                  minHeight: 44,
                  background: mode === "camera" ? "#e50914" : "#080808",
                  border: `1px solid ${mode === "camera" ? "#e50914" : "#333333"}`,
                  color: "#ffffff",
                  fontWeight: 600,
                }}
                onClick={() => setMode("camera")}
                onKeyDown={(e) => handleModeTabKeyDown(e, "camera")}
              >
                <i className="fa-solid fa-camera me-2" aria-hidden="true" />
                Camera
              </button>
              <button
                ref={(el) => {
                  modeTabRefs.current.file = el;
                }}
                type="button"
                role="tab"
                aria-selected={mode === "file"}
                tabIndex={mode === "file" ? 0 : -1}
                className="btn px-3 flex-fill"
                style={{
                  minHeight: 44,
                  background: mode === "file" ? "#e50914" : "#080808",
                  border: `1px solid ${mode === "file" ? "#e50914" : "#333333"}`,
                  color: "#ffffff",
                  fontWeight: 600,
                }}
                onClick={() => setMode("file")}
                onKeyDown={(e) => handleModeTabKeyDown(e, "file")}
              >
                <i className="fa-solid fa-image me-2" aria-hidden="true" />
                Ảnh QR
              </button>
              <button
                ref={(el) => {
                  modeTabRefs.current.manual = el;
                }}
                type="button"
                role="tab"
                aria-selected={mode === "manual"}
                tabIndex={mode === "manual" ? 0 : -1}
                className="btn px-3 flex-fill"
                style={{
                  minHeight: 44,
                  background: mode === "manual" ? "#e50914" : "#080808",
                  border: `1px solid ${mode === "manual" ? "#e50914" : "#333333"}`,
                  color: "#ffffff",
                  fontWeight: 600,
                }}
                onClick={() => setMode("manual")}
                onKeyDown={(e) => handleModeTabKeyDown(e, "manual")}
              >
                <i className="fa-solid fa-keyboard me-2" aria-hidden="true" />
                Nhập mã
              </button>
            </div>

            {/* Hidden container dedicated to image file scanning */}
            <div id={fileReaderId} className="d-none" aria-hidden="true" />

            {mode === "camera" ? (
              <div>
                <div
                  className="position-relative mb-3 d-flex align-items-center justify-content-center"
                  style={{
                    minHeight: 260,
                    background: "#080808",
                    border: "1px solid #333333",
                  }}
                >
                  <div id={readerId} className="w-100" />
                  {!cameraActive && !cameraStarting ? (
                    <div className="position-absolute text-center px-3" style={{ color: "#aaaaaa" }}>
                      <i className="fa-solid fa-qrcode fa-2x mb-2 d-block" aria-hidden="true" />
                      <span className="small">
                        Nhấn &ldquo;Bật camera&rdquo; để bắt đầu quét QR (tự động chống quét trùng liên tiếp).
                      </span>
                    </div>
                  ) : null}
                  {cameraStarting ? (
                    <div className="position-absolute text-center px-3 text-white small">
                      Đang mở camera…
                    </div>
                  ) : null}
                </div>

                <div className="d-flex gap-2 mb-3">
                  <button
                    type="button"
                    className="btn flex-fill fw-bold"
                    style={{
                      minHeight: 44,
                      background: cameraActive ? "#262626" : "#e50914",
                      border: `1px solid ${cameraActive ? "#333333" : "#e50914"}`,
                      color: "#ffffff",
                    }}
                    disabled={cameraActive || cameraStarting}
                    onClick={() => void startCamera()}
                  >
                    <i className="fa-solid fa-video me-2" aria-hidden="true" />
                    Bật camera
                  </button>
                  <button
                    type="button"
                    className="btn flex-fill fw-bold"
                    style={{
                      minHeight: 44,
                      background: "#080808",
                      border: "1px solid #333333",
                      color: "#ffffff",
                    }}
                    disabled={!cameraActive && !cameraStarting}
                    onClick={() => void stopCamera()}
                  >
                    <i className="fa-solid fa-stop me-2" aria-hidden="true" />
                    Tắt camera
                  </button>
                </div>

                {cameraError ? (
                  <div
                    role="alert"
                    className="p-3 small mb-2"
                    style={{ background: "#380b0e", border: "1px solid #e50914", color: "#fee2e2" }}
                  >
                    {cameraError}
                  </div>
                ) : null}
                <p className="small mb-0" style={{ color: "#aaaaaa" }}>
                  Camera cần quyền truy cập trình duyệt và kết nối HTTPS (hoặc localhost).
                </p>
              </div>
            ) : null}

            {mode === "file" ? (
              <div>
                <div
                  className="p-4 text-center mb-3"
                  style={{
                    minHeight: 220,
                    background: "#080808",
                    border: "1px dashed #555555",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    alignItems: "center",
                  }}
                >
                  <i className="fa-solid fa-file-image fa-2x mb-3" style={{ color: "#aaaaaa" }} aria-hidden="true" />
                  <label htmlFor="qr-file-upload" className="form-label text-white fw-semibold mb-2">
                    Chọn ảnh chứa mã QR trên thiết bị
                  </label>
                  <input
                    ref={fileInputRef}
                    id="qr-file-upload"
                    type="file"
                    accept="image/*"
                    className="form-control"
                    disabled={submitting}
                    onChange={(e) => void handleFileChange(e)}
                    style={{
                      maxWidth: 360,
                      minHeight: 44,
                      background: "#191919",
                      borderColor: "#333333",
                      color: "#ffffff",
                    }}
                  />
                  <span className="small mt-2" style={{ color: "#aaaaaa" }}>
                    Ảnh được giải mã trực tiếp trên trình duyệt, không tải lên máy chủ.
                  </span>
                </div>
              </div>
            ) : null}

            {mode === "manual" ? (
              <form onSubmit={handleManualSubmit}>
                <label htmlFor="manual-code-input" className="form-label small fw-semibold text-white">
                  Nhập mã vé (ví dụ: TC-ABC123) hoặc mã QR vé điện tử
                </label>
                <textarea
                  id="manual-code-input"
                  rows={5}
                  maxLength={4096}
                  autoComplete="off"
                  spellCheck={false}
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  disabled={submitting}
                  placeholder="TC-..."
                  className="form-control mb-3 tc-mono"
                  style={{
                    background: "#080808",
                    border: "1px solid #333333",
                    color: "#ffffff",
                    resize: "vertical",
                  }}
                />
                <button
                  type="submit"
                  className="btn w-100 fw-bold"
                  disabled={submitting || manualInput.trim().length === 0}
                  style={{
                    minHeight: 44,
                    background: "#e50914",
                    border: "1px solid #e50914",
                    color: "#ffffff",
                  }}
                >
                  {submitting ? "Đang kiểm tra…" : "Kiểm tra vé"}
                </button>
              </form>
            ) : null}

            {actionError ? (
              <div
                role="alert"
                className="mt-3 p-3 small"
                style={{ background: "#380b0e", border: "1px solid #e50914", color: "#fee2e2" }}
              >
                {actionError}
              </div>
            ) : null}

            <div
              className="mt-3 pt-3 d-flex align-items-center justify-content-between gap-2"
              style={{ borderTop: "1px solid #333333" }}
            >
              <label
                className="d-inline-flex align-items-center gap-2 small mb-0"
                style={{ minHeight: 44, color: "#d4d4d4" }}
              >
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                />
                Âm thanh báo kết quả
              </label>
              {submitting ? (
                <span className="small fw-semibold" style={{ color: "#ff4a53" }}>
                  Đang xác thực…
                </span>
              ) : null}
            </div>
          </section>
        </div>

        {/* Right: Result Banner + Progress Counter */}
        <div className="col-lg-6 d-flex flex-column gap-4">
          <section
            role="status"
            aria-live="polite"
            data-detail-code={outcome?.detailCode}
            className="p-4"
            style={
              outcome
                ? {
                    background: resultTone(outcome.result).bg,
                    border: `2px solid ${resultTone(outcome.result).border}`,
                    color: resultTone(outcome.result).fg,
                    minHeight: 230,
                  }
                : {
                    background: "#191919",
                    border: "1px solid #333333",
                    color: "#ffffff",
                    minHeight: 230,
                  }
            }
          >
            {!outcome ? (
              <div className="h-100 d-flex flex-column justify-content-center">
                <h2 className="h6 text-uppercase fw-bold mb-2" style={{ letterSpacing: "0.06em" }}>
                  Sẵn sàng soát vé
                </h2>
                <p className="small mb-0" style={{ color: "#b5b5b5" }}>
                  Quét mã QR vé điện tử hoặc nhập mã vé để xác thực và ghi nhận khách vào cửa một
                  lần duy nhất.
                </p>
              </div>
            ) : (
              <div>
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                  <span
                    className="small fw-bold text-uppercase px-2 py-1"
                    style={{
                      background: "rgba(0,0,0,0.35)",
                      border: "1px solid rgba(255,255,255,0.25)",
                      letterSpacing: "0.06em",
                    }}
                  >
                    {resultTone(outcome.result).badge}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm px-3"
                    style={{
                      minHeight: 44,
                      background: "rgba(0,0,0,0.3)",
                      border: "1px solid rgba(255,255,255,0.35)",
                      color: "#ffffff",
                    }}
                    onClick={() => {
                      setOutcome(null);
                      setActionError(null);
                    }}
                  >
                    Quét vé tiếp theo
                  </button>
                </div>

                <h2 className="h4 fw-bold mb-2 d-flex align-items-center gap-2">
                  <i
                    className={`fa-solid ${
                      outcome.result === "SUCCESS"
                        ? "fa-circle-check"
                        : outcome.result === "ALREADY_USED"
                          ? "fa-triangle-exclamation"
                          : "fa-circle-xmark"
                    }`}
                    aria-hidden="true"
                  />
                  <span>{getCheckInDetailLabel(outcome.detailCode)}</span>
                </h2>
                <p className="small mb-3">{outcome.message}</p>

                {outcome.detailCode !== "WRONG_EVENT" &&
                (outcome.buyerName || outcome.zoneName || outcome.seatLabel || outcome.usedAt) ? (
                  <dl
                    className="row g-2 mb-0 small pt-3"
                    style={{ borderTop: "1px solid rgba(255,255,255,0.2)" }}
                  >
                    {outcome.buyerName ? (
                      <>
                        <dt className="col-4 opacity-75">Người mua</dt>
                        <dd className="col-8 mb-0 fw-semibold">{outcome.buyerName}</dd>
                      </>
                    ) : null}
                    {outcome.zoneName || outcome.seatLabel ? (
                      <>
                        <dt className="col-4 opacity-75">Khu / Ghế</dt>
                        <dd className="col-8 mb-0 fw-semibold">
                          {[outcome.zoneName, outcome.seatLabel].filter(Boolean).join(" / ")}
                        </dd>
                      </>
                    ) : null}
                    {outcome.usedAt ? (
                      <>
                        <dt className="col-4 opacity-75">
                          {outcome.detailCode === "ALREADY_CHECKED_IN"
                            ? "Lần quét đầu"
                            : "Giờ vào cửa"}
                        </dt>
                        <dd className="col-8 mb-0 fw-semibold tc-tabular">
                          {formatVnDateTime(outcome.usedAt)}
                        </dd>
                      </>
                    ) : null}
                  </dl>
                ) : null}
              </div>
            )}
          </section>

          {/* Check-in progress */}
          <section
            className="p-4 flex-grow-1"
            style={{ background: "#191919", border: "1px solid #333333" }}
          >
            <div className="d-flex justify-content-between align-items-baseline mb-2">
              <h2 className="h6 text-uppercase fw-bold text-white mb-0" style={{ letterSpacing: "0.06em" }}>
                Tiến độ vào cửa
              </h2>
              <span className="h5 fw-bold text-white mb-0 tc-tabular">
                {stats.totalUsed.toLocaleString("vi-VN")} /{" "}
                {stats.totalIssued.toLocaleString("vi-VN")}{" "}
                <span className="small fw-normal" style={{ color: "#aaaaaa" }}>
                  ({progressPct}%)
                </span>
              </span>
            </div>

            <div
              className="mb-3"
              style={{ width: "100%", height: 10, background: "#080808", border: "1px solid #333333" }}
            >
              <div
                style={{
                  width: `${progressPct}%`,
                  height: "100%",
                  background: "#e50914",
                }}
              />
            </div>

            {stats.zones.length === 0 ? (
              <p className="small mb-0" style={{ color: "#aaaaaa" }}>
                Chưa có dữ liệu khu vực vé.
              </p>
            ) : (
              <div className="d-flex flex-column gap-2">
                {stats.zones.map((z) => {
                  const pct = z.issued > 0 ? Math.min(100, Math.round((z.used / z.issued) * 100)) : 0;
                  return (
                    <div key={z.zoneId} className="small">
                      <div className="d-flex justify-content-between mb-1">
                        <span className="text-white fw-semibold">{z.zoneName}</span>
                        <span className="tc-tabular" style={{ color: "#d4d4d4" }}>
                          {z.used.toLocaleString("vi-VN")} / {z.issued.toLocaleString("vi-VN")} (
                          {pct}%)
                        </span>
                      </div>
                      <div style={{ width: "100%", height: 6, background: "#080808" }}>
                        <div style={{ width: `${pct}%`, height: "100%", background: "#525252" }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Recent check-in logs (STRICT: never raw QR, ticketCode, ticketId, or WRONG_EVENT buyer details) */}
      <section className="p-4" style={{ background: "#191919", border: "1px solid #333333" }}>
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h2 className="h6 text-uppercase fw-bold text-white mb-0" style={{ letterSpacing: "0.06em" }}>
            25 lượt soát vé gần nhất
          </h2>
          <span className="small" style={{ color: "#aaaaaa" }}>
            Múi giờ Việt Nam (UTC+7)
          </span>
        </div>

        <div className="table-responsive">
          <table
            className="table table-dark table-sm align-middle mb-0"
            style={{ ["--bs-table-bg" as string]: "transparent" }}
          >
            <thead>
              <tr style={{ borderColor: "#333333", color: "#b5b5b5" }}>
                <th scope="col">Thời gian</th>
                <th scope="col">Kết quả</th>
                <th scope="col">Khu / Ghế</th>
                <th scope="col">Nhân viên</th>
              </tr>
            </thead>
            <tbody>
              {recentLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="text-center py-4 small" style={{ color: "#aaaaaa" }}>
                    Chưa có lượt soát vé nào cho sự kiện này.
                  </td>
                </tr>
              ) : (
                recentLogs.map((log) => {
                  const tone = resultTone(log.result);
                  const locationText =
                    log.result === "WRONG_EVENT"
                      ? "—"
                      : [log.zoneName, log.seatLabel].filter(Boolean).join(" / ") || "—";
                  return (
                    <tr key={log.id} style={{ borderColor: "#333333" }}>
                      <td className="small tc-tabular text-nowrap" style={{ color: "#d4d4d4" }}>
                        {formatVnDateTime(log.scannedAt)}
                      </td>
                      <td>
                        <span
                          className="d-inline-block px-2 py-1 small fw-bold me-2"
                          style={{
                            background: tone.bg,
                            color: tone.fg,
                            border: `1px solid ${tone.border}`,
                            fontSize: "0.7rem",
                          }}
                        >
                          {tone.badge}
                        </span>
                        <span className="small text-white">
                          {getCheckInDetailLabel(log.detailCode)}
                        </span>
                      </td>
                      <td className="small" style={{ color: "#d4d4d4" }}>
                        {locationText}
                      </td>
                      <td className="small" style={{ color: "#d4d4d4" }}>
                        {log.staffName}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
