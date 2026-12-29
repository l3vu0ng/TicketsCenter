import type { SaleBadge } from "./catalog-queries";

export const SALE_BADGE_META: Record<
  SaleBadge,
  { label: string; variant: "success" | "amber" | "neutral" }
> = {
  ON_SALE: { label: "Đang mở bán", variant: "success" },
  UPCOMING_SALE: { label: "Sắp mở bán", variant: "amber" },
  SALE_ENDED: { label: "Hết hạn bán", variant: "neutral" },
};
