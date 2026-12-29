import Link from "next/link";
import { PortalFooter } from "@/components/PortalFooter";
import { type NavGroup, PortalSidebar } from "@/components/PortalSidebar";
import { logoutAction } from "@/features/auth/actions";
import { requireAdmin } from "@/lib/session";

const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    heading: "Vận hành",
    items: [
      { href: "/admin", label: "Tổng quan", icon: "fa-gauge-high" },
      { href: "/admin/organizations", label: "Tổ chức", icon: "fa-building" },
      { href: "/admin/events", label: "Sự kiện", icon: "fa-calendar-check" },
      { href: "/admin/cancellations", label: "Yêu cầu hủy", icon: "fa-ban" },
      { href: "/admin/refunds", label: "Hoàn vé", icon: "fa-rotate-left" },
    ],
  },
  {
    heading: "Tài chính",
    items: [
      { href: "/admin/commission", label: "Hoa hồng", icon: "fa-percent" },
      { href: "/admin/settlements", label: "Quyết toán", icon: "fa-scale-balanced" },
      { href: "/admin/reports", label: "Báo cáo", icon: "fa-chart-column" },
    ],
  },
  {
    heading: "Hệ thống",
    items: [{ href: "/admin/audit", label: "Nhật ký", icon: "fa-scroll" }],
  },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin({ redirectOnFail: true });

  return (
    <div>
      <header className="tc-header tc-no-print">
        <div className="container-fluid px-4 tc-header-inner flex-wrap">
          <div className="d-flex align-items-center gap-3">
            <Link href="/admin" className="tc-brand">
              TicketsCenter
            </Link>
            <span className="tc-pill tc-pill-red">Quản trị hệ thống</span>
          </div>
          <div className="d-flex align-items-center gap-2">
            <span className="small text-secondary d-none d-lg-inline me-2">
              <i className="fa-solid fa-shield-halved me-1 text-danger" aria-hidden="true" />
              {admin.name}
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
        <PortalSidebar title="Quản lý hệ thống" groups={ADMIN_NAV_GROUPS} />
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
