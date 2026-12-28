"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { AuthGuardError, requireOrgMember } from "@/lib/session";
import { parseVnLocalToUtc } from "@/lib/time";
import {
  CouponServiceError,
  createCoupon,
  deleteCoupon,
  toggleCouponActive,
  updateCoupon,
} from "./service";
import {
  type CouponRawInput,
  type DiscountType,
  parseStrictIntegerInput,
  parseStrictNumberInput,
} from "./validators";

function mapError(err: unknown): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(err.message, err.code);
  }
  if (err instanceof CouponServiceError) {
    return fail(err.message, err.code);
  }
  console.error("[coupon/actions]", err);
  return fail("Đã xảy ra lỗi hệ thống. Vui lòng thử lại.");
}

function parseVnDatetimeField(value: string, fieldLabel: string): Date {
  try {
    return parseVnLocalToUtc(value);
  } catch {
    throw new CouponServiceError("VALIDATION_ERROR", `${fieldLabel} không đúng định dạng ngày giờ.`);
  }
}

export interface CouponActionFormPayload {
  code: string;
  discountType: DiscountType;
  percentageInput?: string | null;
  fixedAmountInput?: string | null;
  maxDiscountAmountInput?: string | null;
  maxUsesInput: string;
  validFromLocal: string;
  validToLocal: string;
  active: boolean;
}

function parseCouponFormPayload(payload: CouponActionFormPayload): CouponRawInput {
  const maxUses = parseStrictIntegerInput(payload.maxUsesInput);
  if (maxUses === null) {
    throw new CouponServiceError(
      "VALIDATION_ERROR",
      "Số lượt tối đa phải là số nguyên từ 1 đến 1.000.000.",
    );
  }

  let maxDiscountAmount: number | null = null;
  const rawMaxDiscount = payload.maxDiscountAmountInput?.trim() ?? "";
  if (rawMaxDiscount !== "") {
    const parsedCap = parseStrictIntegerInput(rawMaxDiscount);
    if (parsedCap === null) {
      throw new CouponServiceError(
        "VALIDATION_ERROR",
        "Mức giảm tối đa phải là số nguyên không âm (VNĐ).",
      );
    }
    maxDiscountAmount = parsedCap;
  }

  let percentageValue: number | null = null;
  let fixedAmount: number | null = null;

  if (payload.discountType === "PERCENTAGE") {
    const parsedPct = parseStrictNumberInput(payload.percentageInput);
    if (parsedPct === null) {
      throw new CouponServiceError(
        "VALIDATION_ERROR",
        "Phần trăm giảm giá phải là số hợp lệ (lớn hơn 0 và tối đa 30%).",
      );
    }
    percentageValue = parsedPct;
  } else {
    const parsedFixed = parseStrictIntegerInput(payload.fixedAmountInput);
    if (parsedFixed === null) {
      throw new CouponServiceError(
        "VALIDATION_ERROR",
        "Số tiền giảm cố định phải là số nguyên dương (VNĐ).",
      );
    }
    fixedAmount = parsedFixed;
  }

  return {
    code: payload.code,
    discountType: payload.discountType,
    percentageValue,
    fixedAmount,
    maxDiscountAmount,
    maxUses,
    validFrom: parseVnDatetimeField(payload.validFromLocal, "Thời gian bắt đầu hiệu lực"),
    validTo: parseVnDatetimeField(payload.validToLocal, "Thời gian kết thúc hiệu lực"),
    active: payload.active,
  };
}

export async function createCouponAction(
  input: CouponActionFormPayload & { orgId: string },
): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const parsedInput = parseCouponFormPayload(input);
    const created = await createCoupon(user.id, input.orgId, parsedInput);
    revalidatePath("/organizer/coupons");
    return ok({ id: created.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function updateCouponAction(
  input: CouponActionFormPayload & { orgId: string; couponId: string },
): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const parsedInput = parseCouponFormPayload(input);
    const updated = await updateCoupon(user.id, input.orgId, input.couponId, parsedInput);
    revalidatePath("/organizer/coupons");
    return ok({ id: updated.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function toggleCouponActiveAction(input: {
  orgId: string;
  couponId: string;
  active: boolean;
}): Promise<ActionResult<{ id: string; active: boolean }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const updated = await toggleCouponActive(user.id, input.orgId, input.couponId, input.active);
    revalidatePath("/organizer/coupons");
    return ok({ id: updated.id, active: updated.active });
  } catch (err) {
    return mapError(err);
  }
}

export async function deleteCouponAction(input: {
  orgId: string;
  couponId: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const deleted = await deleteCoupon(user.id, input.orgId, input.couponId);
    revalidatePath("/organizer/coupons");
    return ok(deleted);
  } catch (err) {
    return mapError(err);
  }
}
