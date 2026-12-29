import Link from "next/link";
import { LogoutButton } from "@/components/LogoutButton";
import { PortalFooter } from "@/components/PortalFooter";
import { type NavGroup, PortalSidebar } from "@/components/PortalSidebar";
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
        <div className="container-fluid px-3 px-lg-4 tc-header-inner">
          <div className="d-flex align-items-center gap-3 min-w-0">
            <Link href="/admin" className="tc-brand">
              TicketsCenter
            </Link>
            <span className="tc-pill tc-pill-red text-nowrap">Quản trị</span>
          </div>
          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            <span className="small text-secondary d-none d-xl-inline me-1 text-nowrap">
              {admin.name}
            </span>
            <Link href="/" className="btn btn-tc-outline px-3">
              <i className="fa-solid fa-store" aria-hidden="true" />
              <span className="d-none d-md-inline">Sàn bán vé</span>
            </Link>
            <LogoutButton redirectTo="/login" />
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
