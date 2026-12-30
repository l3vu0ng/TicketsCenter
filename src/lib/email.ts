import nodemailer, { type Transporter } from "nodemailer";
import { getEnv } from "./env";

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface BrandedEmailTemplateInput {
  heading: string;
  greeting?: string;
  paragraphs: string[];
  ctaLabel?: string;
  ctaUrl?: string;
  codeLabel?: string;
  code?: string;
  footerNote?: string;
}

export function escapeEmailHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Generates a clean flat editorial Red-Black-White HTML email compatible with
 * Gmail, Outlook, and Apple Mail.
 */
export function buildBrandedEmailHtml(input: BrandedEmailTemplateInput): string {
  const greetingHtml = input.greeting
    ? `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#111111;">${escapeEmailHtml(input.greeting)}</p>`
    : "";

  const paragraphsHtml = input.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#333333;">${escapeEmailHtml(p)}</p>`,
    )
    .join("");

  const ctaHtml =
    input.ctaLabel && input.ctaUrl
      ? `<div style="margin:24px 0;">
          <a href="${escapeEmailHtml(input.ctaUrl)}" style="display:inline-block;background:#e50914;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:13px 26px;letter-spacing:0.02em;">
            ${escapeEmailHtml(input.ctaLabel)}
          </a>
        </div>`
      : "";

  const codeHtml = input.code
    ? `<div style="margin:20px 0;padding:16px 20px;background:#f8f8f8;border:1px solid #e0e0e0;text-align:center;">
        ${
          input.codeLabel
            ? `<div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#595959;font-weight:700;margin-bottom:8px;">${escapeEmailHtml(input.codeLabel)}</div>`
            : ""
        }
        <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:800;letter-spacing:8px;color:#111111;">
          ${escapeEmailHtml(input.code)}
        </div>
      </div>`
    : "";

  const footerHtml = input.footerNote
    ? `<p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #e0e0e0;font-size:12px;line-height:1.5;color:#595959;">${escapeEmailHtml(input.footerNote)}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="vi">
<body style="margin:0;padding:24px 12px;background:#f4f4f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e0e0e0;border-top:4px solid #e50914;">
    <div style="padding:20px 28px;border-bottom:1px solid #e0e0e0;">
      <span style="color:#e50914;font-size:18px;font-weight:800;letter-spacing:-0.03em;text-transform:uppercase;">TICKETSCENTER</span>
    </div>
    <div style="padding:28px;">
      <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;font-weight:800;color:#111111;">${escapeEmailHtml(input.heading)}</h1>
      ${greetingHtml}
      ${paragraphsHtml}
      ${ctaHtml}
      ${codeHtml}
      ${footerHtml}
    </div>
    <div style="padding:14px 28px;background:#fafafa;border-top:1px solid #e0e0e0;font-size:12px;color:#595959;">
      © 2026 TicketsCenter · Nền tảng bán vé sự kiện trực tuyến
    </div>
  </div>
</body>
</html>`;
}

let cachedTransporter: { key: string; transporter: Transporter } | null = null;

function getSmtpTransporter(config: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}): Transporter {
  const key = `${config.host}|${config.port}|${config.secure}|${config.user}|${config.pass}`;
  if (cachedTransporter && cachedTransporter.key === key) {
    return cachedTransporter.transporter;
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
  });

  cachedTransporter = { key, transporter };
  return transporter;
}

export async function sendEmail(input: SendEmailInput): Promise<void> {
  const env = getEnv();
  const smtpUser = env.SMTP_USER?.trim();
  // Google displays 16-char App Passwords with spaces; strip whitespace safely.
  const smtpPass = env.SMTP_PASS?.replace(/\s+/g, "");

  if (!smtpUser || !smtpPass) {
    console.info(`[DEV EMAIL] To: ${input.to} | Subject: ${input.subject}\n${input.text}`);
    return;
  }

  const transporter = getSmtpTransporter({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    user: smtpUser,
    pass: smtpPass,
  });

  const from = env.EMAIL_FROM?.trim() || `TicketsCenter <${smtpUser}>`;

  await transporter.sendMail({
    from,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
  });
}
