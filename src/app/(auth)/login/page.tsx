import Link from "next/link";

export default function LoginPage() {
  return (
    <div>
      <h1 className="h4 fw-bold mb-1">Đăng nhập</h1>
      <p className="text-secondary small mb-4">Sử dụng email hoặc tên đăng nhập TicketsCenter.</p>

      <div className="d-flex flex-column gap-3">
        <div>
          <label htmlFor="identifier" className="form-label small fw-semibold">
            Email hoặc Username
          </label>
          <input id="identifier" type="text" className="form-control" placeholder="name@example.com" />
        </div>
        <div>
          <label htmlFor="password" className="form-label small fw-semibold">
            Mật khẩu (tối thiểu 12 ký tự)
          </label>
          <input id="password" type="password" className="form-control" />
        </div>
        <button type="button" className="btn btn-tc-primary w-100 mt-1" disabled>
          Đăng nhập (đấu nối Better Auth ở Phase 1)
        </button>
        <div className="d-flex justify-content-between small pt-2">
          <Link href="/" className="text-secondary text-decoration-none">
            ← Về trang chủ
          </Link>
          <span className="text-secondary">OTP 6 số · Resend</span>
        </div>
      </div>
    </div>
  );
}
