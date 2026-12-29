"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { AuthGuardError, requireAdmin, requireOrgMember, requireUser } from "@/lib/session";
import { RefundServiceError } from "@/features/refund/service";
import {
  CancellationServiceError,
  type EventCancellationSummary,
  executeEventCancellation,
  rejectCancellationRequest,
  submitCancellationRequest,
} from "./service";
import {
  adminDirectCancelSchema,
  approveCancellationSchema,
  rejectCancellationSchema,
  submitCancellationRequestSchema,
} from "./validators";

function mapError(err: unknown): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(err.message, err.code);
  }
  if (err instanceof CancellationServiceError) {
    return fail(err.message, err.code);
  }
  if (err instanceof RefundServiceError) {
    return fail(err.message, err.code);
  }
  console.error("[cancellation/actions]", err);
  return fail("Đã xảy ra lỗi hệ thống. Vui lòng thử lại.");
}

function revalidateCancellationPaths(eventId?: string): void {
  revalidatePath("/organizer/cancellations");
  revalidatePath("/organizer/events");
  revalidatePath("/organizer/reports");
  revalidatePath("/organizer");
  revalidatePath("/admin/cancellations");
  revalidatePath("/admin/events");
  revalidatePath("/admin/refunds");
  revalidatePath("/admin/reports");
  revalidatePath("/admin");
  revalidatePath("/check-in");
  revalidatePath("/me/orders");
  revalidatePath("/me/tickets");
  revalidatePath("/me/refunds");
  revalidatePath("/");
  if (eventId) {
    revalidatePath(`/events/${eventId}`);
    revalidatePath(`/check-in/${eventId}`);
  }
}

export async function submitCancellationRequestAction(input: {
  orgId: string;
  eventId: string;
  reason: string;
}): Promise<ActionResult<{ eventId: string; status: "PENDING"; resubmitted: boolean }>> {
  try {
    const user = await requireUser();
    const parsed = submitCancellationRequestSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu yêu cầu hủy sự kiện không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    await requireOrgMember(parsed.data.orgId, ["MANAGER"]);

    const result = await submitCancellationRequest(user.id, parsed.data.orgId, {
      eventId: parsed.data.eventId,
      reason: parsed.data.reason,
    });
    revalidateCancellationPaths(parsed.data.eventId);
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}

export async function approveCancellationRequestAction(input: {
  eventId: string;
  adminNote?: string;
}): Promise<ActionResult<EventCancellationSummary>> {
  try {
    const admin = await requireAdmin();
    const parsed = approveCancellationSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu phê duyệt không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await executeEventCancellation(admin.id, parsed.data.eventId, {
      adminNote: parsed.data.adminNote,
      fromPendingRequest: true,
    });
    revalidateCancellationPaths(parsed.data.eventId);
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}

export async function rejectCancellationRequestAction(input: {
  eventId: string;
  rejectionReason: string;
}): Promise<ActionResult<{ eventId: string; status: "REJECTED" }>> {
  try {
    const admin = await requireAdmin();
    const parsed = rejectCancellationSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Thông tin từ chối không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await rejectCancellationRequest(
      admin.id,
      parsed.data.eventId,
      parsed.data.rejectionReason,
    );
    revalidateCancellationPaths(parsed.data.eventId);
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}

export async function adminCancelEventDirectlyAction(input: {
  eventId: string;
  reason: string;
  adminNote?: string;
}): Promise<ActionResult<EventCancellationSummary>> {
  try {
    const admin = await requireAdmin();
    const parsed = adminDirectCancelSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu hủy sự kiện trực tiếp không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const result = await executeEventCancellation(admin.id, parsed.data.eventId, {
      reason: parsed.data.reason,
      adminNote: parsed.data.adminNote,
      fromPendingRequest: false,
    });
    revalidateCancellationPaths(parsed.data.eventId);
    return ok(result);
  } catch (err) {
    return mapError(err);
  }
}
