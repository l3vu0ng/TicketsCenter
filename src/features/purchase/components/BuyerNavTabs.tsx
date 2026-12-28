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
    <nav
      className="d-flex flex-wrap gap-2 border-bottom pb-3 mb-4 tc-no-print"
      aria-label="Điều hướng tài khoản"
    >
      {TABS.map((tab) => {
        const isActive = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            className={`btn ${isActive ? "btn-tc-dark" : "btn-tc-outline"} px-3 d-inline-flex align-items-center`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
