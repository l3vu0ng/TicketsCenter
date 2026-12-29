import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { couponRedemptions, coupons, orders, organizations } from "@/db/schema";
import { appendAuditLog } from "@/lib/audit";
import {
  couponInputSchema,
  type CouponRawInput,
  toggleCouponActiveSchema,
  uuidSchema,
} from "./validators";

export type CouponServiceErrorCode =
  | "VALIDATION_ERROR"
  | "COUPON_NOT_FOUND"
  | "DUPLICATE_CODE"
  | "MAX_USES_BELOW_USED"
  | "COUPON_IN_USE"
  | "FORBIDDEN";

export class CouponServiceError extends Error {
  readonly code: CouponServiceErrorCode;

  constructor(code: CouponServiceErrorCode, message: string) {
    super(message);
    this.name = "CouponServiceError";
    this.code = code;
  }
}

function assertUuid(value: string, label: string): void {
  if (!uuidSchema.safeParse(value).success) {
    throw new CouponServiceError("VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
}

function isDuplicateCouponCodeError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as {
    code?: string;
    constraint_name?: string;
    constraint?: string;
    cause?: { code?: string; constraint_name?: string; constraint?: string };
  };
  const code = e.code ?? e.cause?.code;
  const constraint =
    e.constraint_name ??
    e.constraint ??
    e.cause?.constraint_name ??
    e.cause?.constraint;
  return code === "23505" && constraint === "uq_coupons_org_code";
}

function formatPercentageForDb(value: number): string {
  return value.toFixed(2);
}

export async function createCoupon(actorId: string, orgId: string, input: CouponRawInput) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");

  const parsed = couponInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new CouponServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin mã khuyến mãi không hợp lệ.",
    );
  }
  const data = parsed.data;

  try {
    return await db.transaction(async (tx) => {
      const [org] = await tx
        .select({ id: organizations.id, status: organizations.status })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);

      if (!org || org.status !== "APPROVED") {
        throw new CouponServiceError(
          "FORBIDDEN",
          "Chỉ tổ chức đã được phê duyệt mới có thể tạo mã khuyến mãi.",
        );
      }

      const [created] = await tx
        .insert(coupons)
        .values({
          organizationId: orgId,
          code: data.code,
          discountType: data.discountType,
          percentageValue:
            data.discountType === "PERCENTAGE" && data.percentageValue !== null
              ? formatPercentageForDb(data.percentageValue)
              : null,
          fixedAmount: data.discountType === "FIXED_AMOUNT" ? data.fixedAmount : null,
          maxDiscountAmount: data.maxDiscountAmount,
          maxUses: data.maxUses,
          validFrom: data.validFrom,
          validTo: data.validTo,
          active: data.active,
        })
        .returning();

      if (!created) {
        throw new CouponServiceError("VALIDATION_ERROR", "Không thể tạo mã khuyến mãi.");
      }

      await appendAuditLog(tx, {
        actorId,
        action: "COUPON_CREATED",
        entityType: "COUPON",
        entityId: created.id,
        metadata: {
          organizationId: orgId,
          code: created.code,
          discountType: created.discountType,
          maxUses: created.maxUses,
          active: created.active,
        },
      });

      return created;
    });
  } catch (err) {
    if (err instanceof CouponServiceError) {
      throw err;
    }
    if (isDuplicateCouponCodeError(err)) {
      throw new CouponServiceError(
        "DUPLICATE_CODE",
        `Mã khuyến mãi "${data.code}" đã tồn tại trong tổ chức này.`,
      );
    }
    throw err;
  }
}

export async function updateCoupon(
  actorId: string,
  orgId: string,
  couponId: string,
  input: CouponRawInput,
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(couponId, "Mã định danh khuyến mãi");

  const parsed = couponInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new CouponServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin mã khuyến mãi không hợp lệ.",
    );
  }
  const data = parsed.data;

  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(coupons)
        .where(eq(coupons.id, couponId))
        .for("update");

      if (!existing) {
        throw new CouponServiceError("COUPON_NOT_FOUND", "Không tìm thấy mã khuyến mãi.");
      }

      if (existing.organizationId !== orgId) {
        throw new CouponServiceError(
          "FORBIDDEN",
          "Bạn không có quyền chỉnh sửa mã khuyến mãi của tổ chức khác.",
        );
      }

      const [usageRow] = await tx
        .select({
          liveUsedCount: sql<number>`count(*) filter (where ${couponRedemptions.status} = 'CONSUMED' or (${couponRedemptions.status} = 'RESERVED' and ${couponRedemptions.expiresAt} > now()))::int`,
        })
        .from(couponRedemptions)
        .where(eq(couponRedemptions.couponId, existing.id));

      const liveUsedCount = usageRow?.liveUsedCount ?? 0;
      if (data.maxUses < liveUsedCount) {
        throw new CouponServiceError(
          "MAX_USES_BELOW_USED",
          `Số lượt tối đa (${data.maxUses}) không thể nhỏ hơn số lượt đang giữ/đã sử dụng (${liveUsedCount}).`,
        );
      }

      const [updated] = await tx
        .update(coupons)
        .set({
          code: data.code,
          discountType: data.discountType,
          percentageValue:
            data.discountType === "PERCENTAGE" && data.percentageValue !== null
              ? formatPercentageForDb(data.percentageValue)
              : null,
          fixedAmount: data.discountType === "FIXED_AMOUNT" ? data.fixedAmount : null,
          maxDiscountAmount: data.maxDiscountAmount,
          maxUses: data.maxUses,
          validFrom: data.validFrom,
          validTo: data.validTo,
          active: data.active,
          updatedAt: new Date(),
        })
        .where(eq(coupons.id, existing.id))
        .returning();

      if (!updated) {
        throw new CouponServiceError("COUPON_NOT_FOUND", "Không tìm thấy mã khuyến mãi.");
      }

      await appendAuditLog(tx, {
        actorId,
        action: "COUPON_UPDATED",
        entityType: "COUPON",
        entityId: updated.id,
        metadata: {
          organizationId: orgId,
          previousCode: existing.code,
          code: updated.code,
          discountType: updated.discountType,
          previousMaxUses: existing.maxUses,
          maxUses: updated.maxUses,
          active: updated.active,
        },
      });

      return updated;
    });
  } catch (err) {
    if (err instanceof CouponServiceError) {
      throw err;
    }
    if (isDuplicateCouponCodeError(err)) {
      throw new CouponServiceError(
        "DUPLICATE_CODE",
        `Mã khuyến mãi "${data.code}" đã tồn tại trong tổ chức này.`,
      );
    }
    throw err;
  }
}

export async function toggleCouponActive(
  actorId: string,
  orgId: string,
  couponId: string,
  active: boolean,
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(couponId, "Mã định danh khuyến mãi");

  const parsed = toggleCouponActiveSchema.safeParse({ active });
  if (!parsed.success) {
    throw new CouponServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Trạng thái kích hoạt không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(coupons)
      .where(eq(coupons.id, couponId))
      .for("update");

    if (!existing) {
      throw new CouponServiceError("COUPON_NOT_FOUND", "Không tìm thấy mã khuyến mãi.");
    }

    if (existing.organizationId !== orgId) {
      throw new CouponServiceError(
        "FORBIDDEN",
        "Bạn không có quyền thay đổi trạng thái mã khuyến mãi của tổ chức khác.",
      );
    }

    const [updated] = await tx
      .update(coupons)
      .set({
        active: parsed.data.active,
        updatedAt: new Date(),
      })
      .where(eq(coupons.id, existing.id))
      .returning();

    if (!updated) {
      throw new CouponServiceError("COUPON_NOT_FOUND", "Không tìm thấy mã khuyến mãi.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "COUPON_TOGGLED",
      entityType: "COUPON",
      entityId: updated.id,
      metadata: {
        organizationId: orgId,
        code: updated.code,
        previousActive: existing.active,
        active: updated.active,
      },
    });

    return updated;
  });
}

export async function deleteCoupon(actorId: string, orgId: string, couponId: string) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(couponId, "Mã định danh khuyến mãi");

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(coupons)
      .where(eq(coupons.id, couponId))
      .for("update");

    if (!existing) {
      throw new CouponServiceError("COUPON_NOT_FOUND", "Không tìm thấy mã khuyến mãi.");
    }

    if (existing.organizationId !== orgId) {
      throw new CouponServiceError(
        "FORBIDDEN",
        "Bạn không có quyền xóa mã khuyến mãi của tổ chức khác.",
      );
    }

    const [[redemptionRow], [orderRow]] = await Promise.all([
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(couponRedemptions)
        .where(eq(couponRedemptions.couponId, existing.id)),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(eq(orders.couponId, existing.id)),
    ]);

    if ((redemptionRow?.count ?? 0) > 0 || (orderRow?.count ?? 0) > 0) {
      throw new CouponServiceError(
        "COUPON_IN_USE",
        "Không thể xóa mã khuyến mãi đã phát sinh lượt áp dụng hoặc được gắn với đơn hàng. Bạn có thể tắt mã thay thế.",
      );
    }

    await tx.delete(coupons).where(eq(coupons.id, existing.id));

    await appendAuditLog(tx, {
      actorId,
      action: "COUPON_DELETED",
      entityType: "COUPON",
      entityId: existing.id,
      metadata: {
        organizationId: orgId,
        code: existing.code,
      },
    });

    return { id: existing.id };
  });
}
