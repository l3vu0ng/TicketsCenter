"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { AuthGuardError, requireAdmin, requireUser } from "@/lib/session";
import {
  approveRefund,
  createCustomerRefundRequest,
  type ExecuteRefundTransferResult,
  RefundServiceError,
  rejectRefund,
  retryRefundTransfer,
} from "./service";
import {
  approveRefundSchema,
  createRefundRequestSchema,
  rejectRefundSchema,
  retryRefundTransferSchema,
} from "./validators";

function mapError(err: unknown): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(err.message, err.code);
  }
  if (err instanceof RefundServiceError) {
    return fail(err.message, err.code);
  }
  console.error("[refund/actions]", err);
  return fail("Đã xảy ra lỗi hệ thống. Vui lòng thử lại.");
}

function revalidateRefundPaths(refundId?: string, orderId?: string): void {
  revalidatePath("/me/refunds");
  revalidatePath("/me/orders");
  revalidatePath("/me/tickets");
  revalidatePath("/admin/refunds");
  revalidatePath("/admin");
  if (refundId) {
    revalidatePath(`/admin/refunds/${refundId}`);
  }
  if (orderId) {
    revalidatePath(`/me/orders/${orderId}`);
  }
}

export async function requestRefundAction(input: {
  orderId: string;
  ticketIds: string[];
  reason: string;
}): Promise<ActionResult<{ id: string; status: "REQUESTED"; amount: number }>> {
  try {
    const user = await requireUser();
    const parsed = createRefundRequestSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Thông tin yêu cầu hoàn vé không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await createCustomerRefundRequest(user.id, parsed.data);
    revalidateRefundPaths(result.id, parsed.data.orderId);
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}

export async function approveRefundAction(input: {
  refundId: string;
  adminNote?: string;
  simulateFailure?: boolean;
}): Promise<ActionResult<ExecuteRefundTransferResult>> {
  try {
    const admin = await requireAdmin();
    const parsed = approveRefundSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu phê duyệt không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await approveRefund(admin.id, parsed.data.refundId, {
      adminNote: parsed.data.adminNote,
      simulateFailure: parsed.data.simulateFailure,
    });
    revalidateRefundPaths(parsed.data.refundId);
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}

export async function retryRefundTransferAction(input: {
  refundId: string;
  adminNote?: string;
  simulateFailure?: boolean;
}): Promise<ActionResult<ExecuteRefundTransferResult>> {
  try {
    const admin = await requireAdmin();
    const parsed = retryRefundTransferSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu thử lại không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await retryRefundTransfer(admin.id, parsed.data.refundId, {
      adminNote: parsed.data.adminNote,
      simulateFailure: parsed.data.simulateFailure,
    });
    revalidateRefundPaths(parsed.data.refundId);
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}

export async function rejectRefundAction(input: {
  refundId: string;
  rejectionReason: string;
  adminNote?: string;
}): Promise<
  ActionResult<{ id: string; status: "REJECTED"; restoredTicketStatus: "ACTIVE" | "INVALIDATED" }>
> {
  try {
    const admin = await requireAdmin();
    const parsed = rejectRefundSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Thông tin từ chối không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await rejectRefund(admin.id, parsed.data.refundId, {
      rejectionReason: parsed.data.rejectionReason,
      adminNote: parsed.data.adminNote,
    });
    revalidateRefundPaths(parsed.data.refundId);
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}
