"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  applyOrRemoveCoupon,
  OrderServiceError,
} from "@/features/purchase/order-service";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { getEnv } from "@/lib/env";
import { AuthGuardError, requireUser, requireVerifiedUser } from "@/lib/session";
import {
  completeMockPaymentForUser,
  initiatePayment,
  type InitiatePaymentResult,
  PaymentServiceError,
} from "./service";

const applyCouponSchema = z.object({
  orderId: z.string().uuid("Mã đơn hàng không hợp lệ."),
  couponCode: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập mã giảm giá.")
    .max(64, "Mã giảm giá quá dài."),
});

const orderIdOnlySchema = z.object({
  orderId: z.string().uuid("Mã đơn hàng không hợp lệ."),
});

const completeMockPaymentSchema = z.object({
  txnRef: z.string().trim().min(1, "Mã giao dịch không hợp lệ.").max(100),
  outcome: z.enum(["SUCCESS", "FAIL"]),
});

export interface CouponActionResultData {
  orderId: string;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  appliedCouponCode: string | null;
}

function mapActionError(err: unknown): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(err.message, err.code);
  }
  if (err instanceof OrderServiceError) {
    return fail(err.message, err.code);
  }
  if (err instanceof PaymentServiceError) {
    return fail(err.message, err.code);
  }
  console.error("[payment/actions]", err);
  return fail("Đã xảy ra lỗi hệ thống. Vui lòng thử lại.");
}

export async function applyCouponAction(input: {
  orderId: string;
  couponCode: string;
}): Promise<ActionResult<CouponActionResultData>> {
  try {
    const user = await requireVerifiedUser();
    const parsed = applyCouponSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu mã giảm giá không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const updated = await applyOrRemoveCoupon(
      user.id,
      parsed.data.orderId,
      parsed.data.couponCode,
    );
    revalidatePath("/checkout");

    return ok({
      orderId: updated.orderId,
      subtotalAmount: updated.subtotalAmount,
      discountAmount: updated.discountAmount,
      totalAmount: updated.totalAmount,
      appliedCouponCode: updated.appliedCoupon?.code ?? null,
    });
  } catch (err) {
    return mapActionError(err);
  }
}

export async function removeCouponAction(input: {
  orderId: string;
}): Promise<ActionResult<CouponActionResultData>> {
  try {
    const user = await requireVerifiedUser();
    const parsed = orderIdOnlySchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Mã đơn hàng không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const updated = await applyOrRemoveCoupon(user.id, parsed.data.orderId, null);
    revalidatePath("/checkout");

    return ok({
      orderId: updated.orderId,
      subtotalAmount: updated.subtotalAmount,
      discountAmount: updated.discountAmount,
      totalAmount: updated.totalAmount,
      appliedCouponCode: updated.appliedCoupon?.code ?? null,
    });
  } catch (err) {
    return mapActionError(err);
  }
}

export async function initiatePaymentAction(input: {
  orderId: string;
}): Promise<ActionResult<InitiatePaymentResult>> {
  try {
    const user = await requireVerifiedUser();
    const parsed = orderIdOnlySchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Mã đơn hàng không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await initiatePayment(user.id, parsed.data.orderId);
    revalidatePath("/checkout");
    revalidatePath("/payments/result");
    if (result.mode === "FREE_COMPLETED") {
      revalidatePath("/me/tickets");
      revalidatePath("/me/orders");
    }

    return ok(result);
  } catch (err) {
    return mapActionError(err);
  }
}

export async function completeMockPaymentAction(input: {
  txnRef: string;
  outcome: "SUCCESS" | "FAIL";
}): Promise<
  ActionResult<{
    orderId: string;
    result: "PAID" | "ALREADY_PAID" | "COMPENSATION_CREATED" | "FAILED";
  }>
> {
  try {
    if (getEnv().PAYMENT_PROVIDER !== "mock") {
      return fail(
        "Chế độ thanh toán giả lập không khả dụng trong môi trường hiện tại.",
        "MOCK_DISABLED",
      );
    }

    const user = await requireUser();
    const parsed = completeMockPaymentSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu xác nhận thanh toán không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const completed = await completeMockPaymentForUser(
      user.id,
      parsed.data.txnRef,
      parsed.data.outcome,
    );

    revalidatePath("/checkout");
    revalidatePath("/payments/result");
    revalidatePath("/me/tickets");
    revalidatePath("/me/orders");

    return ok(completed);
  } catch (err) {
    return mapActionError(err);
  }
}
