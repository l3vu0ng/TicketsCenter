import { describe, expect, it } from "vitest";
import {
  MAX_BUYER_PAGE,
  buildTicketQrLabel,
  parseOrderStatusFilter,
  parsePageParam,
  parseTicketStatusFilter,
} from "../buyer-queries";

describe("buyer-queries helpers", () => {
  it("parses strict positive integer page params and rejects scientific/huge/invalid values", () => {
    expect(parsePageParam(undefined)).toBe(1);
    expect(parsePageParam("")).toBe(1);
    expect(parsePageParam("0")).toBe(1);
    expect(parsePageParam("-2")).toBe(1);
    expect(parsePageParam("1e20")).toBe(1);
    expect(parsePageParam("99999999999999999999")).toBe(1);
    expect(parsePageParam("2.5")).toBe(1);
    expect(parsePageParam("abc")).toBe(1);
    expect(parsePageParam(String(MAX_BUYER_PAGE + 1))).toBe(1);

    expect(parsePageParam("1")).toBe(1);
    expect(parsePageParam(" 42 ")).toBe(42);
    expect(parsePageParam(["3", "9"])).toBe(3);
    expect(parsePageParam(String(MAX_BUYER_PAGE))).toBe(MAX_BUYER_PAGE);
  });

  it("parses order and ticket status filters case-insensitively", () => {
    expect(parseOrderStatusFilter("paid")).toBe("PAID");
    expect(parseOrderStatusFilter("PENDING_PAYMENT")).toBe("PENDING_PAYMENT");
    expect(parseOrderStatusFilter("UNKNOWN")).toBeUndefined();

    expect(parseTicketStatusFilter("active")).toBe("ACTIVE");
    expect(parseTicketStatusFilter("REFUND_PENDING")).toBe("REFUND_PENDING");
    expect(parseTicketStatusFilter("BAD")).toBeUndefined();
  });

  it("formats ticket QR label with and without seat", () => {
    expect(buildTicketQrLabel("Indie Night", "VIP", "A1")).toBe("Indie Night - VIP / A1");
    expect(buildTicketQrLabel("Indie Night", "GA", null)).toBe("Indie Night - GA");
  });
});
