import Link from "next/link";

export type BuyerNavTabKey = "profile" | "orders" | "tickets" | "refunds";

interface BuyerNavTabsProps {
  active: BuyerNavTabKey;
}

const TABS: Array<{ key: BuyerNavTabKey; href: string; label: string }> = [
  { key: "profile", href: "/me/profile", label: "Hồ sơ" },
  { key: "orders", href: "/me/orders", label: "Đơn hàng của tôi" },
  { key: "tickets", href: "/me/tickets", label: "Vé của tôi" },
  { key: "refunds", href: "/me/refunds", label: "Hoàn vé" },
];

export function BuyerNavTabs({ active }: BuyerNavTabsProps) {
  return (
    <nav className="tc-subnav-tabs tc-no-print" aria-label="Điều hướng tài khoản">
      {TABS.map((tab) => {
        const isActive = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            prefetch={false}
            aria-current={isActive ? "page" : undefined}
            className={`tc-subnav-tab${isActive ? " is-active" : ""}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
