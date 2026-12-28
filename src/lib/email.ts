import { Resend } from "resend";
import { getEnv } from "./env";

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendEmail(input: SendEmailInput): Promise<void> {
  const env = getEnv();
  if (!env.RESEND_API_KEY) {
    console.info(`[DEV EMAIL] To: ${input.to} | Subject: ${input.subject}\n${input.text}`);
    return;
  }

  const resend = new Resend(env.RESEND_API_KEY);
  const { error } = await resend.emails.send({
    from: env.EMAIL_FROM,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
  });

  if (error) {
    throw new Error(`Resend delivery failed: ${error.message}`);
  }
}
