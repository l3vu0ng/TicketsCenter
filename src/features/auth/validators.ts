import { z } from "zod";

const emailField = z
  .string()
  .trim()
  .max(320, "Email tối đa 320 ký tự.")
  .email("Địa chỉ email không hợp lệ.")
  .transform((value) => value.toLowerCase());

const usernameField = z
  .string()
  .trim()
  .min(3, "Tên đăng nhập phải có từ 3 đến 100 ký tự.")
  .max(100, "Tên đăng nhập phải có từ 3 đến 100 ký tự.")
  .regex(
    /^[a-zA-Z0-9._-]+$/,
    "Tên đăng nhập chỉ được chứa chữ cái không dấu, chữ số và ký tự . _ -",
  )
  .transform((value) => value.toLowerCase());

const nameField = z
  .string()
  .trim()
  .min(2, "Họ và tên phải có từ 2 đến 200 ký tự.")
  .max(200, "Họ và tên phải có từ 2 đến 200 ký tự.");

const phoneField = z
  .string()
  .trim()
  .refine(
    (value) => value === "" || /^[0-9+ ]{8,30}$/.test(value),
    "Số điện thoại phải từ 8 đến 30 ký tự, chỉ gồm chữ số, dấu + và khoảng trắng.",
  )
  .optional()
  .default("");

const passwordField = z
  .string()
  .min(12, "Mật khẩu phải có từ 12 đến 256 ký tự.")
  .max(256, "Mật khẩu phải có từ 12 đến 256 ký tự.");

const otpField = z.string().trim().regex(/^\d{6}$/, "Mã OTP phải gồm đúng 6 chữ số.");

export const registerSchema = z.object({
  username: usernameField,
  email: emailField,
  name: nameField,
  phone: phoneField,
  password: passwordField,
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Vui lòng nhập email hoặc tên đăng nhập."),
  password: z.string().min(1, "Vui lòng nhập mật khẩu."),
});

export const otpSchema = z.object({
  email: emailField,
  otp: otpField,
});

export const forgotPasswordSchema = z.object({
  email: emailField,
});

export const resetPasswordSchema = z.object({
  email: emailField,
  otp: otpField,
  newPassword: passwordField,
});

export const updateProfileSchema = z.object({
  name: nameField,
  phone: phoneField,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại."),
  newPassword: passwordField,
});

export type RegisterInput = z.input<typeof registerSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type OtpInput = z.input<typeof otpSchema>;
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;
