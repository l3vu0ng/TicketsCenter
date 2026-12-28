"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { signInAction } from "../actions";

interface LoginFormProps {
  redirectTo?: string;
  notice?: string;
}

export function LoginForm({ redirectTo, notice }: LoginFormProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await signInAction({
        identifier,
        password,
        redirectTo,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      router.push(result.data.redirectTo);
      router.refresh();
    });
  }

  return (
    <div>
      <div className="d-flex border-bottom mb-4" role="tablist" aria-label="Chuyển đổi tài khoản">
        <span className="flex-fill text-center py-2 fw-bold border-bottom border-2 border-danger text-danger small">
          Đăng nhập
        </span>
        <Link
          href={redirectTo ? `/register?redirect=${encodeURIComponent(redirectTo)}` : "/register"}
          className="flex-fill text-center py-2 fw-semibold text-secondary text-decoration-none small"
        >
          Đăng ký
        </Link>
      </div>

      <h1 className="h4 fw-bold mb-1">Đăng nhập</h1>
      <p className="text-secondary small mb-4">
        Sử dụng địa chỉ email hoặc tên đăng nhập TicketsCenter của bạn.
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
          <label htmlFor="login-identifier" className="form-label small fw-semibold">
            Email hoặc tên đăng nhập *
          </label>
          <input
            id="login-identifier"
            name="identifier"
            type="text"
            className="form-control"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="name@example.com hoặc username"
            autoComplete="username"
            required
          />
        </div>

        <div>
          <div className="d-flex justify-content-between align-items-center mb-1">
            <label htmlFor="login-password" className="form-label small fw-semibold mb-0">
              Mật khẩu *
            </label>
            <Link
              href="/forgot-password"
              className="small text-danger text-decoration-none fw-semibold"
            >
              Quên mật khẩu?
            </Link>
          </div>
          <input
            id="login-password"
            name="password"
            type="password"
            className="form-control"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>

        <button type="submit" className="btn btn-tc-primary w-100 mt-1" disabled={isPending}>
          {isPending ? "Đang đăng nhập..." : "Đăng nhập"}
        </button>

        <div className="d-flex justify-content-between align-items-center small pt-2 border-top">
          <Link href="/" className="text-secondary text-decoration-none">
            ← Về trang chủ
          </Link>
          <Link href="/verify-email" className="text-dark text-decoration-underline">
            Xác minh email OTP
          </Link>
        </div>
      </form>
    </div>
  );
}
