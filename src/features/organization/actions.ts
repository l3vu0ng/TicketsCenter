"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import {
  ACTIVE_ORG_COOKIE,
  AuthGuardError,
  requireAdmin,
  requireOrgMember,
  requireUser,
} from "@/lib/session";
import {
  approveOrganization,
  OrganizationServiceError,
  rejectOrganization,
  submitOrganizationRequest,
  updateOrganizationMember,
  upsertOrganizationMember,
} from "./service";
import {
  type AddOrgMemberInput,
  type ApproveOrgInput,
  approveOrgSchema,
  type OrgRequestInput,
  type RejectOrgInput,
  rejectOrgSchema,
  switchActiveOrgSchema,
  type UpdateOrgMemberInput,
} from "./validators";

function mapActionError(err: unknown, fallbackMessage: string): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(err.message, err.code);
  }
  if (err instanceof OrganizationServiceError) {
    return fail(err.message, err.code);
  }
  return fail(fallbackMessage, "INTERNAL_ERROR");
}

export async function submitOrgRequestAction(
  input: OrgRequestInput,
): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const created = await submitOrganizationRequest(user.id, input);
    revalidatePath("/organizer-request");
    revalidatePath("/admin/organizations");
    return ok({ id: created.id });
  } catch (err) {
    return mapActionError(err, "Không thể gửi hồ sơ đăng ký tổ chức lúc này.");
  }
}

export async function approveOrgAction(
  input: ApproveOrgInput,
): Promise<ActionResult<{ organizationId: string }>> {
  try {
    const admin = await requireAdmin();
    const parsed = approveOrgSchema.safeParse(input);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu phê duyệt không hợp lệ.", "VALIDATION_ERROR");
    }

    const result = await approveOrganization(admin.id, parsed.data.orgId, {
      ratePercent: parsed.data.ratePercent,
      fixedFee: parsed.data.fixedFee,
    });

    revalidatePath("/admin/organizations");
    revalidatePath("/organizer-request");
    revalidatePath("/", "layout");
    return ok({ organizationId: result.organization.id });
  } catch (err) {
    return mapActionError(err, "Không thể phê duyệt hồ sơ tổ chức lúc này.");
  }
}

export async function rejectOrgAction(
  input: RejectOrgInput,
): Promise<ActionResult<{ organizationId: string }>> {
  try {
    const admin = await requireAdmin();
    const parsed = rejectOrgSchema.safeParse(input);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu từ chối không hợp lệ.", "VALIDATION_ERROR");
    }

    const updated = await rejectOrganization(admin.id, parsed.data.orgId, parsed.data.rejectionReason);

    revalidatePath("/admin/organizations");
    revalidatePath("/organizer-request");
    return ok({ organizationId: updated.id });
  } catch (err) {
    return mapActionError(err, "Không thể từ chối hồ sơ tổ chức lúc này.");
  }
}

export async function addOrgMemberAction(
  orgId: string,
  input: AddOrgMemberInput,
): Promise<ActionResult<{ memberId: string }>> {
  try {
    const parsedOrg = switchActiveOrgSchema.safeParse({ orgId });
    if (!parsedOrg.success) {
      return fail("Mã tổ chức không hợp lệ.", "VALIDATION_ERROR");
    }

    const { user } = await requireOrgMember(parsedOrg.data.orgId, ["MANAGER"]);
    const member = await upsertOrganizationMember(user.id, parsedOrg.data.orgId, input);

    revalidatePath("/organizer/members");
    return ok({ memberId: member.id });
  } catch (err) {
    return mapActionError(err, "Không thể thêm thành viên vào tổ chức lúc này.");
  }
}

export async function updateOrgMemberAction(
  orgId: string,
  memberId: string,
  input: UpdateOrgMemberInput,
): Promise<ActionResult<{ memberId: string }>> {
  try {
    const parsedOrg = switchActiveOrgSchema.safeParse({ orgId });
    if (!parsedOrg.success) {
      return fail("Mã tổ chức không hợp lệ.", "VALIDATION_ERROR");
    }

    const { user } = await requireOrgMember(parsedOrg.data.orgId, ["MANAGER"]);
    const updated = await updateOrganizationMember(user.id, parsedOrg.data.orgId, memberId, input);

    revalidatePath("/organizer/members");
    revalidatePath("/organizer", "layout");
    return ok({ memberId: updated.id });
  } catch (err) {
    return mapActionError(err, "Không thể cập nhật thông tin thành viên lúc này.");
  }
}

export async function switchActiveOrgAction(
  orgId: string,
): Promise<ActionResult<{ organizationId: string }>> {
  try {
    const parsed = switchActiveOrgSchema.safeParse({ orgId });
    if (!parsed.success) {
      return fail("Mã tổ chức không hợp lệ.", "VALIDATION_ERROR");
    }

    await requireOrgMember(parsed.data.orgId, ["MANAGER"]);

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_ORG_COOKIE, parsed.data.orgId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 30,
    });

    revalidatePath("/organizer", "layout");
    return ok({ organizationId: parsed.data.orgId });
  } catch (err) {
    return mapActionError(err, "Không thể chuyển đổi tổ chức lúc này.");
  }
}
