"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { AuthGuardError, requireAdmin } from "@/lib/session";
import {
  createCommissionRule,
  deleteCommissionRule,
  updateCommissionRule,
} from "./commission-service";
import {
  FinanceServiceError,
  createCommissionRuleSchema,
  deleteCommissionRuleSchema,
  updateCommissionRuleSchema,
} from "./validators";

function mapError(err: unknown): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(err.message, err.code);
  }
  if (err instanceof FinanceServiceError) {
    return fail(err.message, err.code);
  }
  console.error("[finance/commission-actions]", err);
  return fail("Đã xảy ra lỗi hệ thống. Vui lòng thử lại.");
}

function revalidateCommissionPaths(): void {
  revalidatePath("/admin/commission");
  revalidatePath("/admin/events");
  revalidatePath("/admin/organizations");
}

export async function createCommissionRuleAction(
  raw: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const admin = await requireAdmin();
    const parsed = createCommissionRuleSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION_ERROR");
    }

    const created = await createCommissionRule(admin.id, parsed.data);
    revalidateCommissionPaths();
    return ok({ id: created.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function updateCommissionRuleAction(
  raw: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const admin = await requireAdmin();
    const parsed = updateCommissionRuleSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION_ERROR");
    }

    const updated = await updateCommissionRule(admin.id, parsed.data);
    revalidateCommissionPaths();
    return ok({ id: updated.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function deleteCommissionRuleAction(
  raw: unknown,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const admin = await requireAdmin();
    const parsed = deleteCommissionRuleSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION_ERROR");
    }

    const result = await deleteCommissionRule(admin.id, parsed.data.ruleId);
    revalidateCommissionPaths();
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}
