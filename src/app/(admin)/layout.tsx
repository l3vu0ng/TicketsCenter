import Link from "next/link";
import { type NavItem, PortalSidebar } from "@/components/PortalSidebar";

const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Tổng quan", icon: "fa-gauge-high" },
  { href: "/admin/organizations", label: "Tổ chức", icon: "fa-building" },
  { href: "/admin/events", label: "Sự kiện", icon: "fa-calendar-check" },
  { href: "/admin/refunds", label: "Hoàn vé", icon: "fa-rotate-left" },
  { href: "/admin/reports", label: "Báo cáo", icon: "fa-chart-column" },
  { href: "/admin/commission", label: "Hoa hồng", icon: "fa-percent" },
  { href: "/admin/settlements", label: "Quyết toán", icon: "fa-scale-balanced" },
  { href: "/admin/audit", label: "Nhật ký", icon: "fa-scroll" },
  { href: "/admin/cancellations", label: "Yêu cầu hủy", icon: "fa-ban" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <header className="tc-header tc-no-print">
        <div className="container-fluid px-4 tc-header-inner">
          <div className="d-flex align-items-center gap-3">
            <Link href="/admin" className="tc-brand">
              TicketsCenter
            </Link>
            <span className="tc-pill tc-pill-red">Quản Trị Hệ Thống</span>
          </div>
          <Link href="/" className="btn btn-tc-outline px-3 d-inline-flex align-items-center">
            Xem sàn bán vé
          </Link>
        </div>
      </header>
      <div className="tc-portal-shell">
        <PortalSidebar title="Quản lý hệ thống" items={ADMIN_NAV} />
        <main id="main-content" className="tc-portal-main">
          {children}
        </main>
      </div>
    </div>
  );
}
