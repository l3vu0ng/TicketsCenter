import Link from "next/link";

export function PublicHeader() {
  return (
    <header className="tc-header tc-no-print">
      <div className="container tc-header-inner">
        <Link href="/" className="tc-brand">
          TicketsCenter
        </Link>

        <form action="/" method="get" className="tc-search-bar d-none d-md-flex" role="search">
          <input
            type="search"
            name="keyword"
            className="form-control"
            placeholder="Tìm sự kiện, nghệ sĩ, địa điểm..."
            maxLength={100}
            aria-label="Tìm kiếm sự kiện"
          />
          <button type="submit" className="btn btn-tc-dark px-4">
            Tìm kiếm
          </button>
        </form>

        <nav className="d-flex align-items-center gap-2" aria-label="Tài khoản">
          <Link href="/login" className="btn btn-tc-outline px-3 d-inline-flex align-items-center">
            Đăng nhập
          </Link>
          <Link
            href="/register"
            className="btn btn-tc-primary px-3 d-none d-sm-inline-flex align-items-center"
          >
            Đăng ký
          </Link>
        </nav>
      </div>
    </header>
  );
}
