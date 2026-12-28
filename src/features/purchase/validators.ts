import { z } from "zod";
import { MAX_HOLD_TICKETS } from "@/lib/money";

export const uuidSchema = z.string().uuid("Mã định danh không hợp lệ.");

export const standingHoldItemSchema = z.object({
  zoneId: z.string().uuid("Mã khu vực không hợp lệ."),
  quantity: z
    .number({ message: "Số lượng vé phải là số nguyên dương." })
    .int("Số lượng vé phải là số nguyên dương.")
    .min(1, "Số lượng vé tối thiểu là 1.")
    .max(MAX_HOLD_TICKETS, `Tối đa ${MAX_HOLD_TICKETS} vé mỗi lượt giữ chỗ.`),
});

export type StandingHoldItemInput = z.infer<typeof standingHoldItemSchema>;

export const createHoldSchema = z
  .object({
    eventId: z.string().uuid("Mã sự kiện không hợp lệ."),
    seatIds: z.array(z.string().uuid("Mã ghế không hợp lệ.")).default([]),
    standingItems: z.array(standingHoldItemSchema).default([]),
  })
  .superRefine((data, ctx) => {
    const seenSeats = new Set<string>();
    for (let i = 0; i < data.seatIds.length; i += 1) {
      const seatId = data.seatIds[i]!;
      if (seenSeats.has(seatId)) {
        ctx.addIssue({
          code: "custom",
          path: ["seatIds", i],
          message: "Danh sách ghế chọn không được trùng lặp.",
        });
      }
      seenSeats.add(seatId);
    }

    const seenZones = new Set<string>();
    for (let i = 0; i < data.standingItems.length; i += 1) {
      const item = data.standingItems[i]!;
      if (seenZones.has(item.zoneId)) {
        ctx.addIssue({
          code: "custom",
          path: ["standingItems", i, "zoneId"],
          message: "Mỗi khu vé đứng chỉ xuất hiện một lần trong lượt giữ chỗ.",
        });
      }
      seenZones.add(item.zoneId);
    }

    const standingTotal = data.standingItems.reduce((sum, item) => sum + item.quantity, 0);
    const totalTickets = data.seatIds.length + standingTotal;

    if (totalTickets < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["seatIds"],
        message: "Vui lòng chọn ít nhất 1 vé để giữ chỗ.",
      });
    } else if (totalTickets > MAX_HOLD_TICKETS) {
      ctx.addIssue({
        code: "custom",
        path: ["seatIds"],
        message: `Bạn chỉ có thể giữ tối đa ${MAX_HOLD_TICKETS} vé trong một lượt.`,
      });
    }
  });

export type CreateHoldInput = z.input<typeof createHoldSchema>;
export type ParsedCreateHoldInput = z.output<typeof createHoldSchema>;

export const cancelHoldSchema = z.object({
  holdId: z.string().uuid("Mã lượt giữ chỗ không hợp lệ."),
});

export type CancelHoldInput = z.infer<typeof cancelHoldSchema>;
