import { z } from "zod";

const envSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://postgres:postgres@localhost:5432/ticketscenter"),
  BETTER_AUTH_SECRET: z.string().min(32).default("dev-only-better-auth-secret-minimum-32-chars"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  TICKET_QR_SECRET: z.string().min(32).default("dev-only-ticket-qr-secret-minimum-32-chars!!"),
  CRON_SECRET: z.string().default("dev-cron-secret"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("TicketsCenter <noreply@example.com>"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().default("event-images"),
  PAYMENT_PROVIDER: z.enum(["mock", "payos"]).default("mock"),
  PAYOS_CLIENT_ID: z.string().optional(),
  PAYOS_API_KEY: z.string().optional(),
  PAYOS_CHECKSUM_KEY: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function getEnv(): AppEnv {
  return envSchema.parse(process.env);
}
