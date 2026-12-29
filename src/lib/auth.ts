import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, username } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { buildBrandedEmailHtml, sendEmail } from "./email";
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
        const baseUrl = env.BETTER_AUTH_URL.replace(/\/$/, "");
        if (type === "forget-password") {
          const resetUrl = `${baseUrl}/reset-password?email=${encodeURIComponent(email)}&code=${encodeURIComponent(otp)}`;
          await sendEmail({
            to: email,
            subject: "[TicketsCenter] Mã OTP đặt lại mật khẩu tài khoản",
            text: `Xin chào,\n\nChúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản TicketsCenter (${email}).\n\nMã OTP của bạn: ${otp} (hiệu lực 5 phút).\nHoặc mở trực tiếp liên kết: ${resetUrl}\n\nNếu bạn không yêu cầu thao tác này, hãy bỏ qua email này.`,
            html: buildBrandedEmailHtml({
              heading: "Yêu cầu đặt lại mật khẩu",
              greeting: "Xin chào,",
              paragraphs: [
                `Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản TicketsCenter gắn với địa chỉ ${email}.`,
                "Bạn có thể nhấn nút bên dưới để chuyển nhanh tới trang tạo mật khẩu mới hoặc nhập trực tiếp mã xác thực 6 chữ số.",
              ],
              ctaLabel: "Đặt lại mật khẩu ngay",
              ctaUrl: resetUrl,
              codeLabel: "Mã OTP xác thực (hiệu lực 5 phút)",
              code: otp,
              footerNote:
                "Vì lý do bảo mật, tuyệt đối không chia sẻ mã này cho bất kỳ ai. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.",
            }),
          });
          return;
        }

        const verifyUrl = `${baseUrl}/verify-email?email=${encodeURIComponent(email)}&code=${encodeURIComponent(otp)}`;
        await sendEmail({
          to: email,
          subject: "[TicketsCenter] Chào mừng bạn — Xác minh tài khoản ngay",
          text: `Chào mừng bạn đến với TicketsCenter!\n\nCảm ơn bạn đã đăng ký tài khoản. Vui lòng nhấn vào liên kết sau để kích hoạt tính năng giữ chỗ và đặt vé:\n${verifyUrl}\n\nHoặc nhập mã xác minh 6 chữ số: ${otp} (hiệu lực 5 phút).`,
          html: buildBrandedEmailHtml({
            heading: "Chào mừng bạn đến với TicketsCenter",
            greeting: "Xin chào,",
            paragraphs: [
              "Cảm ơn bạn đã đăng ký tài khoản tại TicketsCenter — nền tảng đặt vé sự kiện trực tuyến với mã QR điện tử bảo mật.",
              "Để kích hoạt đầy đủ tính năng giữ chỗ, chọn ghế và nhận vé điện tử, vui lòng xác minh địa chỉ email của bạn bằng nút bên dưới.",
            ],
            ctaLabel: "Xác minh tài khoản ngay",
            ctaUrl: verifyUrl,
            codeLabel: "Hoặc nhập mã xác minh 6 chữ số (hiệu lực 5 phút)",
            code: otp,
            footerNote:
              "Nếu bạn không thực hiện đăng ký tài khoản tại TicketsCenter, bạn có thể an tâm bỏ qua email này.",
          }),
        });
      },
    }),
    nextCookies(),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
