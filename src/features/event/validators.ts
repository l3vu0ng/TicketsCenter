import { z } from "zod";
import { MAX_ROW_OR_SEAT_DIM, MAX_SEATS_PER_ZONE } from "./seat-grid";

export const EVENT_STATUSES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "REJECTED",
  "PUBLISHED",
  "CANCELLED",
] as const;

export type EventStatus = (typeof EVENT_STATUSES)[number];

export const ZONE_TYPES = ["SEATED", "STANDING"] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];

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

const eventBaseFieldsSchema = z.object({
  categoryId: z.string().uuid("Danh mục sự kiện không hợp lệ."),
  title: z
    .string()
    .trim()
    .min(5, "Tên sự kiện phải từ 5 đến 200 ký tự.")
    .max(200, "Tên sự kiện phải từ 5 đến 200 ký tự."),
  description: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập mô tả sự kiện.")
    .max(5000, "Mô tả sự kiện tối đa 5.000 ký tự."),
  venueName: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập tên địa điểm.")
    .max(250, "Tên địa điểm tối đa 250 ký tự."),
  venueAddress: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập địa chỉ tổ chức.")
    .max(500, "Địa chỉ tổ chức tối đa 500 ký tự."),
  saleStart: z.date({ message: "Thời gian mở bán không hợp lệ." }),
  saleEnd: z.date({ message: "Thời gian kết thúc bán không hợp lệ." }),
  startTime: z.date({ message: "Thời gian bắt đầu sự kiện không hợp lệ." }),
  endTime: z.date({ message: "Thời gian kết thúc sự kiện không hợp lệ." }),
});

function refineEventTimeRange(
  data: { saleStart: Date; saleEnd: Date; startTime: Date; endTime: Date },
  ctx: z.RefinementCtx,
) {
  if (data.saleStart.getTime() >= data.saleEnd.getTime()) {
    ctx.addIssue({
      code: "custom",
      path: ["saleEnd"],
      message: "Thời gian kết thúc bán phải sau thời gian mở bán.",
    });
  }
  if (data.saleEnd.getTime() > data.startTime.getTime()) {
    ctx.addIssue({
      code: "custom",
      path: ["startTime"],
      message: "Thời gian bắt đầu sự kiện phải từ thời điểm kết thúc bán trở đi.",
    });
  }
  if (data.startTime.getTime() >= data.endTime.getTime()) {
    ctx.addIssue({
      code: "custom",
      path: ["endTime"],
      message: "Thời gian kết thúc sự kiện phải sau thời gian bắt đầu sự kiện.",
    });
  }
}

export const createEventSchema = eventBaseFieldsSchema.superRefine(refineEventTimeRange);
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = eventBaseFieldsSchema.superRefine(refineEventTimeRange);
export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const updatePublishedEventSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập mô tả sự kiện.")
    .max(5000, "Mô tả sự kiện tối đa 5.000 ký tự."),
});
export type UpdatePublishedEventInput = z.infer<typeof updatePublishedEventSchema>;

export const createZoneSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Vui lòng nhập tên khu vực.")
      .max(120, "Tên khu vực tối đa 120 ký tự."),
    type: z.enum(ZONE_TYPES, { message: "Loại khu vực phải là SEATED hoặc STANDING." }),
    price: z
      .number({ message: "Giá vé phải là số nguyên không âm." })
      .int("Giá vé phải là số nguyên (VND).")
      .min(0, "Giá vé không được âm."),
    capacity: z
      .number({ message: "Sức chứa phải là số nguyên." })
      .int("Sức chứa phải là số nguyên.")
      .min(1, "Sức chứa tối thiểu là 1.")
      .max(10_000_000, "Sức chứa tối đa là 10.000.000.")
      .nullable()
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === "STANDING") {
      if (data.capacity == null) {
        ctx.addIssue({
          code: "custom",
          path: ["capacity"],
          message: "Khu đứng tự do bắt buộc phải có sức chứa (1–10.000.000).",
        });
      }
    }
  });
export type CreateZoneInput = z.infer<typeof createZoneSchema>;

export const updateZoneSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập tên khu vực.")
    .max(120, "Tên khu vực tối đa 120 ký tự.")
    .optional(),
  price: z
    .number({ message: "Giá vé phải là số nguyên không âm." })
    .int("Giá vé phải là số nguyên (VND).")
    .min(0, "Giá vé không được âm."),
  capacity: z
    .number({ message: "Sức chứa phải là số nguyên." })
    .int("Sức chứa phải là số nguyên.")
    .min(1, "Sức chứa tối thiểu là 1.")
    .max(10_000_000, "Sức chứa tối đa là 10.000.000.")
    .nullable()
    .optional(),
});
export type UpdateZoneInput = z.infer<typeof updateZoneSchema>;

export const updatePublishedZonePriceSchema = z.object({
  price: z
    .number({ message: "Giá vé phải là số nguyên không âm." })
    .int("Giá vé phải là số nguyên (VND).")
    .min(0, "Giá vé không được âm."),
});

export const generateSeatsSchema = z
  .object({
    rows: z
      .number({ message: "Số hàng phải là số nguyên." })
      .int("Số hàng phải là số nguyên.")
      .min(1, "Số hàng tối thiểu là 1.")
      .max(MAX_ROW_OR_SEAT_DIM, `Số hàng tối đa là ${MAX_ROW_OR_SEAT_DIM}.`),
    seatsPerRow: z
      .number({ message: "Số ghế mỗi hàng phải là số nguyên." })
      .int("Số ghế mỗi hàng phải là số nguyên.")
      .min(1, "Số ghế mỗi hàng tối thiểu là 1.")
      .max(MAX_ROW_OR_SEAT_DIM, `Số ghế mỗi hàng tối đa là ${MAX_ROW_OR_SEAT_DIM}.`),
  })
  .superRefine((data, ctx) => {
    if (data.rows * data.seatsPerRow > MAX_SEATS_PER_ZONE) {
      ctx.addIssue({
        code: "custom",
        path: ["seatsPerRow"],
        message: `Tổng số ghế mỗi khu vực không được vượt quá ${MAX_SEATS_PER_ZONE.toLocaleString("vi-VN")}.`,
      });
    }
  });
export type GenerateSeatsInput = z.infer<typeof generateSeatsSchema>;

export const eventRejectionSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, "Lý do từ chối phải có ít nhất 10 ký tự.")
    .max(500, "Lý do từ chối tối đa 500 ký tự."),
});

export const eventArchiveSchema = z.object({
  archived: z.boolean(),
  reason: z.string().trim().max(500, "Lý do lưu trữ tối đa 500 ký tự.").optional(),
});

export const uuidSchema = z.string().uuid("Định dạng mã định danh (UUID) không hợp lệ.");

export const publishEventSchema = z.object({
  eventId: z.string().uuid("Mã sự kiện không hợp lệ."),
  commissionRuleId: z.string().uuid("Vui lòng chọn chính sách hoa hồng hợp lệ."),
});
