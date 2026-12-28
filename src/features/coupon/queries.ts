import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { couponRedemptions, coupons, orders } from "@/db/schema";
import { type DiscountType, uuidSchema } from "./validators";

export interface OrganizerCouponItem {
  id: string;
  organizationId: string;
  code: string;
  discountType: DiscountType;
  percentageValue: number | null;
  fixedAmount: number | null;
  maxDiscountAmount: number | null;
  maxUses: number;
  validFrom: Date;
  validTo: Date;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  reservedCount: number;
  consumedCount: number;
  usedCount: number;
  totalRedemptions: number;
  orderReferenceCount: number;
  canDelete: boolean;
}

export async function listOrganizationCoupons(orgId: string): Promise<OrganizerCouponItem[]> {
  if (!uuidSchema.safeParse(orgId).success) {
    return [];
  }

  const couponRows = await db
    .select({
      id: coupons.id,
      organizationId: coupons.organizationId,
      code: coupons.code,
      discountType: coupons.discountType,
      percentageValue: coupons.percentageValue,
      fixedAmount: coupons.fixedAmount,
      maxDiscountAmount: coupons.maxDiscountAmount,
      maxUses: coupons.maxUses,
      validFrom: coupons.validFrom,
      validTo: coupons.validTo,
      active: coupons.active,
      createdAt: coupons.createdAt,
      updatedAt: coupons.updatedAt,
    })
    .from(coupons)
    .where(eq(coupons.organizationId, orgId))
    .orderBy(desc(coupons.createdAt), asc(coupons.id));

  if (couponRows.length === 0) {
    return [];
  }

  const couponIds = couponRows.map((c) => c.id);

  const [redemptionAgg, orderAgg] = await Promise.all([
    db
      .select({
        couponId: couponRedemptions.couponId,
        reservedCount: sql<number>`count(*) filter (where ${couponRedemptions.status} = 'RESERVED' and ${couponRedemptions.expiresAt} > now())::int`,
        consumedCount: sql<number>`count(*) filter (where ${couponRedemptions.status} = 'CONSUMED')::int`,
        totalRedemptions: sql<number>`count(*)::int`,
      })
      .from(couponRedemptions)
      .where(inArray(couponRedemptions.couponId, couponIds))
      .groupBy(couponRedemptions.couponId),
    db
      .select({
        couponId: orders.couponId,
        orderReferenceCount: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(inArray(orders.couponId, couponIds))
      .groupBy(orders.couponId),
  ]);

  const redemptionMap = new Map<
    string,
    { reservedCount: number; consumedCount: number; totalRedemptions: number }
  >();
  for (const row of redemptionAgg) {
    redemptionMap.set(row.couponId, {
      reservedCount: row.reservedCount,
      consumedCount: row.consumedCount,
      totalRedemptions: row.totalRedemptions,
    });
  }

  const orderCountMap = new Map<string, number>();
  for (const row of orderAgg) {
    if (row.couponId) {
      orderCountMap.set(row.couponId, row.orderReferenceCount);
    }
  }

  return couponRows.map((row) => {
    const r = redemptionMap.get(row.id) ?? {
      reservedCount: 0,
      consumedCount: 0,
      totalRedemptions: 0,
    };
    const orderReferenceCount = orderCountMap.get(row.id) ?? 0;

    return {
      id: row.id,
      organizationId: row.organizationId,
      code: row.code,
      discountType: row.discountType as DiscountType,
      percentageValue: row.percentageValue !== null ? Number(row.percentageValue) : null,
      fixedAmount: row.fixedAmount,
      maxDiscountAmount: row.maxDiscountAmount,
      maxUses: row.maxUses,
      validFrom: row.validFrom,
      validTo: row.validTo,
      active: row.active,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      reservedCount: r.reservedCount,
      consumedCount: r.consumedCount,
      usedCount: r.reservedCount + r.consumedCount,
      totalRedemptions: r.totalRedemptions,
      orderReferenceCount,
      canDelete: r.totalRedemptions === 0 && orderReferenceCount === 0,
    };
  });
}
