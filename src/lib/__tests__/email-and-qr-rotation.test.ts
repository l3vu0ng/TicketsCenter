import { afterEach, describe, expect, it, vi } from "vitest";

const { mockSendMail, mockCreateTransport } = vi.hoisted(() => {
  const sendMail = vi.fn().mockResolvedValue({ messageId: "test-msg-id" });
  const createTransport = vi.fn(() => ({ sendMail }));
  return { mockSendMail: sendMail, mockCreateTransport: createTransport };
});

vi.mock("nodemailer", () => ({
  default: {
    createTransport: mockCreateTransport,
  },
}));

import { buildBrandedEmailHtml, sendEmail } from "../email";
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

describe("sendEmail via Gmail SMTP", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.clearAllMocks();
  });

  it("logs to console in dev fallback mode when SMTP credentials are absent", async () => {
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    await sendEmail({
      to: "khachhang@gmail.com",
      subject: "Mã OTP",
      html: "<p>123456</p>",
      text: "123456",
    });

    expect(mockCreateTransport).not.toHaveBeenCalled();
    expect(mockSendMail).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining("[DEV EMAIL]"));
    infoSpy.mockRestore();
  });

  it("strips spaces from Google App Password and sends with default Gmail From header", async () => {
    process.env.SMTP_USER = "sender@gmail.com";
    process.env.SMTP_PASS = "abcd efgh ijkl mnop";
    delete process.env.EMAIL_FROM;

    await sendEmail({
      to: "banbe@gmail.com",
      subject: "Xác minh tài khoản",
      html: "<p>OK</p>",
      text: "OK",
    });

    expect(mockCreateTransport).toHaveBeenCalledWith({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: "sender@gmail.com",
        pass: "abcdefghijklmnop",
      },
    });
    expect(mockSendMail).toHaveBeenCalledWith({
      from: "TicketsCenter <sender@gmail.com>",
      to: "banbe@gmail.com",
      subject: "Xác minh tài khoản",
      html: "<p>OK</p>",
      text: "OK",
    });
  });

  it("uses custom EMAIL_FROM when explicitly configured", async () => {
    process.env.SMTP_USER = "sender@gmail.com";
    process.env.SMTP_PASS = "abcdefghijklmnop";
    process.env.EMAIL_FROM = "TicketsCenter Support <sender@gmail.com>";

    await sendEmail({
      to: "banbe@gmail.com",
      subject: "Thông báo",
      html: "<p>Hi</p>",
      text: "Hi",
    });

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "TicketsCenter Support <sender@gmail.com>",
      }),
    );
  });
});
