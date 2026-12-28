import { z } from "zod";
import { CHECK_IN_OPEN_BEFORE_MS } from "@/lib/money";

export const uuidSchema = z.string().uuid("Mã định danh không hợp lệ.");

export const MAX_QR_INPUT_LENGTH = 4096;
export const MAX_TICKET_CODE_LENGTH = 64;

export const CHECK_IN_DETAIL_CODES = [
  "CHECKED_IN_SUCCESS",
  "ALREADY_CHECKED_IN",
  "INVALID_SIGNATURE",
  "TICKET_NOT_FOUND",
  "WRONG_EVENT",
  "EVENT_CANCELLED",
  "OUTSIDE_WINDOW",
  "TICKET_REFUND_PENDING",
  "TICKET_REFUNDED",
  "TICKET_INVALID_STATUS",
] as const;

export type CheckInDetailCode = (typeof CHECK_IN_DETAIL_CODES)[number];

export type CheckInDbResult =
  | "SUCCESS"
  | "ALREADY_USED"
  | "INVALID_CODE"
  | "WRONG_EVENT"
  | "OUTSIDE_WINDOW"
  | "INACTIVE_TICKET";

export type CheckInWindowState =
  | "OPEN"
  | "NOT_YET_OPEN"
  | "ENDED"
  | "CANCELLED"
  | "UNAVAILABLE";

export type CheckInServiceErrorCode = "VALIDATION_ERROR" | "EVENT_NOT_FOUND" | "FORBIDDEN";

export class CheckInServiceError extends Error {
  readonly code: CheckInServiceErrorCode;

  constructor(code: CheckInServiceErrorCode, message: string) {
    super(message);
    this.name = "CheckInServiceError";
    this.code = code;
  }
}

export const scanTicketInputSchema = z.object({
  eventId: uuidSchema,
  rawInput: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập mã vé hoặc quét mã QR.")
    .max(MAX_QR_INPUT_LENGTH, "Nội dung mã vượt quá giới hạn 4.096 ký tự."),
});

export type ClassifiedScanInput =
  | { mode: "QR"; qrContent: string }
  | { mode: "TICKET_CODE"; ticketCode: string };

/**
 * Classifies a trimmed scanner string:
 * - Contains '.' -> signed QR payload (max 4096 chars)
 * - Otherwise -> human-readable ticket code (uppercased, max 64 chars)
 */
export function classifyScanInput(raw: string): ClassifiedScanInput {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new CheckInServiceError("VALIDATION_ERROR", "Vui lòng nhập mã vé hoặc quét mã QR.");
  }

  if (trimmed.includes(".")) {
    if (trimmed.length > MAX_QR_INPUT_LENGTH) {
      throw new CheckInServiceError(
        "VALIDATION_ERROR",
        `Nội dung mã QR vượt quá giới hạn ${MAX_QR_INPUT_LENGTH} ký tự.`,
      );
    }
    return { mode: "QR", qrContent: trimmed };
  }

  if (trimmed.length > MAX_TICKET_CODE_LENGTH) {
    throw new CheckInServiceError(
      "VALIDATION_ERROR",
      `Mã vé vượt quá giới hạn ${MAX_TICKET_CODE_LENGTH} ký tự.`,
    );
  }

  return { mode: "TICKET_CODE", ticketCode: trimmed.toUpperCase() };
}

const DETAIL_TO_DB_RESULT: Record<CheckInDetailCode, CheckInDbResult> = {
  CHECKED_IN_SUCCESS: "SUCCESS",
  ALREADY_CHECKED_IN: "ALREADY_USED",
  INVALID_SIGNATURE: "INVALID_CODE",
  TICKET_NOT_FOUND: "INVALID_CODE",
  WRONG_EVENT: "WRONG_EVENT",
  EVENT_CANCELLED: "INACTIVE_TICKET",
  OUTSIDE_WINDOW: "OUTSIDE_WINDOW",
  TICKET_REFUND_PENDING: "INACTIVE_TICKET",
  TICKET_REFUNDED: "INACTIVE_TICKET",
  TICKET_INVALID_STATUS: "INACTIVE_TICKET",
};

export function mapDetailCodeToDbResult(code: CheckInDetailCode): CheckInDbResult {
  return DETAIL_TO_DB_RESULT[code];
}

const DETAIL_LABELS: Record<CheckInDetailCode, string> = {
  CHECKED_IN_SUCCESS: "Hợp lệ — Cho phép vào cửa",
  ALREADY_CHECKED_IN: "Vé đã được sử dụng",
  INVALID_SIGNATURE: "Chữ ký QR không hợp lệ",
  TICKET_NOT_FOUND: "Không tìm thấy vé",
  WRONG_EVENT: "Vé sai sự kiện",
  EVENT_CANCELLED: "Sự kiện đã bị hủy",
  OUTSIDE_WINDOW: "Ngoài khung giờ soát vé",
  TICKET_REFUND_PENDING: "Vé đang chờ hoàn tiền",
  TICKET_REFUNDED: "Vé đã hoàn tiền",
  TICKET_INVALID_STATUS: "Vé không còn hiệu lực",
};

const DETAIL_MESSAGES: Record<CheckInDetailCode, string> = {
  CHECKED_IN_SUCCESS: "Xác thực vé thành công. Mời khách vào khu vực sự kiện.",
  ALREADY_CHECKED_IN: "Vé này đã được soát vào cửa trước đó. Vui lòng từ chối lượt quét lặp.",
  INVALID_SIGNATURE: "Mã QR bị chỉnh sửa, hỏng định dạng hoặc không do hệ thống TicketsCenter ký.",
  TICKET_NOT_FOUND: "Không tìm thấy vé khớp với mã vừa quét hoặc nhập.",
  WRONG_EVENT: "Vé này không thuộc sự kiện đang mở soát vé. Thông tin vé đã được ẩn để bảo mật.",
  EVENT_CANCELLED: "Sự kiện đã bị hủy nên không thể thực hiện soát vé vào cửa.",
  OUTSIDE_WINDOW:
    "Cổng soát vé chỉ mở trước giờ bắt đầu 60 phút và đóng khi sự kiện kết thúc.",
  TICKET_REFUND_PENDING: "Vé đang trong quá trình xử lý yêu cầu hoàn tiền nên tạm khóa vào cửa.",
  TICKET_REFUNDED: "Vé đã hoàn tiền thành công và không còn giá trị sử dụng.",
  TICKET_INVALID_STATUS: "Trạng thái vé hiện tại đã bị vô hiệu hóa và không hợp lệ để vào cửa.",
};

export function getCheckInDetailLabel(code: CheckInDetailCode): string {
  return DETAIL_LABELS[code];
}

export function getCheckInDetailMessage(code: CheckInDetailCode): string {
  return DETAIL_MESSAGES[code];
}

export function getCheckInWindowState(
  event: { status: string; startTime: Date; endTime: Date },
  now = new Date(),
): CheckInWindowState {
  if (event.status === "CANCELLED") return "CANCELLED";
  if (event.status !== "PUBLISHED") return "UNAVAILABLE";

  const openAt = event.startTime.getTime() - CHECK_IN_OPEN_BEFORE_MS;
  const current = now.getTime();
  if (current < openAt) return "NOT_YET_OPEN";
  if (current >= event.endTime.getTime()) return "ENDED";
  return "OPEN";
}

export interface ScanOutcome {
  ok: boolean;
  result: CheckInDbResult;
  detailCode: CheckInDetailCode;
  message: string;
  ticketId: string | null;
  buyerName: string | null;
  zoneName: string | null;
  seatLabel: string | null;
  usedAt: Date | null;
}

/**
 * Guarantees strict redaction for WRONG_EVENT outcomes so no cross-event
 * ticket or buyer data can ever leak to staff of another event.
 */
export function redactWrongEventOutcome(outcome?: Partial<ScanOutcome>): ScanOutcome {
  // Explicitly discard any incoming fields so cross-event data can never leak.
  void outcome;
  return {
    ok: false,
    result: "WRONG_EVENT",
    detailCode: "WRONG_EVENT",
    message: getCheckInDetailMessage("WRONG_EVENT"),
    ticketId: null,
    buyerName: null,
    zoneName: null,
    seatLabel: null,
    usedAt: null,
  };
}
