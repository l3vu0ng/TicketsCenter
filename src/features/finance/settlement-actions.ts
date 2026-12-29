"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { AuthGuardError, requireAdmin } from "@/lib/session";
import {
  type ConfirmSettlementResult,
  type ExecutePayoutResult,
  type RecalculateSettlementResult,
  confirmSettlement,
  executeSettlementPayout,
  recalculateSettlementForEvent,
} from "./settlement-service";
import {
  FinanceServiceError,
  confirmSettlementSchema,
  executePayoutSchema,
  recalculateSettlementSchema,
} from "./validators";

function mapError(err: unknown): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(err.message, err.code);
  }
  if (err instanceof FinanceServiceError) {
    return fail(err.message, err.code);
  }
  console.error("[finance/settlement-actions]", err);
  return fail("Đã xảy ra lỗi hệ thống. Vui lòng thử lại.");
}

function revalidateSettlementPaths(): void {
  revalidatePath("/admin/settlements");
  revalidatePath("/admin");
  revalidatePath("/admin/reports");
  revalidatePath("/organizer/reports");
}

export async function recalculateSettlementAction(
  raw: unknown,
): Promise<ActionResult<RecalculateSettlementResult>> {
  try {
    const admin = await requireAdmin();
    const parsed = recalculateSettlementSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION_ERROR");
    }

    const result = await recalculateSettlementForEvent(admin.id, parsed.data.eventId);
    revalidateSettlementPaths();
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}

export async function confirmSettlementAction(
  raw: unknown,
): Promise<ActionResult<ConfirmSettlementResult>> {
  try {
    const admin = await requireAdmin();
    const parsed = confirmSettlementSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION_ERROR");
    }

    const result = await confirmSettlement(admin.id, parsed.data.settlementId);
    revalidateSettlementPaths();
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}

export async function executeSettlementPayoutAction(
  raw: unknown,
): Promise<ActionResult<ExecutePayoutResult>> {
  try {
    const admin = await requireAdmin();
    const parsed = executePayoutSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION_ERROR");
    }

    const result = await executeSettlementPayout(admin.id, parsed.data);
    revalidateSettlementPaths();
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}
