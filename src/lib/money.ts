/**
 * Pure financial, coupon, ticket allocation, commission, and check-in window rules.
 * All VND monetary amounts are integer numbers (safe up to 9×10^15 VND).
 */

export const MAX_HOLD_TICKETS = 8;
export const HOLD_DURATION_MS = 10 * 60 * 1000;
export const CHECK_IN_OPEN_BEFORE_MS = 60 * 60 * 1000;
export const COUPON_MAX_PERCENT = 30;

export function formatVnd(amount: number): string {
  if (amount === 0) return "Miễn phí";
  return `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
}

export function formatCurrencyVnd(amount: number): string {
  if (amount === 0) return "0 ₫";
  return `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
}

export interface CouponInput {
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  percentageValue?: number | null;
  fixedAmount?: number | null;
  maxDiscountAmount?: number | null;
}

/**
 * Exact coupon discount calculation (SPEC §3.5):
 * - Hard ceiling of 30% of subtotal, floored to integer VND.
 * - Optional maxDiscountAmount further caps the discount.
 */
export function calculateCouponDiscount(subtotal: number, coupon: CouponInput): number {
  if (subtotal <= 0) return 0;
  const cap30 = Math.floor((subtotal * COUPON_MAX_PERCENT) / 100);

  let base = 0;
  if (coupon.discountType === "PERCENTAGE") {
    const pct = coupon.percentageValue ?? 0;
    if (pct <= 0 || pct > COUPON_MAX_PERCENT) return 0;
    base = Math.min(Math.floor((subtotal * pct) / 100), cap30);
  } else {
    const fixed = coupon.fixedAmount ?? 0;
    if (fixed <= 0) return 0;
    base = Math.min(Math.floor(fixed), cap30);
  }

  if (coupon.maxDiscountAmount != null && coupon.maxDiscountAmount >= 0) {
    return Math.min(base, Math.floor(coupon.maxDiscountAmount));
  }
  return base;
}

export interface TicketPriceUnit {
  orderItemId: string;
  ordinal: number;
  unitPrice: number;
}

export interface AllocatedTicketUnit extends TicketPriceUnit {
  discount: number;
  paidAmount: number;
}

/**
 * Largest-remainder proportional discount allocation (SPEC §3.7).
 * Guarantees SUM(paidAmount) === subtotal - totalDiscount.
 */
export function allocateTicketPaidAmounts(
  units: TicketPriceUnit[],
  totalDiscount: number,
): AllocatedTicketUnit[] {
  if (units.length === 0) return [];
  const subtotal = units.reduce((sum, u) => sum + u.unitPrice, 0);

  if (subtotal === 0 || totalDiscount <= 0) {
    return units.map((u) => ({ ...u, discount: 0, paidAmount: u.unitPrice }));
  }

  const clampedDiscount = Math.min(Math.floor(totalDiscount), subtotal);
  const scored = units.map((u, idx) => {
    const numerator = clampedDiscount * u.unitPrice;
    const base = Math.floor(numerator / subtotal);
    const remainder = numerator % subtotal;
    return { u, idx, base, remainder };
  });

  const allocatedBase = scored.reduce((sum, s) => sum + s.base, 0);
  const leftover = clampedDiscount - allocatedBase;

  const ranked = [...scored].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    if (a.u.orderItemId !== b.u.orderItemId) return a.u.orderItemId.localeCompare(b.u.orderItemId);
    return a.u.ordinal - b.u.ordinal;
  });

  const extraIndices = new Set(ranked.slice(0, leftover).map((r) => r.idx));

  return scored.map((s) => {
    const discount = s.base + (extraIndices.has(s.idx) ? 1 : 0);
    return {
      ...s.u,
      discount,
      paidAmount: s.u.unitPrice - discount,
    };
  });
}

/**
 * Per-order commission formula (SPEC §3.10):
 * - fixedFee is per order, waived when remaining === 0 (free or 100% refunded).
 * - Rounded half-up to integer VND and capped at remaining.
 */
export function calculateOrderCommission(params: {
  ticketRevenue: number;
  completedRefund: number;
  ratePercent: number;
  fixedFee: number;
}): { remaining: number; commission: number; net: number } {
  const remaining = params.ticketRevenue - params.completedRefund;
  if (remaining < 0) {
    throw new Error("Completed refund cannot exceed ticket revenue");
  }
  if (remaining === 0) {
    return { remaining: 0, commission: 0, net: 0 };
  }
  const percentFee = Math.round((remaining * params.ratePercent) / 100);
  const commission = Math.min(remaining, percentFee + params.fixedFee);
  return { remaining, commission, net: remaining - commission };
}

/**
 * Check-in window (SPEC §3.8):
 * Open iff event is PUBLISHED and [startTime - 60min, endTime) contains now.
 * Archived PUBLISHED events still allow valid ticket check-in.
 */
export function isCheckInWindowOpen(event: {
  status: string;
  startTime: Date;
  endTime: Date;
}, now = new Date()): boolean {
  if (event.status !== "PUBLISHED") return false;
  const openAt = event.startTime.getTime() - CHECK_IN_OPEN_BEFORE_MS;
  const t = now.getTime();
  return t >= openAt && t < event.endTime.getTime();
}
