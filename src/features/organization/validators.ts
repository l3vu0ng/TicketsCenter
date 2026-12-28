import { z } from "zod";

const PHONE_REGEX = /^0\d{9}$/;

export const plannedEventSummarySchema = z
  .object({
    title: z.string().trim().max(300, "Tên sự kiện dự kiến tối đa 300 ký tự.").optional(),
    date: z.string().trim().max(30).optional(),
    startTime: z.string().trim().max(20).optional(),
    endTime: z.string().trim().max(20).optional(),
    venue: z.string().trim().max(300, "Địa điểm dự kiến tối đa 300 ký tự.").optional(),
  })
  .optional()
  .nullable();

export const orgRequestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Tên tổ chức phải có ít nhất 3 ký tự.")
    .max(150, "Tên tổ chức tối đa 150 ký tự."),
  contactEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Địa chỉ email liên hệ không hợp lệ.")
    .max(320, "Email liên hệ tối đa 320 ký tự."),
  contactPhone: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || PHONE_REGEX.test(val),
      "Số điện thoại phải gồm 10 chữ số và bắt đầu bằng số 0.",
    )
    .transform((val) => (val === "" ? null : val))
    .optional()
    .nullable(),
  description: z
    .string()
    .trim()
    .max(2000, "Mô tả giới thiệu tối đa 2000 ký tự.")
    .transform((val) => (val === "" ? null : val))
    .optional()
    .nullable(),
  plannedEventSummary: plannedEventSummarySchema,
});

export type OrgRequestInput = z.input<typeof orgRequestSchema>;
export type ParsedOrgRequestInput = z.output<typeof orgRequestSchema>;

export const commissionOverrideSchema = z.object({
  ratePercent: z
    .number({ invalid_type_error: "Tỷ lệ hoa hồng phải là số hợp lệ." })
    .min(0, "Tỷ lệ hoa hồng phải từ 0% đến 100%.")
    .max(100, "Tỷ lệ hoa hồng phải từ 0% đến 100%.")
    .default(5),
  fixedFee: z
    .number({ invalid_type_error: "Phí cố định phải là số nguyên không âm." })
    .int("Phí cố định phải là số nguyên.")
    .min(0, "Phí cố định phải lớn hơn hoặc bằng 0.")
    .default(10000),
});

export type CommissionOverrideInput = z.input<typeof commissionOverrideSchema>;

export const approveOrgSchema = z.object({
  orgId: z.string().uuid("Mã tổ chức không hợp lệ."),
  ratePercent: commissionOverrideSchema.shape.ratePercent.optional(),
  fixedFee: commissionOverrideSchema.shape.fixedFee.optional(),
});

export type ApproveOrgInput = z.input<typeof approveOrgSchema>;

export const rejectOrgSchema = z.object({
  orgId: z.string().uuid("Mã tổ chức không hợp lệ."),
  rejectionReason: z
    .string()
    .trim()
    .min(10, "Lý do từ chối phải có ít nhất 10 ký tự.")
    .max(500, "Lý do từ chối tối đa 500 ký tự."),
});

export type RejectOrgInput = z.input<typeof rejectOrgSchema>;

export const orgMemberRoleSchema = z.enum(["MANAGER", "CHECK_IN_STAFF"], {
  errorMap: () => ({ message: "Vai trò thành viên không hợp lệ." }),
});

export type OrgMemberRoleInput = z.infer<typeof orgMemberRoleSchema>;

export const addOrgMemberSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập email hoặc tên đăng nhập.")
    .max(320, "Email hoặc tên đăng nhập quá dài.")
    .transform((val) => val.toLowerCase()),
  role: orgMemberRoleSchema,
});

export type AddOrgMemberInput = z.input<typeof addOrgMemberSchema>;

export const updateOrgMemberInputSchema = z.object({
  role: orgMemberRoleSchema,
  active: z.boolean(),
});

export type UpdateOrgMemberInput = z.infer<typeof updateOrgMemberInputSchema>;

export const switchActiveOrgSchema = z.object({
  orgId: z.string().uuid("Mã tổ chức không hợp lệ."),
});
