import { z } from "zod";
import { COUPON_MAX_PERCENT } from "@/lib/money";

export const DISCOUNT_TYPES = ["PERCENTAGE", "FIXED_AMOUNT"] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export const MAX_COUPON_USES = 1_000_000;

export const uuidSchema = z.string().uuid("Định dạng mã định danh (UUID) không hợp lệ.");

/**
 * Strictly parses a base-10 integer string without silently coercing "" to 0.
 */
export function parseStrictIntegerInput(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed === "" || !/^-?\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Strictly parses a base-10 decimal string without silently coercing "" to 0.
 */
export function parseStrictNumberInput(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed === "" || !/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

const MAX_TWO_DECIMALS_REGEX = /^\d+(\.\d{1,2})?$/;

export const couponCodeSchema = z
  .string({ message: "Vui lòng nhập mã khuyến mãi." })
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(
    z
      .string()
      .min(3, "Mã khuyến mãi phải từ 3 đến 50 ký tự.")
      .max(50, "Mã khuyến mãi phải từ 3 đến 50 ký tự.")
      .regex(
        /^[A-Z0-9_-]+$/,
        "Mã khuyến mãi chỉ được chứa chữ cái không dấu (A-Z), số (0-9), dấu gạch ngang (-) và gạch dưới (_).",
      ),
  );

export const couponInputSchema = z
  .object({
    code: couponCodeSchema,
    discountType: z.enum(DISCOUNT_TYPES, {
      message: "Loại giảm giá phải là PERCENTAGE hoặc FIXED_AMOUNT.",
    }),
    percentageValue: z
      .number({ message: "Phần trăm giảm giá phải là số." })
      .finite("Phần trăm giảm giá không hợp lệ.")
      .nullable()
      .optional(),
    fixedAmount: z
      .number({ message: "Số tiền giảm cố định phải là số nguyên (VNĐ)." })
      .finite("Số tiền giảm cố định không hợp lệ.")
      .nullable()
      .optional(),
    maxDiscountAmount: z
      .number({ message: "Mức giảm tối đa phải là số nguyên không âm." })
      .int("Mức giảm tối đa phải là số nguyên (VNĐ).")
      .min(0, "Mức giảm tối đa không được âm.")
      .nullable()
      .optional(),
    maxUses: z
      .number({ message: "Số lượt tối đa phải là số nguyên." })
      .int("Số lượt tối đa phải là số nguyên.")
      .min(1, "Số lượt tối đa phải từ 1 đến 1.000.000.")
      .max(MAX_COUPON_USES, "Số lượt tối đa phải từ 1 đến 1.000.000."),
    validFrom: z
      .date({ message: "Thời gian bắt đầu hiệu lực không hợp lệ." })
      .refine((d) => !Number.isNaN(d.getTime()), "Thời gian bắt đầu hiệu lực không hợp lệ."),
    validTo: z
      .date({ message: "Thời gian kết thúc hiệu lực không hợp lệ." })
      .refine((d) => !Number.isNaN(d.getTime()), "Thời gian kết thúc hiệu lực không hợp lệ."),
    active: z.boolean({ message: "Trạng thái kích hoạt không hợp lệ." }).default(true),
  })
  .superRefine((data, ctx) => {
    if (data.validFrom.getTime() >= data.validTo.getTime()) {
      ctx.addIssue({
        code: "custom",
        path: ["validTo"],
        message: "Thời gian kết thúc hiệu lực phải sau thời gian bắt đầu hiệu lực.",
      });
    }

    if (data.discountType === "PERCENTAGE") {
      if (data.percentageValue == null) {
        ctx.addIssue({
          code: "custom",
          path: ["percentageValue"],
          message: `Vui lòng nhập phần trăm giảm giá (lớn hơn 0% và tối đa ${COUPON_MAX_PERCENT}%).`,
        });
      } else if (data.percentageValue <= 0 || data.percentageValue > COUPON_MAX_PERCENT) {
        ctx.addIssue({
          code: "custom",
          path: ["percentageValue"],
          message: `Phần trăm giảm giá phải lớn hơn 0% và tối đa ${COUPON_MAX_PERCENT}%.`,
        });
      } else if (!MAX_TWO_DECIMALS_REGEX.test(String(data.percentageValue))) {
        ctx.addIssue({
          code: "custom",
          path: ["percentageValue"],
          message: "Phần trăm giảm giá chỉ hỗ trợ tối đa 2 chữ số thập phân.",
        });
      }

      if (data.fixedAmount != null) {
        ctx.addIssue({
          code: "custom",
          path: ["fixedAmount"],
          message: "Mã giảm theo phần trăm không được kèm số tiền giảm cố định.",
        });
      }
    } else {
      if (data.fixedAmount == null) {
        ctx.addIssue({
          code: "custom",
          path: ["fixedAmount"],
          message: "Vui lòng nhập số tiền giảm cố định (VNĐ).",
        });
      } else if (!Number.isInteger(data.fixedAmount) || data.fixedAmount <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["fixedAmount"],
          message: "Số tiền giảm cố định phải là số nguyên lớn hơn 0 (VNĐ).",
        });
      }

      if (data.percentageValue != null) {
        ctx.addIssue({
          code: "custom",
          path: ["percentageValue"],
          message: "Mã giảm theo số tiền cố định không được kèm phần trăm giảm.",
        });
      }
    }
  })
  .transform((data) => ({
    code: data.code,
    discountType: data.discountType,
    percentageValue: data.discountType === "PERCENTAGE" ? data.percentageValue! : null,
    fixedAmount: data.discountType === "FIXED_AMOUNT" ? data.fixedAmount! : null,
    maxDiscountAmount: data.maxDiscountAmount ?? null,
    maxUses: data.maxUses,
    validFrom: data.validFrom,
    validTo: data.validTo,
    active: data.active,
  }));

export type CouponRawInput = z.input<typeof couponInputSchema>;
export type CouponParsedInput = z.output<typeof couponInputSchema>;

export const toggleCouponActiveSchema = z.object({
  active: z.boolean({ message: "Trạng thái kích hoạt không hợp lệ." }),
});
