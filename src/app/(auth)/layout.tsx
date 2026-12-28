import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="tc-auth-shell">
      <header className="tc-header">
        <div className="container tc-header-inner">
          <Link href="/" className="tc-brand">
            TicketsCenter
          </Link>
          <Link href="/" className="text-decoration-none text-dark fw-semibold small">
            Trang chủ
          </Link>
        </div>
      </header>
      <main id="main-content" className="container flex-grow-1 d-flex align-items-start">
        <div className="tc-auth-card">{children}</div>
      </main>
      <footer className="text-center py-3 small text-secondary border-top bg-white">
        © 2026 TicketsCenter.
      </footer>
    </div>
  );
}
