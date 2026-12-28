import Link from "next/link";

export default function ScannerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="tc-scanner-shell d-flex flex-column">
      <header className="tc-scanner-topbar">
        <Link href="/organizer" className="text-white text-decoration-none small fw-semibold">
          <i className="fa-solid fa-arrow-left me-2" aria-hidden="true" />
          Đổi sự kiện
        </Link>
        <span className="text-uppercase small fw-bold" style={{ letterSpacing: "0.08em" }}>
          Cổng soát vé
        </span>
      </header>
      <main id="main-content" className="container py-4 flex-grow-1" style={{ maxWidth: 1000 }}>
        {children}
      </main>
    </div>
  );
}
