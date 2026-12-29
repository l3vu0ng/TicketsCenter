import { describe, expect, it } from "vitest";
import { buildBrandedEmailHtml } from "../email";
import { signTicketQr, verifyTicketQr } from "../qr";

const TEST_SECRET = "0123456789abcdef0123456789abcdef";
const SAMPLE_UUID = "11111111-2222-4333-8444-555555555555";

describe("QR version rotation for ticket transfer", () => {
  it("keeps v=1 payload identical to legacy format and embeds v>1 after transfer", () => {
    const legacy = signTicketQr({ id: SAMPLE_UUID, name: "Concert - VIP / A1" }, TEST_SECRET);
    const v1 = signTicketQr({ id: SAMPLE_UUID, name: "Concert - VIP / A1", v: 1 }, TEST_SECRET);
    const v2 = signTicketQr({ id: SAMPLE_UUID, name: "Concert - VIP / A1", v: 2 }, TEST_SECRET);

    expect(v1).toBe(legacy);
    expect(v2).not.toBe(v1);

    const parsedV1 = verifyTicketQr(v1, TEST_SECRET);
    const parsedV2 = verifyTicketQr(v2, TEST_SECRET);

    expect(parsedV1.ok).toBe(true);
    expect(parsedV2.ok).toBe(true);
    if (parsedV1.ok) expect(parsedV1.payload.v).toBeUndefined();
    if (parsedV2.ok) expect(parsedV2.payload.v).toBe(2);
  });
});

describe("buildBrandedEmailHtml", () => {
  it("escapes HTML and includes CTA button and OTP fallback code", () => {
    const html = buildBrandedEmailHtml({
      heading: "Chào mừng <script>alert(1)</script>",
      greeting: "Xin chào,",
      paragraphs: ["Cảm ơn bạn đã đăng ký."],
      ctaLabel: "Xác minh tài khoản ngay",
      ctaUrl: "https://ticketscenter.vercel.app/verify-email?email=a%40b.vn&code=123456",
      codeLabel: "Mã xác minh",
      code: "123456",
    });

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Xác minh tài khoản ngay");
    expect(html).toContain("123456");
  });
});
