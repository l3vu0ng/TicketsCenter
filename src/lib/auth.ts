import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, username } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { sendEmail } from "./email";
import { getEnv } from "./env";

const env = getEnv();

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.users,
      session: schema.sessions,
      account: schema.accounts,
      verification: schema.verifications,
    },
  }),
  advanced: {
    database: {
      generateId: false,
    },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 256,
    requireEmailVerification: false, // Login allowed; email verification enforced at ticket hold
  },
  user: {
    additionalFields: {
      phone: { type: "string", required: false },
      platformRole: { type: "string", defaultValue: "CUSTOMER", input: false },
      status: { type: "string", defaultValue: "ACTIVE", input: false },
    },
  },
  rateLimit: {
    enabled: true,
    window: 15 * 60,
    max: 5,
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const [user] = await db
            .select({ status: schema.users.status })
            .from(schema.users)
            .where(eq(schema.users.id, session.userId))
            .limit(1);

          if (!user || user.status !== "ACTIVE") {
            throw new APIError("FORBIDDEN", {
              message: "Tài khoản của bạn đã bị vô hiệu hóa.",
            });
          }

          return { data: session };
        },
      },
    },
  },
  plugins: [
    username({
      minUsernameLength: 3,
      maxUsernameLength: 100,
    }),
    emailOTP({
      otpLength: 6,
      expiresIn: 5 * 60,
      allowedAttempts: 5,
      async sendVerificationOTP({ email, otp, type }) {
        const label =
          type === "forget-password" ? "đặt lại mật khẩu" : "xác minh email tài khoản";
        await sendEmail({
          to: email,
          subject: `[TicketsCenter] Mã OTP ${label}`,
          text: `Mã OTP của bạn là: ${otp}. Mã có hiệu lực trong 5 phút.`,
          html: `<p>Mã OTP ${label} của bạn là:</p><h2 style="letter-spacing:4px;font-family:monospace">${otp}</h2><p>Mã có hiệu lực trong 5 phút.</p>`,
        });
      },
    }),
    nextCookies(),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
