"use server";

import { APIError } from "better-auth/api";
import { desc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { sessions, users, verifications } from "@/db/schema";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { auth } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { sanitizeRedirectPath } from "@/lib/redirect";
import { ACTIVE_ORG_COOKIE, AuthGuardError, getCurrentUser, requireUser } from "@/lib/session";
import {
  type ChangePasswordInput,
  changePasswordSchema,
  type ForgotPasswordInput,
  forgotPasswordSchema,
  type LoginInput,
  loginSchema,
  type OtpInput,
  otpSchema,
  type RegisterInput,
  registerSchema,
  type ResetPasswordInput,
  resetPasswordSchema,
  type UpdateProfileInput,
  updateProfileSchema,
} from "./validators";

const OTP_COOLDOWN_MS = 60_000;
const NEUTRAL_RESET_MESSAGE =
  "Nếu email tồn tại trong hệ thống, mã OTP đặt lại mật khẩu đã được gửi đến hộp thư của bạn.";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function getRemainingCooldownSeconds(identifiers: string[]): Promise<number> {
  const [latest] = await db
    .select({ createdAt: verifications.createdAt })
    .from(verifications)
    .where(inArray(verifications.identifier, identifiers))
    .orderBy(desc(verifications.createdAt))
    .limit(1);

  if (!latest) {
    return 0;
  }

  const elapsed = Date.now() - latest.createdAt.getTime();
  if (elapsed >= OTP_COOLDOWN_MS) {
    return 0;
  }

  return Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000);
}

export async function signInAction(
  input: LoginInput & { redirectTo?: string },
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Thông tin đăng nhập không hợp lệ.", "VALIDATION_ERROR");
  }

  const { identifier, password } = parsed.data;
  const normalized = identifier.toLowerCase();
  const isEmail = normalized.includes("@");

  try {
    const hdrs = await headers();
    if (isEmail) {
      await auth.api.signInEmail({
        body: { email: normalized, password },
        headers: hdrs,
      });
    } else {
      await auth.api.signInUsername({
        body: { username: normalized, password },
        headers: hdrs,
      });
    }

    revalidatePath("/", "layout");
    return ok({ redirectTo: sanitizeRedirectPath(input.redirectTo) });
  } catch (err) {
    if (err instanceof APIError) {
      if (err.statusCode === 403 || err.message.includes("vô hiệu hóa")) {
        return fail("Tài khoản của bạn đã bị vô hiệu hóa.", "ACCOUNT_DISABLED");
      }
      if (err.statusCode === 429) {
        return fail(
          "Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau 15 phút.",
          "RATE_LIMITED",
        );
      }
    }

    return fail("Email/tên đăng nhập hoặc mật khẩu không chính xác.", "INVALID_CREDENTIALS");
  }
}

export async function registerAction(
  input: RegisterInput,
): Promise<ActionResult<{ email: string; otpSent: boolean }>> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Thông tin đăng ký không hợp lệ.", "VALIDATION_ERROR");
  }

  const { username, email, name, phone, password } = parsed.data;

  try {
    const hdrs = await headers();
    await auth.api.signUpEmail({
      body: {
        email,
        password,
        name,
        username,
        phone: phone || undefined,
      },
      headers: hdrs,
    });

    let otpSent = true;
    try {
      await auth.api.sendVerificationOTP({
        body: { email, type: "email-verification" },
        headers: hdrs,
      });
    } catch {
      otpSent = false;
    }

    revalidatePath("/", "layout");
    return ok({ email, otpSent });
  } catch (err) {
    if (err instanceof APIError) {
      const code = typeof err.body?.code === "string" ? err.body.code : "";
      const msg = `${code} ${err.message}`.toLowerCase();
      if (msg.includes("username")) {
        return fail("Tên đăng nhập này đã được sử dụng. Vui lòng chọn tên khác.", "USERNAME_TAKEN");
      }
      if (msg.includes("email") || msg.includes("already exists") || err.statusCode === 422) {
        return fail("Địa chỉ email này đã được đăng ký.", "EMAIL_TAKEN");
      }
      if (err.statusCode === 429) {
        return fail("Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.", "RATE_LIMITED");
      }
    }
    return fail("Không thể tạo tài khoản lúc này. Vui lòng thử lại sau.", "REGISTER_FAILED");
  }
}

export async function sendVerifyOtpAction(
  emailInput?: string,
): Promise<ActionResult<{ email: string; cooldownSeconds: number }>> {
  let targetEmail = emailInput?.trim();
  if (!targetEmail) {
    const currentUser = await getCurrentUser();
    targetEmail = currentUser?.email;
  }

  const parsed = forgotPasswordSchema.safeParse({ email: targetEmail ?? "" });
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Địa chỉ email không hợp lệ.", "VALIDATION_ERROR");
  }

  const email = parsed.data.email;
  const remaining = await getRemainingCooldownSeconds([
    `email-verification-otp-${email}`,
    email,
  ]);
  if (remaining > 0) {
    return fail(
      `Vui lòng đợi ${remaining} giây trước khi gửi lại mã OTP.`,
      "COOLDOWN",
    );
  }

  try {
    await auth.api.sendVerificationOTP({
      body: { email, type: "email-verification" },
      headers: await headers(),
    });
    return ok({ email, cooldownSeconds: 60 });
  } catch (err) {
    if (err instanceof APIError && err.statusCode === 429) {
      return fail("Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.", "RATE_LIMITED");
    }
    return fail("Không thể gửi mã OTP lúc này. Vui lòng thử lại sau.", "OTP_SEND_FAILED");
  }
}

export async function verifyEmailOtpAction(
  input: OtpInput,
): Promise<ActionResult<{ verified: true }>> {
  const parsed = otpSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Mã OTP không hợp lệ.", "VALIDATION_ERROR");
  }

  try {
    await auth.api.verifyEmailOTP({
      body: {
        email: parsed.data.email,
        otp: parsed.data.otp,
      },
      headers: await headers(),
    });

    revalidatePath("/", "layout");
    revalidatePath("/me/profile");
    return ok({ verified: true });
  } catch (err) {
    if (err instanceof APIError) {
      const code = typeof err.body?.code === "string" ? err.body.code : "";
      if (code === "TOO_MANY_ATTEMPTS") {
        return fail("Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng gửi mã mới.", "TOO_MANY_ATTEMPTS");
      }
      if (code === "OTP_EXPIRED") {
        return fail("Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.", "OTP_EXPIRED");
      }
    }
    return fail("Mã OTP không chính xác hoặc đã hết hạn.", "INVALID_OTP");
  }
}

export async function requestResetOtpAction(
  input: ForgotPasswordInput,
): Promise<ActionResult<{ message: string; cooldownSeconds: number }>> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Địa chỉ email không hợp lệ.", "VALIDATION_ERROR");
  }

  const email = parsed.data.email;
  const remaining = await getRemainingCooldownSeconds([`forget-password-otp-${email}`]);
  if (remaining > 0) {
    // Suppress resend during 60s cooldown without revealing account existence
    return ok({ message: NEUTRAL_RESET_MESSAGE, cooldownSeconds: 60 });
  }

  const [existing] = await db
    .select({ id: users.id, status: users.status })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing && existing.status === "ACTIVE") {
    try {
      await auth.api.sendVerificationOTP({
        body: { email, type: "forget-password" },
        headers: await headers(),
      });
    } catch {
      // Intentionally swallow to prevent account enumeration
    }
  }

  return ok({ message: NEUTRAL_RESET_MESSAGE, cooldownSeconds: 60 });
}

export async function resetPasswordAction(
  input: ResetPasswordInput,
): Promise<ActionResult<{ reset: true }>> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Thông tin đặt lại mật khẩu không hợp lệ.", "VALIDATION_ERROR");
  }

  const { email, otp, newPassword } = parsed.data;

  try {
    await auth.api.resetPasswordEmailOTP({
      body: {
        email,
        otp,
        password: newPassword,
      },
      headers: await headers(),
    });
  } catch (err) {
    if (err instanceof APIError) {
      const code = typeof err.body?.code === "string" ? err.body.code : "";
      if (code === "TOO_MANY_ATTEMPTS") {
        return fail("Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng gửi mã mới.", "TOO_MANY_ATTEMPTS");
      }
      if (code === "OTP_EXPIRED") {
        return fail("Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.", "OTP_EXPIRED");
      }
    }
    return fail("Mã OTP không chính xác hoặc đã hết hạn.", "INVALID_OTP");
  }

  const [userRow] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (userRow) {
    await db.delete(sessions).where(eq(sessions.userId, userRow.id));

    try {
      await sendEmail({
        to: email,
        subject: "[TicketsCenter] Mật khẩu tài khoản đã được đặt lại",
        text: `Xin chào ${userRow.name},\n\nMật khẩu tài khoản TicketsCenter của bạn vừa được đặt lại thành công. Tất cả các phiên đăng nhập trước đó đã được đăng xuất.\n\nNếu bạn không thực hiện thao tác này, vui lòng liên hệ hỗ trợ ngay lập tức.`,
        html: `<p>Xin chào <strong>${escapeHtml(userRow.name)}</strong>,</p><p>Mật khẩu tài khoản TicketsCenter của bạn vừa được đặt lại thành công. Tất cả các phiên đăng nhập trước đó đã được đăng xuất.</p><p>Nếu bạn không thực hiện thao tác này, vui lòng liên hệ hỗ trợ ngay lập tức.</p>`,
      });
    } catch {
      // Best-effort confirmation email
    }
  }

  return ok({ reset: true });
}

export async function updateProfileAction(
  input: UpdateProfileInput,
): Promise<ActionResult<{ name: string; phone: string | null }>> {
  try {
    const user = await requireUser();
    const parsed = updateProfileSchema.safeParse(input);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Thông tin hồ sơ không hợp lệ.", "VALIDATION_ERROR");
    }

    const normalizedPhone = parsed.data.phone || null;

    await db
      .update(users)
      .set({
        name: parsed.data.name,
        phone: normalizedPhone,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    revalidatePath("/me/profile");
    revalidatePath("/", "layout");
    return ok({ name: parsed.data.name, phone: normalizedPhone });
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return fail(err.message, err.code);
    }
    return fail("Không thể cập nhật hồ sơ lúc này. Vui lòng thử lại sau.", "UPDATE_FAILED");
  }
}

export async function changePasswordAction(
  input: ChangePasswordInput,
): Promise<ActionResult<{ changed: true }>> {
  try {
    await requireUser();
    const parsed = changePasswordSchema.safeParse(input);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Thông tin mật khẩu không hợp lệ.", "VALIDATION_ERROR");
    }

    await auth.api.changePassword({
      body: {
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
        revokeOtherSessions: true,
      },
      headers: await headers(),
    });

    return ok({ changed: true });
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return fail(err.message, err.code);
    }
    if (err instanceof APIError) {
      return fail("Mật khẩu hiện tại không chính xác.", "INVALID_PASSWORD");
    }
    return fail("Không thể đổi mật khẩu lúc này. Vui lòng thử lại sau.", "CHANGE_PASSWORD_FAILED");
  }
}

const SESSION_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
  "better-auth.session_data",
  "__Secure-better-auth.session_data",
  ACTIVE_ORG_COOKIE,
];

export async function logoutAction(): Promise<ActionResult<{ signedOut: true }>> {
  try {
    await auth.api.signOut({
      headers: await headers(),
    });
  } catch {
    // Ignore if session already invalid
  }

  try {
    const cookieStore = await cookies();
    for (const cookieName of SESSION_COOKIE_NAMES) {
      if (cookieStore.has(cookieName)) {
        cookieStore.delete(cookieName);
      }
    }
  } catch {
    // Ignore cookie store cleanup errors outside request context
  }

  revalidatePath("/", "layout");
  return ok({ signedOut: true });
}
