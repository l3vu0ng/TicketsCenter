import Link from "next/link";
import { getCurrentUser, type SessionUser } from "@/lib/session";
import { MobileSearchToggle } from "./MobileSearchToggle";
import { UserMenu } from "./UserMenu";

export async function PublicHeader() {
  let user: SessionUser | null = null;
  try {
    user = await getCurrentUser();
  } catch {
    user = null;
  }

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
          <button type="submit" className="btn btn-tc-dark">
            <i className="fa-solid fa-magnifying-glass d-lg-none" aria-hidden="true" />
            <span className="d-none d-lg-inline">Tìm kiếm</span>
            <span className="visually-hidden d-lg-none">Tìm kiếm</span>
          </button>
        </form>

        <nav className="d-flex align-items-center gap-2 flex-shrink-0" aria-label="Tài khoản">
          <MobileSearchToggle />
          {user ? (
            <>
              <Link
                href="/me/tickets"
                prefetch={false}
                className="btn btn-tc-outline px-3 d-none d-lg-inline-flex align-items-center gap-2"
                title="Vé của tôi"
              >
                <i className="fa-solid fa-ticket" aria-hidden="true" />
                <span>Vé của tôi</span>
              </Link>
              <UserMenu user={user} />
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
              >
                Đăng nhập
              </Link>
              <Link
                href="/register"
                className="btn btn-tc-primary px-3 d-none d-sm-inline-flex align-items-center"
              >
                Đăng ký
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
