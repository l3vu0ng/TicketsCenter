import Link from "next/link";
import { OrgSwitcher } from "@/components/OrgSwitcher";
import { PortalFooter } from "@/components/PortalFooter";
import { type NavGroup, PortalSidebar } from "@/components/PortalSidebar";
import { logoutAction } from "@/features/auth/actions";
import { getOrganizerContext } from "@/features/organization/queries";

const ORGANIZER_NAV_GROUPS: NavGroup[] = [
  {
    heading: "Sự kiện",
    items: [
      { href: "/organizer", label: "Tổng quan", icon: "fa-chart-line" },
      { href: "/organizer/events", label: "Sự kiện", icon: "fa-calendar-days" },
      { href: "/check-in", label: "Soát vé", icon: "fa-qrcode" },
    ],
  },
  {
    heading: "Kinh doanh",
    items: [
      { href: "/organizer/coupons", label: "Mã giảm giá", icon: "fa-ticket" },
      { href: "/organizer/reports", label: "Báo cáo", icon: "fa-file-invoice-dollar" },
    ],
  },
  {
    heading: "Vận hành",
    items: [
      { href: "/organizer/members", label: "Nhân sự", icon: "fa-users" },
      { href: "/organizer/cancellations", label: "Yêu cầu hủy", icon: "fa-ban" },
    ],
  },
];

export default async function OrganizerLayout({ children }: { children: React.ReactNode }) {
  const { user, activeOrg, managerOrgs } = await getOrganizerContext();

  return (
    <div>
      <header className="tc-header tc-no-print">
        <div className="container-fluid px-4 tc-header-inner flex-wrap">
          <div className="d-flex align-items-center gap-3 flex-wrap">
            <Link href="/organizer" className="tc-brand">
              TicketsCenter
            </Link>
            <span className="tc-pill">Ban tổ chức</span>
            <OrgSwitcher orgs={managerOrgs} activeOrgId={activeOrg.organizationId} />
          </div>
          <div className="d-flex align-items-center gap-2">
            <span className="small text-secondary d-none d-lg-inline me-2">
              <i className="fa-regular fa-user me-1" aria-hidden="true" />
              {user.name}
            </span>
            <Link href="/" className="btn btn-tc-outline px-3 d-inline-flex align-items-center">
              Xem sàn bán vé
            </Link>
            <form action={logoutAction}>
              <button
                type="submit"
                className="btn btn-tc-dark px-3 d-inline-flex align-items-center"
                title="Đăng xuất"
              >
                <i className="fa-solid fa-right-from-bracket me-1" aria-hidden="true" />
                <span className="d-none d-sm-inline">Đăng xuất</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="tc-portal-shell">
        <PortalSidebar title="Quản lý tổ chức" groups={ORGANIZER_NAV_GROUPS} />
        <div className="tc-portal-content">
          <main id="main-content" className="tc-portal-main">
            {children}
          </main>
          <PortalFooter />
        </div>
      </div>
    </div>
  );
}
