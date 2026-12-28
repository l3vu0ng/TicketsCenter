"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { AuthGuardError, requireUser, requireVerifiedUser } from "@/lib/session";
import { cancelActiveHold, createTicketHold, HoldServiceError } from "./hold-service";
import { type CreateHoldInput, cancelHoldSchema, createHoldSchema } from "./validators";

function mapError(err: unknown): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(
      err.message,
      err.code === "EMAIL_UNVERIFIED" ? "EMAIL_NOT_VERIFIED" : err.code,
    );
  }
  if (err instanceof HoldServiceError) {
    return fail(err.message, err.code);
  }
  console.error("[purchase/actions]", err);
  return fail("Đã xảy ra lỗi hệ thống. Vui lòng thử lại.");
}

export interface CreateHoldActionData {
  holdId: string;
  eventId: string;
  expiresAt: string;
  totalQuantity: number;
  subtotalAmount: number;
}

export async function createHoldAction(
  input: CreateHoldInput,
): Promise<ActionResult<CreateHoldActionData>> {
  try {
    const user = await requireVerifiedUser();
    const parsed = createHoldSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu chọn vé không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await createTicketHold(user.id, parsed.data);
    revalidatePath(`/events/${result.eventId}`);
    revalidatePath("/checkout");

    return ok({
      holdId: result.holdId,
      eventId: result.eventId,
      expiresAt: result.expiresAt.toISOString(),
      totalQuantity: result.totalQuantity,
      subtotalAmount: result.subtotalAmount,
    });
  } catch (err) {
    return mapError(err);
  }
}

export async function cancelHoldAction(input: {
  holdId: string;
}): Promise<ActionResult<{ holdId: string; eventId: string; released: boolean }>> {
  try {
    const user = await requireUser();
    const parsed = cancelHoldSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Mã lượt giữ chỗ không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await cancelActiveHold(user.id, parsed.data.holdId);
    revalidatePath(`/events/${result.eventId}`);
    revalidatePath("/checkout");

    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}
