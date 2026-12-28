import { describe, expect, it } from "vitest";
import {
  CHECK_IN_DETAIL_CODES,
  type CheckInDetailCode,
  classifyScanInput,
  getCheckInDetailMessage,
  getCheckInWindowState,
  mapDetailCodeToDbResult,
  redactWrongEventOutcome,
  type ScanOutcome,
} from "../validators";

describe("classifyScanInput", () => {
  it("classifies inputs containing a dot as QR and trims whitespace", () => {
    const raw = "  eyJpZCI6IjEyMyJ9.signatureHere  ";
    expect(classifyScanInput(raw)).toEqual({
      mode: "QR",
      qrContent: "eyJpZCI6IjEyMyJ9.signatureHere",
    });
  });

  it("classifies inputs without a dot as TICKET_CODE uppercased and trimmed", () => {
    expect(classifyScanInput("  tc-abc123  ")).toEqual({
      mode: "TICKET_CODE",
      ticketCode: "TC-ABC123",
    });
  });

  it("rejects empty or whitespace-only input", () => {
    expect(() => classifyScanInput("")).toThrow();
    expect(() => classifyScanInput("   \n\t  ")).toThrow();
  });

  it("rejects QR input exceeding 4096 characters", () => {
    const tooLong = `${"a".repeat(4050)}.${"b".repeat(50)}`;
    expect(tooLong.length).toBeGreaterThan(4096);
    expect(() => classifyScanInput(tooLong)).toThrow();
  });

  it("accepts QR input of exactly 4096 characters", () => {
    const exact = `${"a".repeat(4052)}.${"b".repeat(43)}`;
    expect(exact.length).toBe(4096);
    expect(classifyScanInput(exact)).toEqual({ mode: "QR", qrContent: exact });
  });

  it("rejects TICKET_CODE exceeding 64 characters", () => {
    expect(() => classifyScanInput("T".repeat(65))).toThrow();
  });

  it("accepts TICKET_CODE of exactly 64 characters", () => {
    const code = "a".repeat(64);
    expect(classifyScanInput(code)).toEqual({
      mode: "TICKET_CODE",
      ticketCode: "A".repeat(64),
    });
  });
});

describe("mapDetailCodeToDbResult", () => {
  it("maps all 10 detail codes to the 6 DB check_in_logs result values", () => {
    const expected: Record<CheckInDetailCode, string> = {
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

    expect(CHECK_IN_DETAIL_CODES).toHaveLength(10);
    for (const code of CHECK_IN_DETAIL_CODES) {
      expect(mapDetailCodeToDbResult(code)).toBe(expected[code]);
      expect(getCheckInDetailMessage(code).length).toBeGreaterThan(5);
    }
  });
});

describe("redactWrongEventOutcome", () => {
  it("strips ticketId, buyerName, zoneName, seatLabel, and usedAt on WRONG_EVENT", () => {
    const leaked: ScanOutcome = {
      ok: true,
      result: "SUCCESS",
      detailCode: "WRONG_EVENT",
      message: "raw",
      ticketId: "00000000-0000-4000-8000-000000000099",
      buyerName: "Nguyễn Văn A",
      zoneName: "VIP",
      seatLabel: "A1",
      usedAt: new Date("2026-12-28T12:00:00Z"),
    };

    const redacted = redactWrongEventOutcome(leaked);
    expect(redacted.ok).toBe(false);
    expect(redacted.result).toBe("WRONG_EVENT");
    expect(redacted.detailCode).toBe("WRONG_EVENT");
    expect(redacted.ticketId).toBeNull();
    expect(redacted.buyerName).toBeNull();
    expect(redacted.zoneName).toBeNull();
    expect(redacted.seatLabel).toBeNull();
    expect(redacted.usedAt).toBeNull();
    expect(redacted.message).toBe(getCheckInDetailMessage("WRONG_EVENT"));
  });
});

describe("getCheckInWindowState", () => {
  const startTime = new Date("2026-12-28T12:00:00Z"); // 19:00 VN
  const endTime = new Date("2026-12-28T15:00:00Z"); // 22:00 VN

  it("returns OPEN at exactly startTime - 60min and before endTime", () => {
    expect(
      getCheckInWindowState(
        { status: "PUBLISHED", startTime, endTime },
        new Date("2026-12-28T11:00:00Z"),
      ),
    ).toBe("OPEN");
    expect(
      getCheckInWindowState(
        { status: "PUBLISHED", startTime, endTime },
        new Date("2026-12-28T14:59:59Z"),
      ),
    ).toBe("OPEN");
  });

  it("returns NOT_YET_OPEN before startTime - 60min", () => {
    expect(
      getCheckInWindowState(
        { status: "PUBLISHED", startTime, endTime },
        new Date("2026-12-28T10:59:59Z"),
      ),
    ).toBe("NOT_YET_OPEN");
  });

  it("returns ENDED at or after endTime", () => {
    expect(
      getCheckInWindowState(
        { status: "PUBLISHED", startTime, endTime },
        new Date("2026-12-28T15:00:00Z"),
      ),
    ).toBe("ENDED");
  });

  it("returns CANCELLED for cancelled events and UNAVAILABLE for draft/pending/rejected", () => {
    expect(
      getCheckInWindowState({ status: "CANCELLED", startTime, endTime }, startTime),
    ).toBe("CANCELLED");
    expect(
      getCheckInWindowState({ status: "DRAFT", startTime, endTime }, startTime),
    ).toBe("UNAVAILABLE");
    expect(
      getCheckInWindowState({ status: "PENDING_APPROVAL", startTime, endTime }, startTime),
    ).toBe("UNAVAILABLE");
  });
});
