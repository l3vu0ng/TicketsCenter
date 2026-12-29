"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { sanitizeRedirectPath } from "@/lib/redirect";
import { sendVerifyOtpAction, verifyEmailOtpAction } from "../actions";

interface VerifyEmailFormProps {
  initialEmail?: string;
  initialSent?: boolean;
  initialCode?: string;
  redirectTo?: string;
}

export function VerifyEmailForm({
  initialEmail = "",
  initialSent = false,
  initialCode = "",
  redirectTo,
}: VerifyEmailFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState(initialCode);
  const [cooldown, setCooldown] = useState(initialSent ? 60 : 0);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    initialSent
      ? "Email chào mừng kèm nút xác minh tài khoản đã được gửi đến hộp thư của bạn. Hãy bấm nút trong email hoặc nhập mã 6 chữ số bên dưới."
      : null,
  );
  const [isVerifying, startVerifyTransition] = useTransition();
  const [isSending, startSendTransition] = useTransition();
  const autoAttemptedRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  // One-click verification when user clicks the button in their verification email
  useEffect(() => {
    if (autoAttemptedRef.current) return;
    if (!initialEmail || initialCode.length !== 6) return;

    autoAttemptedRef.current = true;
    startVerifyTransition(async () => {
      const result = await verifyEmailOtpAction({ email: initialEmail, otp: initialCode });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setVerified(true);
      const target = sanitizeRedirectPath(redirectTo, "/me/profile");
      window.setTimeout(() => {
        router.push(target);
        router.refresh();
      }, 900);
    });
  }, [initialEmail, initialCode, redirectTo, router]);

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
      setNotice("Email xác minh mới kèm nút kích hoạt và mã 6 số đã được gửi tới hộp thư của bạn.");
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

      setVerified(true);
      const target = sanitizeRedirectPath(redirectTo, "/me/profile");
      router.push(target);
      router.refresh();
    });
  }

  if (verified) {
    return (
      <div className="text-center py-3">
        <div className="text-success mb-3">
          <i className="fa-solid fa-circle-check fa-3x" aria-hidden="true" />
        </div>
        <h1 className="h4 fw-bold mb-2">Xác minh email thành công</h1>
        <p className="text-secondary small mb-4">
          Tài khoản của bạn đã được kích hoạt đầy đủ. Đang chuyển hướng về hồ sơ cá nhân...
        </p>
        <Link href="/me/profile" className="btn btn-tc-primary px-4">
          Tiếp tục ngay
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="d-flex align-items-center gap-2 mb-3">
        <span
          className="d-inline-flex align-items-center justify-content-center bg-dark text-white"
          style={{ width: 40, height: 40 }}
          aria-hidden="true"
        >
          <i className="fa-regular fa-envelope-open" />
        </span>
        <div>
          <h1 className="h4 fw-bold mb-0">Kiểm tra hộp thư của bạn</h1>
          <p className="text-secondary small mb-0">Xác minh email để kích hoạt đặt vé</p>
        </div>
      </div>

      <p className="text-secondary small mb-3">
        Nhấn nút <strong>&ldquo;Xác minh tài khoản ngay&rdquo;</strong> trong email chúng tôi vừa
        gửi, hoặc nhập mã xác thực 6 chữ số bên dưới.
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
            Email nhận thư xác minh *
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
                  : "Gửi lại email"}
            </button>
          </div>
          {cooldown > 0 ? (
            <div className="form-text small tc-tabular" role="status" aria-live="polite">
              Có thể gửi lại email xác minh sau {cooldown} giây.
            </div>
          ) : null}
        </div>

        <div>
          <label htmlFor="verify-otp" className="form-label small fw-semibold">
            Mã xác minh 6 chữ số *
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
            Mã có hiệu lực trong 5 phút; nhập sai quá 5 lần sẽ bị hủy.
          </div>
        </div>

        <button type="submit" className="btn btn-tc-primary w-100 mt-1" disabled={isVerifying}>
          {isVerifying ? "Đang xác minh..." : "Xác nhận kích hoạt tài khoản"}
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
