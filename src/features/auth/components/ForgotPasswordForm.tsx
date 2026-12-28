"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { requestResetOtpAction } from "../actions";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    startTransition(async () => {
      const result = await requestResetOtpAction({ email });
      if (!result.ok) {
        setError(result.error);
        return;
      }

      const cleanEmail = email.trim().toLowerCase();
      setSubmittedEmail(cleanEmail);
      setNotice(result.data.message);
      setCooldown(result.data.cooldownSeconds);
    });
  }

  return (
    <div>
      <div className="d-flex border-bottom mb-4">
        <Link
          href="/login"
          className="flex-fill text-center py-2 fw-semibold text-secondary text-decoration-none small"
        >
          ← Đăng nhập
        </Link>
        <span className="flex-fill text-center py-2 fw-bold border-bottom border-2 border-danger text-danger small">
          Quên mật khẩu
        </span>
      </div>

      <h1 className="h4 fw-bold mb-1">Khôi phục mật khẩu</h1>
      <p className="text-secondary small mb-4">
        Nhập địa chỉ email tài khoản để nhận mã xác thực OTP 6 chữ số (hiệu lực 5 phút).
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

      <form onSubmit={handleSubmit} className="d-flex flex-column gap-3" noValidate>
        <div>
          <label htmlFor="forgot-email" className="form-label small fw-semibold">
            Email tài khoản *
          </label>
          <input
            id="forgot-email"
            name="email"
            type="email"
            className="form-control"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            autoComplete="email"
            required
          />
        </div>

        <button
          type="submit"
          className="btn btn-tc-primary w-100"
          disabled={isPending || cooldown > 0}
        >
          {isPending
            ? "Đang gửi mã OTP..."
            : cooldown > 0
              ? `Gửi lại sau (${cooldown}s)`
              : "Gửi mã OTP"}
        </button>

        {submittedEmail ? (
          <div className="tc-callout d-flex flex-column gap-2">
            <span>Đã nhận được mã OTP 6 chữ số trong hộp thư?</span>
            <Link
              href={`/reset-password?email=${encodeURIComponent(submittedEmail)}`}
              className="btn btn-tc-dark btn-sm align-self-start px-3 d-inline-flex align-items-center"
            >
              Tiếp tục đặt lại mật khẩu →
            </Link>
          </div>
        ) : null}

        <div className="d-flex justify-content-between small pt-2 border-top">
          <Link href="/login" className="text-secondary text-decoration-none">
            ← Quay lại đăng nhập
          </Link>
          <Link href="/reset-password" className="text-dark text-decoration-underline">
            Đã có mã OTP?
          </Link>
        </div>
      </form>
    </div>
  );
}
