"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { sendVerifyOtpAction, verifyEmailOtpAction } from "../actions";

interface VerifyEmailFormProps {
  initialEmail?: string;
  initialSent?: boolean;
  redirectTo?: string;
}

export function VerifyEmailForm({
  initialEmail = "",
  initialSent = false,
  redirectTo,
}: VerifyEmailFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(initialSent ? 60 : 0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    initialSent
      ? "Mã xác thực OTP 6 chữ số đã được gửi đến email của bạn. Vui lòng kiểm tra hộp thư (kể cả thư mục Spam)."
      : null,
  );
  const [isVerifying, startVerifyTransition] = useTransition();
  const [isSending, startSendTransition] = useTransition();

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  function handleSendOtp() {
    setError(null);
    setNotice(null);

    startSendTransition(async () => {
      const result = await sendVerifyOtpAction(email);
      if (!result.ok) {
        setError(result.error);
        return;
      }

      setEmail(result.data.email);
      setCooldown(result.data.cooldownSeconds);
      setNotice("Mã xác thực OTP mới đã được gửi đến email của bạn.");
    });
  }

  function handleVerify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    startVerifyTransition(async () => {
      const result = await verifyEmailOtpAction({ email, otp });
      if (!result.ok) {
        setError(result.error);
        return;
      }

      const target =
        redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
          ? redirectTo
          : "/me/profile";
      router.push(target);
      router.refresh();
    });
  }

  return (
    <div>
      <div className="d-flex border-bottom mb-4">
        <Link
          href="/login"
          className="flex-fill text-center py-2 fw-semibold text-secondary text-decoration-none small"
        >
          Đăng nhập
        </Link>
        <Link
          href="/register"
          className="flex-fill text-center py-2 fw-semibold text-secondary text-decoration-none small"
        >
          Đăng ký
        </Link>
        <span className="flex-fill text-center py-2 fw-bold border-bottom border-2 border-danger text-danger small">
          Xác minh OTP
        </span>
      </div>

      <h1 className="h4 fw-bold mb-1">Xác minh email tài khoản</h1>
      <p className="text-secondary small mb-4">
        Nhập địa chỉ email và mã OTP 6 chữ số để kích hoạt tính năng giữ chỗ và đặt vé.
      </p>

      {notice ? (
        <div className="alert alert-success py-2 small mb-3" role="status" aria-live="polite">
          {notice}
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-danger py-2 small mb-3" role="alert">
          {error}
        </div>
      ) : null}

      <form onSubmit={handleVerify} className="d-flex flex-column gap-3" noValidate>
        <div>
          <label htmlFor="verify-email" className="form-label small fw-semibold">
            Email tài khoản *
          </label>
          <div className="d-flex gap-2">
            <input
              id="verify-email"
              name="email"
              type="email"
              className="form-control"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              autoComplete="email"
              required
            />
            <button
              type="button"
              className="btn btn-tc-dark px-3 text-nowrap"
              onClick={handleSendOtp}
              disabled={isSending || cooldown > 0}
            >
              {isSending
                ? "Đang gửi..."
                : cooldown > 0
                  ? `Gửi lại (${cooldown}s)`
                  : "Gửi OTP"}
            </button>
          </div>
          {cooldown > 0 ? (
            <div className="form-text small tc-tabular" role="status" aria-live="polite">
              Có thể gửi lại mã OTP sau {cooldown} giây.
            </div>
          ) : null}
        </div>

        <div>
          <label htmlFor="verify-otp" className="form-label small fw-semibold">
            Mã OTP (6 chữ số) *
          </label>
          <input
            id="verify-otp"
            name="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            className="form-control tc-mono tc-tabular fs-5 text-center"
            style={{ letterSpacing: "0.35em" }}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="000000"
            maxLength={6}
            required
          />
          <div className="form-text small">
            Mã OTP có hiệu lực trong 5 phút; nhập sai quá 5 lần sẽ bị hủy.
          </div>
        </div>

        <button type="submit" className="btn btn-tc-primary w-100 mt-1" disabled={isVerifying}>
          {isVerifying ? "Đang xác minh..." : "Xác nhận & Hoàn tất"}
        </button>

        <div className="text-center small pt-2 border-top">
          <Link href="/login" className="text-secondary text-decoration-none">
            ← Quay lại đăng nhập
          </Link>
        </div>
      </form>
    </div>
  );
}
