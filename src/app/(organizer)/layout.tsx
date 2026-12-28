import Link from "next/link";
import { type NavItem, PortalSidebar } from "@/components/PortalSidebar";

const ORGANIZER_NAV: NavItem[] = [
  { href: "/organizer", label: "Tổng quan", icon: "fa-chart-line" },
  { href: "/organizer/events", label: "Sự kiện", icon: "fa-calendar-days" },
  { href: "/organizer/cancellations", label: "Yêu cầu hủy", icon: "fa-ban" },
  { href: "/organizer/coupons", label: "Khuyến mãi", icon: "fa-ticket" },
  { href: "/organizer/members", label: "Thành viên", icon: "fa-users" },
  { href: "/check-in", label: "Soát vé", icon: "fa-qrcode" },
  { href: "/organizer/reports", label: "Báo cáo", icon: "fa-file-invoice-dollar" },
];

export default function OrganizerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <header className="tc-header tc-no-print">
        <div className="container-fluid px-4 tc-header-inner">
          <div className="d-flex align-items-center gap-3">
            <Link href="/organizer" className="tc-brand">
              TicketsCenter
            </Link>
            <span className="tc-pill">Ban Tổ Chức</span>
          </div>
          <Link href="/" className="btn btn-tc-outline px-3 d-inline-flex align-items-center">
            Xem sàn bán vé
          </Link>
        </div>
      </header>
      <div className="tc-portal-shell">
        <PortalSidebar title="Quản lý tổ chức" items={ORGANIZER_NAV} />
        <main id="main-content" className="tc-portal-main">
          {children}
        </main>
      </div>
    </div>
  );
}
