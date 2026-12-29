"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { registerAction } from "../actions";

interface RegisterFormProps {
  redirectTo?: string;
}

export function RegisterForm({ redirectTo }: RegisterFormProps) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }

    startTransition(async () => {
      const result = await registerAction({
        username,
        name,
        email,
        phone,
        password,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      const params = new URLSearchParams({
        email: result.data.email,
        sent: result.data.otpSent ? "1" : "0",
      });
      if (redirectTo) {
        params.set("redirect", redirectTo);
      }

      router.push(`/verify-email?${params.toString()}`);
      router.refresh();
    });
  }

  return (
    <div>
      <nav className="d-flex border-bottom mb-4" aria-label="Chuyển đổi tài khoản">
        <Link
          href={redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : "/login"}
          className="flex-fill d-flex align-items-center justify-content-center fw-semibold text-secondary text-decoration-none small"
          style={{ minHeight: 44 }}
        >
          Đăng nhập
        </Link>
        <span
          className="flex-fill d-flex align-items-center justify-content-center fw-bold border-bottom border-2 border-danger text-danger small"
          style={{ minHeight: 44 }}
        >
          Đăng ký
        </span>
      </nav>

      <h1 className="h4 fw-bold mb-1">Tạo tài khoản mới</h1>
      <p className="text-secondary small mb-4">
        Đăng ký tài khoản để mua vé nhanh chóng, nhận mã QR và quản lý đơn hàng.
      </p>

      {error ? (
        <div className="alert alert-danger py-2 small mb-3" role="alert">
          {error}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="d-flex flex-column gap-3" noValidate>
        <div>
          <label htmlFor="reg-username" className="form-label small fw-semibold">
            Tên đăng nhập *
          </label>
          <input
            id="reg-username"
            name="username"
            type="text"
            className="form-control"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="nguyenvana"
            minLength={3}
            maxLength={100}
            autoComplete="username"
            required
          />
          <div className="form-text small">
            3–100 ký tự, chỉ gồm chữ cái không dấu, chữ số và ký tự <code>. _ -</code>
          </div>
        </div>

        <div>
          <label htmlFor="reg-name" className="form-label small fw-semibold">
            Họ và tên *
          </label>
          <input
            id="reg-name"
            name="name"
            type="text"
            className="form-control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nguyễn Văn A"
            minLength={2}
            maxLength={200}
            autoComplete="name"
            required
          />
        </div>

        <div>
          <label htmlFor="reg-email" className="form-label small fw-semibold">
            Địa chỉ email *
          </label>
          <input
            id="reg-email"
            name="email"
            type="email"
            className="form-control"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="email@example.com"
            maxLength={320}
            autoComplete="email"
            required
          />
        </div>

        <div>
          <label htmlFor="reg-phone" className="form-label small fw-semibold">
            Số điện thoại <span className="text-secondary fw-normal">(tùy chọn)</span>
          </label>
          <input
            id="reg-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            className="form-control"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+84 912 345 678"
            maxLength={30}
            autoComplete="tel"
          />
        </div>

        <div>
          <label htmlFor="reg-password" className="form-label small fw-semibold">
            Mật khẩu (tối thiểu 12 ký tự) *
          </label>
          <input
            id="reg-password"
            name="password"
            type="password"
            className="form-control"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Tối thiểu 12 ký tự"
            minLength={12}
            maxLength={256}
            autoComplete="new-password"
            required
          />
        </div>

        <div>
          <label htmlFor="reg-confirm-password" className="form-label small fw-semibold">
            Xác nhận mật khẩu *
          </label>
          <input
            id="reg-confirm-password"
            name="confirmPassword"
            type="password"
            className="form-control"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Nhập lại mật khẩu"
            minLength={12}
            maxLength={256}
            autoComplete="new-password"
            required
          />
        </div>

        <button type="submit" className="btn btn-tc-primary w-100 mt-1" disabled={isPending}>
          {isPending ? "Đang tạo tài khoản..." : "Đăng ký tài khoản"}
        </button>

        <div className="text-center small pt-2 border-top">
          <span className="text-secondary">Đã có tài khoản? </span>
          <Link
            href={redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : "/login"}
            className="fw-bold text-dark text-decoration-underline"
          >
            Đăng nhập
          </Link>
        </div>
      </form>
    </div>
  );
}
