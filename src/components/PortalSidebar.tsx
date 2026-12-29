"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
}

export interface NavGroup {
  heading: string;
  items: NavItem[];
}

export interface PortalSidebarProps {
  title: string;
  items?: NavItem[];
  groups?: NavGroup[];
}

function isNavItemActive(pathname: string, href: string): boolean {
  return (
    pathname === href ||
    (href !== "/organizer" && href !== "/admin" && pathname.startsWith(`${href}/`))
  );
}

export function PortalSidebar({ title, items, groups }: PortalSidebarProps) {
  const pathname = usePathname();

  const resolvedGroups: NavGroup[] =
    groups && groups.length > 0
      ? groups
      : items && items.length > 0
        ? [{ heading: "", items }]
        : [];

  return (
    <aside className="tc-sidebar tc-no-print" aria-label={title}>
      <div className="tc-sidebar-groups">
        {resolvedGroups.map((group, groupIndex) => (
          <div key={group.heading || `group-${groupIndex}`}>
            {group.heading ? (
              <div className="tc-sidebar-group-heading">{group.heading}</div>
            ) : null}
            <ul className="tc-sidebar-nav">
              {group.items.map((item) => {
                const active = isNavItemActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      prefetch={false}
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
          </div>
        ))}
      </div>
    </aside>
  );
}
