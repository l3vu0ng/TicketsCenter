import { describe, expect, it } from "vitest";
import { buildSafeCsv, sanitizeCsvCell } from "../csv";
import {
  allocateTicketPaidAmounts,
  calculateCouponDiscount,
  calculateOrderCommission,
  formatCurrencyVnd,
  formatVnd,
  isCheckInWindowOpen,
} from "../money";
import { signTicketQr, verifyTicketQr } from "../qr";

describe("formatCurrencyVnd", () => {
  it("formats zero as 0 ₫ instead of Miễn phí and formats integers with vi-VN grouping", () => {
    expect(formatCurrencyVnd(0)).toBe("0 ₫");
    expect(formatCurrencyVnd(-0)).toBe("0 ₫");
    expect(formatCurrencyVnd(1250000)).toBe("1.250.000 ₫");
    expect(formatCurrencyVnd(-50000)).toBe("-50.000 ₫");
    expect(formatVnd(0)).toBe("Miễn phí");
  });
});

describe("calculateCouponDiscount", () => {
  it("floors percentage discount and enforces 30% hard cap", () => {
    expect(
      calculateCouponDiscount(333_333, { discountType: "PERCENTAGE", percentageValue: 10 }),
    ).toBe(33_333);
    expect(
      calculateCouponDiscount(100_000, { discountType: "FIXED_AMOUNT", fixedAmount: 50_000 }),
    ).toBe(30_000);
  });

  it("applies optional maxDiscountAmount cap", () => {
    expect(
      calculateCouponDiscount(1_000_000, {
        discountType: "PERCENTAGE",
        percentageValue: 25,
        maxDiscountAmount: 150_000,
      }),
    ).toBe(150_000);
  });
});

describe("allocateTicketPaidAmounts", () => {
  it("distributes discount remainder deterministically so sum equals order total", () => {
    const units = [
      { orderItemId: "item-1", ordinal: 1, unitPrice: 100_000 },
      { orderItemId: "item-1", ordinal: 2, unitPrice: 100_000 },
      { orderItemId: "item-1", ordinal: 3, unitPrice: 100_000 },
    ];
    const allocated = allocateTicketPaidAmounts(units, 10_000);
    expect(allocated.map((u) => u.discount)).toEqual([3334, 3333, 3333]);
    expect(allocated.reduce((s, u) => s + u.paidAmount, 0)).toBe(290_000);
  });
});

describe("calculateOrderCommission", () => {
  it("calculates per-order percentage + fixed fee and waives fee on zero remaining", () => {
    expect(
      calculateOrderCommission({
        ticketRevenue: 500_000,
        completedRefund: 0,
        ratePercent: 5,
        fixedFee: 10_000,
      }),
    ).toEqual({ remaining: 500_000, commission: 35_000, net: 465_000 });

    expect(
      calculateOrderCommission({
        ticketRevenue: 500_000,
        completedRefund: 500_000,
        ratePercent: 5,
        fixedFee: 10_000,
      }),
    ).toEqual({ remaining: 0, commission: 0, net: 0 });
  });
});

describe("isCheckInWindowOpen", () => {
  const startTime = new Date("2026-12-01T12:00:00Z");
  const endTime = new Date("2026-12-01T15:00:00Z");

  it("opens exactly 60 minutes before startTime and closes at endTime", () => {
    expect(
      isCheckInWindowOpen({ status: "PUBLISHED", startTime, endTime }, new Date("2026-12-01T10:59:59Z")),
    ).toBe(false);
    expect(
      isCheckInWindowOpen({ status: "PUBLISHED", startTime, endTime }, new Date("2026-12-01T11:00:00Z")),
    ).toBe(true);
    expect(
      isCheckInWindowOpen({ status: "PUBLISHED", startTime, endTime }, new Date("2026-12-01T15:00:00Z")),
    ).toBe(false);
    expect(
      isCheckInWindowOpen({ status: "CANCELLED", startTime, endTime }, new Date("2026-12-01T12:30:00Z")),
    ).toBe(false);
  });
});

describe("QR HMAC signer and verifier", () => {
  const secret = "test-secret-key-with-at-least-32-utf8-bytes";
  const ticketId = "11111111-2222-3333-4444-555555555555";

  it("round-trips signed payload and rejects tampered tokens", () => {
    const token = signTicketQr({ id: ticketId, name: "Live Concert - VIP A1" }, secret);
    const verified = verifyTicketQr(token, secret);
    expect(verified).toEqual({
      ok: true,
      payload: { id: ticketId, name: "Live Concert - VIP A1" },
    });

    const tampered = `${token.slice(0, -2)}AA`;
    expect(verifyTicketQr(tampered, secret)).toEqual({ ok: false, reason: "INVALID_SIGNATURE" });
  });
});

describe("CSV formula sanitization", () => {
  it("prefixes formula triggers with a literal tab and emits UTF-8 BOM + CRLF", () => {
    expect(sanitizeCsvCell("=SUM(A1:A2)")).toBe('"\t=SUM(A1:A2)"');
    expect(sanitizeCsvCell("  +cmd|' /C calc'!A0")).toBe('"\t  +cmd|\' /C calc\'!A0"');
    expect(sanitizeCsvCell('Normal "Text"')).toBe('"Normal ""Text"""');

    const csv = buildSafeCsv(["Name", "Formula"], [["Alice", "@evil"]]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"\t@evil"\r\n');
  });
});
