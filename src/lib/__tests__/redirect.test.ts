import { describe, expect, it } from "vitest";
import { isSafeCheckoutRedirectUrl, sanitizeRedirectPath } from "../redirect";

describe("sanitizeRedirectPath", () => {
  it("allows safe relative paths", () => {
    expect(sanitizeRedirectPath("/")).toBe("/");
    expect(sanitizeRedirectPath("/events/abc?tab=1#seat")).toBe("/events/abc?tab=1#seat");
    expect(sanitizeRedirectPath("/checkout")).toBe("/checkout");
  });

  it("rejects protocol-relative, backslash-prefix, absolute URLs, and control characters", () => {
    expect(sanitizeRedirectPath("//evil.com")).toBe("/");
    expect(sanitizeRedirectPath("/\\evil.com")).toBe("/");
    expect(sanitizeRedirectPath("/\\evil.com/path", "/me/profile")).toBe("/me/profile");
    expect(sanitizeRedirectPath("https://evil.com")).toBe("/");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/");
    expect(sanitizeRedirectPath("/ok\nX-Injected: 1")).toBe("/");
    expect(sanitizeRedirectPath("/ok\r\n")).toBe("/");
    expect(sanitizeRedirectPath("/ok\u0000evil")).toBe("/");
    expect(sanitizeRedirectPath("/ok\u007fevil")).toBe("/");
    expect(sanitizeRedirectPath(null, "/me/profile")).toBe("/me/profile");
    expect(sanitizeRedirectPath("", "/me/profile")).toBe("/me/profile");
  });
});

describe("isSafeCheckoutRedirectUrl", () => {
  it("allows safe relative paths and https URLs", () => {
    expect(isSafeCheckoutRedirectUrl("/payments/mock?txnRef=123")).toBe(true);
    expect(isSafeCheckoutRedirectUrl("https://pay.payos.vn/web/abc")).toBe(true);
  });

  it("allows http URLs only for matching origin or localhost/127.0.0.1", () => {
    expect(isSafeCheckoutRedirectUrl("http://localhost:3000/payments/mock")).toBe(true);
    expect(isSafeCheckoutRedirectUrl("http://127.0.0.1:3000/payments/mock")).toBe(true);
    expect(
      isSafeCheckoutRedirectUrl("http://internal.test:3000/payments/mock", "http://internal.test:3000"),
    ).toBe(true);
    expect(
      isSafeCheckoutRedirectUrl("http://evil.example/payments", "https://ticketscenter.vn"),
    ).toBe(false);
    expect(isSafeCheckoutRedirectUrl("http://evil.example/payments")).toBe(false);
  });

  it("rejects unsafe protocols, protocol-relative, backslash-prefix, and control characters", () => {
    expect(isSafeCheckoutRedirectUrl("//evil.example/pay")).toBe(false);
    expect(isSafeCheckoutRedirectUrl("/\\evil.example/pay")).toBe(false);
    expect(isSafeCheckoutRedirectUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeCheckoutRedirectUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeCheckoutRedirectUrl("https://pay.payos.vn/web/abc\n")).toBe(false);
    expect(isSafeCheckoutRedirectUrl("")).toBe(false);
  });
});
