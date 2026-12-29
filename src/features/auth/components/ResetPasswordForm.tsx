"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { resetPasswordAction } from "../actions";

interface ResetPasswordFormProps {
  initialEmail?: string;
  initialCode?: string;
}

export function ResetPasswordForm({
  initialEmail = "",
  initialCode = "",
}: ResetPasswordFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState(initialCode);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }

    startTransition(async () => {
      const result = await resetPasswordAction({
        email,
        otp,
        newPassword,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      router.push("/login?reset=1");
      router.refresh();
    });
  }

  return (
    <div>
      <div className="d-flex border-bottom mb-4">
        <Link
          href="/forgot-password"
          className="flex-fill text-center py-2 fw-semibold text-secondary text-decoration-none small"
        >
          ← Quên mật khẩu
        </Link>
        <span className="flex-fill text-center py-2 fw-bold border-bottom border-2 border-danger text-danger small">
          Đặt lại mật khẩu
        </span>
      </div>

      <h1 className="h4 fw-bold mb-1">Thiết lập mật khẩu mới</h1>
      <p className="text-secondary small mb-4">
        Nhập email, mã OTP 6 chữ số và mật khẩu mới (tối thiểu 12 ký tự). Tất cả phiên đăng nhập cũ
        sẽ bị thu hồi sau khi cập nhật.
      </p>

      {error ? (
        <div className="alert alert-danger py-2 small mb-3" role="alert">
          {error}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="d-flex flex-column gap-3" noValidate>
        <div>
          <label htmlFor="reset-email" className="form-label small fw-semibold">
            Email tài khoản *
          </label>
          <input
            id="reset-email"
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

        <div>
          <label htmlFor="reset-otp" className="form-label small fw-semibold">
            Mã OTP (6 chữ số) *
          </label>
          <input
            id="reset-otp"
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
        </div>

        <div>
          <label htmlFor="reset-password" className="form-label small fw-semibold">
            Mật khẩu mới (tối thiểu 12 ký tự) *
          </label>
          <input
            id="reset-password"
            name="newPassword"
            type="password"
            className="form-control"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Ít nhất 12 ký tự"
            minLength={12}
            maxLength={256}
            autoComplete="new-password"
            required
          />
        </div>

        <div>
          <label htmlFor="reset-confirm-password" className="form-label small fw-semibold">
            Xác nhận mật khẩu mới *
          </label>
          <input
            id="reset-confirm-password"
            name="confirmPassword"
            type="password"
            className="form-control"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Nhập lại mật khẩu mới"
            minLength={12}
            maxLength={256}
            autoComplete="new-password"
            required
          />
        </div>

        <button type="submit" className="btn btn-tc-primary w-100 mt-1" disabled={isPending}>
          {isPending ? "Đang cập nhật..." : "Cập nhật mật khẩu mới"}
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
