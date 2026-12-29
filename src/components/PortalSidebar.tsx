"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
}

export function PortalSidebar({ title, items }: { title: string; items: NavItem[] }) {
  const pathname = usePathname();

  return (
    <aside className="tc-sidebar tc-no-print" aria-label={title}>
      <div className="tc-sidebar-title">{title}</div>
      <ul className="tc-sidebar-nav">
        {items.map((item) => {
          const active =
            pathname === item.href ||
            (item.href !== "/organizer" &&
              item.href !== "/admin" &&
              pathname.startsWith(`${item.href}/`));
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={active ? "active" : undefined}
                aria-current={active ? "page" : undefined}
              >
                <i className={`fa-solid ${item.icon} fa-fw`} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="px-3 pt-3 border-top">
        <Link href="/" className="text-decoration-none text-secondary small fw-semibold">
          <i className="fa-solid fa-arrow-left me-2" aria-hidden="true" />
          Khám phá sự kiện
        </Link>
      </div>
    </aside>
  );
}
