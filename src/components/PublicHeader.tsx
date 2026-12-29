import Link from "next/link";
import { getSearchSuggestions } from "@/features/event/search-suggest";
import { getCurrentUser, type SessionUser } from "@/lib/session";
import { LiveSearchBar } from "./LiveSearchBar";
import { MobileSearchToggle } from "./MobileSearchToggle";
import { UserMenu } from "./UserMenu";

export async function PublicHeader() {
  const [user, hotSuggestions] = await Promise.all([
    getCurrentUser().catch((): SessionUser | null => null),
    getSearchSuggestions("", 5),
  ]);

  return (
    <header className="tc-header tc-no-print">
      <div className="container tc-header-inner">
        <Link href="/" className="tc-brand">
          TicketsCenter
        </Link>

        <LiveSearchBar
          initialHotSuggestions={hotSuggestions}
          className="d-none d-md-block"
        />

        <nav className="d-flex align-items-center gap-2 flex-shrink-0" aria-label="Tài khoản">
          <MobileSearchToggle initialHotSuggestions={hotSuggestions} />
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
