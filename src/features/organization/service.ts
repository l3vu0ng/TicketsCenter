import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import {
  commissionRules,
  organizationMembers,
  organizations,
  type PlannedEventSummary,
  users,
} from "@/db/schema";
import { appendAuditLog } from "@/lib/audit";
import {
  type AddOrgMemberInput,
  addOrgMemberSchema,
  type CommissionOverrideInput,
  commissionOverrideSchema,
  type OrgRequestInput,
  orgRequestSchema,
  rejectOrgSchema,
  type UpdateOrgMemberInput,
  updateOrgMemberInputSchema,
} from "./validators";

export class OrganizationServiceError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "OrganizationServiceError";
    this.code = code;
  }
}

function cleanPlannedEventSummary(
  summary?: PlannedEventSummary | null,
): PlannedEventSummary | null {
  if (!summary) return null;
  const cleaned: PlannedEventSummary = {};
  if (summary.title) cleaned.title = summary.title;
  if (summary.date) cleaned.date = summary.date;
  if (summary.startTime) cleaned.startTime = summary.startTime;
  if (summary.endTime) cleaned.endTime = summary.endTime;
  if (summary.venue) cleaned.venue = summary.venue;
  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}

export async function submitOrganizationRequest(userId: string, input: OrgRequestInput) {
  const parsed = orgRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new OrganizationServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin hồ sơ tổ chức không hợp lệ.",
    );
  }

  const data = parsed.data;
  const plannedSummary = cleanPlannedEventSummary(data.plannedEventSummary);

  try {
    return await db.transaction(async (tx) => {
      const [existingPending] = await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(
          and(eq(organizations.requesterId, userId), eq(organizations.status, "PENDING_APPROVAL")),
        )
        .limit(1);

      if (existingPending) {
        throw new OrganizationServiceError(
          "PENDING_EXISTS",
          "Bạn đang có một hồ sơ tổ chức đang chờ duyệt. Vui lòng chờ phản hồi từ ban quản trị.",
        );
      }

      const [created] = await tx
        .insert(organizations)
        .values({
          requesterId: userId,
          name: data.name,
          contactEmail: data.contactEmail,
          contactPhone: data.contactPhone ?? null,
          description: data.description ?? null,
          plannedEventSummary: plannedSummary,
          status: "PENDING_APPROVAL",
        })
        .returning();

      if (!created) {
        throw new OrganizationServiceError("CREATE_FAILED", "Không thể tạo hồ sơ tổ chức.");
      }

      await appendAuditLog(tx, {
        actorId: userId,
        action: "ORGANIZATION_REQUESTED",
        entityType: "ORGANIZATION",
        entityId: created.id,
        metadata: {
          name: created.name,
          contactEmail: created.contactEmail,
        },
      });

      return created;
    });
  } catch (err) {
    if (err instanceof OrganizationServiceError) {
      throw err;
    }
    if (isPgUniqueViolation(err)) {
      throw new OrganizationServiceError(
        "PENDING_EXISTS",
        "Bạn đang có một hồ sơ tổ chức đang chờ duyệt. Vui lòng chờ phản hồi từ ban quản trị.",
      );
    }
    throw err;
  }
}

export async function approveOrganization(
  adminId: string,
  orgId: string,
  commissionInput?: CommissionOverrideInput,
) {
  const parsedCommission = commissionOverrideSchema.safeParse(commissionInput ?? {});
  if (!parsedCommission.success) {
    throw new OrganizationServiceError(
      "VALIDATION_ERROR",
      parsedCommission.error.issues[0]?.message ?? "Cấu hình hoa hồng không hợp lệ.",
    );
  }

  const ratePercentStr = parsedCommission.data.ratePercent.toFixed(4);
  const fixedFee = parsedCommission.data.fixedFee;

  return db.transaction(async (tx) => {
    const [org] = await tx
      .select()
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .for("update");

    if (!org) {
      throw new OrganizationServiceError("NOT_FOUND", "Không tìm thấy hồ sơ tổ chức.");
    }

    if (org.status !== "PENDING_APPROVAL") {
      throw new OrganizationServiceError(
        "INVALID_STATUS",
        "Chỉ có thể phê duyệt hồ sơ đang ở trạng thái chờ duyệt.",
      );
    }

    const now = new Date();
    const effectiveTo = new Date(now.getTime());
    effectiveTo.setUTCFullYear(effectiveTo.getUTCFullYear() + 10);

    const [updatedOrg] = await tx
      .update(organizations)
      .set({
        status: "APPROVED",
        reviewerId: adminId,
        decidedAt: now,
        rejectionReason: null,
        updatedAt: now,
      })
      .where(eq(organizations.id, org.id))
      .returning();

    const [rule] = await tx
      .insert(commissionRules)
      .values({
        organizationId: org.id,
        ratePercent: ratePercentStr,
        fixedFee,
        effectiveFrom: now,
        effectiveTo,
      })
      .returning();

    const [membership] = await tx
      .insert(organizationMembers)
      .values({
        organizationId: org.id,
        userId: org.requesterId,
        role: "MANAGER",
        active: true,
      })
      .onConflictDoUpdate({
        target: [organizationMembers.organizationId, organizationMembers.userId],
        set: {
          role: "MANAGER",
          active: true,
        },
      })
      .returning();

    if (!updatedOrg || !rule || !membership) {
      throw new OrganizationServiceError("APPROVE_FAILED", "Không thể hoàn tất phê duyệt tổ chức.");
    }

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "ORGANIZATION_APPROVED",
      entityType: "ORGANIZATION",
      entityId: org.id,
      metadata: {
        requesterId: org.requesterId,
        commissionRuleId: rule.id,
        ratePercent: ratePercentStr,
        fixedFee,
      },
    });

    return {
      organization: updatedOrg,
      commissionRule: rule,
      membership,
    };
  });
}

export async function rejectOrganization(adminId: string, orgId: string, reason: string) {
  const parsed = rejectOrgSchema.safeParse({ orgId, rejectionReason: reason });
  if (!parsed.success) {
    throw new OrganizationServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Lý do từ chối không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const [org] = await tx
      .select()
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .for("update");

    if (!org) {
      throw new OrganizationServiceError("NOT_FOUND", "Không tìm thấy hồ sơ tổ chức.");
    }

    if (org.status !== "PENDING_APPROVAL") {
      throw new OrganizationServiceError(
        "INVALID_STATUS",
        "Chỉ có thể từ chối hồ sơ đang ở trạng thái chờ duyệt.",
      );
    }

    const now = new Date();
    const [updatedOrg] = await tx
      .update(organizations)
      .set({
        status: "REJECTED",
        rejectionReason: parsed.data.rejectionReason,
        reviewerId: adminId,
        decidedAt: now,
        updatedAt: now,
      })
      .where(eq(organizations.id, org.id))
      .returning();

    if (!updatedOrg) {
      throw new OrganizationServiceError("REJECT_FAILED", "Không thể cập nhật trạng thái từ chối.");
    }

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "ORGANIZATION_REJECTED",
      entityType: "ORGANIZATION",
      entityId: org.id,
      metadata: {
        rejectionReason: parsed.data.rejectionReason,
      },
    });

    return updatedOrg;
  });
}

export async function upsertOrganizationMember(
  actorId: string,
  orgId: string,
  input: AddOrgMemberInput,
) {
  const parsed = addOrgMemberSchema.safeParse(input);
  if (!parsed.success) {
    throw new OrganizationServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin thành viên không hợp lệ.",
    );
  }

  const { identifier, role } = parsed.data;

  return db.transaction(async (tx) => {
    const [targetUser] = await tx
      .select({
        id: users.id,
        email: users.email,
        username: users.username,
        status: users.status,
      })
      .from(users)
      .where(or(eq(users.email, identifier), eq(users.username, identifier)))
      .limit(1);

    if (!targetUser) {
      throw new OrganizationServiceError(
        "USER_NOT_FOUND",
        "Không tìm thấy tài khoản nào khớp với email hoặc tên đăng nhập này.",
      );
    }

    if (targetUser.status !== "ACTIVE") {
      throw new OrganizationServiceError(
        "USER_DISABLED",
        "Tài khoản này đang bị vô hiệu hóa, không thể thêm vào tổ chức.",
      );
    }

    const [existing] = await tx
      .select()
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, orgId),
          eq(organizationMembers.userId, targetUser.id),
        ),
      )
      .for("update");

    if (existing && existing.active) {
      throw new OrganizationServiceError(
        "ALREADY_MEMBER",
        "Người dùng này đã là thành viên đang hoạt động của tổ chức.",
      );
    }

    if (existing) {
      const [reactivated] = await tx
        .update(organizationMembers)
        .set({
          role,
          active: true,
        })
        .where(eq(organizationMembers.id, existing.id))
        .returning();

      if (!reactivated) {
        throw new OrganizationServiceError("UPDATE_FAILED", "Không thể kích hoạt lại thành viên.");
      }

      await appendAuditLog(tx, {
        actorId,
        action: "ORG_MEMBER_REACTIVATED",
        entityType: "ORGANIZATION_MEMBER",
        entityId: reactivated.id,
        metadata: {
          organizationId: orgId,
          targetUserId: targetUser.id,
          role,
        },
      });

      return reactivated;
    }

    const [inserted] = await tx
      .insert(organizationMembers)
      .values({
        organizationId: orgId,
        userId: targetUser.id,
        role,
        active: true,
      })
      .returning();

    if (!inserted) {
      throw new OrganizationServiceError("CREATE_FAILED", "Không thể thêm thành viên.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "ORG_MEMBER_ADDED",
      entityType: "ORGANIZATION_MEMBER",
      entityId: inserted.id,
      metadata: {
        organizationId: orgId,
        targetUserId: targetUser.id,
        role,
      },
    });

    return inserted;
  });
}

export async function updateOrganizationMember(
  actorId: string,
  orgId: string,
  memberId: string,
  input: UpdateOrgMemberInput,
) {
  const parsed = updateOrgMemberInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new OrganizationServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin cập nhật thành viên không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    // Lock all member rows for this organization to serialize last-manager checks
    const lockedMembers = await tx
      .select()
      .from(organizationMembers)
      .where(eq(organizationMembers.organizationId, orgId))
      .for("update");

    const target = lockedMembers.find((m) => m.id === memberId);
    if (!target) {
      throw new OrganizationServiceError("NOT_FOUND", "Không tìm thấy thành viên trong tổ chức.");
    }

    if (!target.active && parsed.data.active) {
      const [targetUser] = await tx
        .select({ status: users.status })
        .from(users)
        .where(eq(users.id, target.userId))
        .limit(1);

      if (!targetUser || targetUser.status !== "ACTIVE") {
        throw new OrganizationServiceError(
          "USER_DISABLED",
          "Tài khoản này đang bị vô hiệu hóa, không thể kích hoạt lại trong tổ chức.",
        );
      }
    }

    const removingManagerPrivilege =
      target.role === "MANAGER" &&
      target.active &&
      (parsed.data.role !== "MANAGER" || !parsed.data.active);

    if (removingManagerPrivilege) {
      const otherActiveManagers = await tx
        .select({ id: organizationMembers.id })
        .from(organizationMembers)
        .innerJoin(users, eq(organizationMembers.userId, users.id))
        .where(
          and(
            eq(organizationMembers.organizationId, orgId),
            eq(organizationMembers.role, "MANAGER"),
            eq(organizationMembers.active, true),
            eq(users.status, "ACTIVE"),
          ),
        );

      const remainingCount = otherActiveManagers.filter((m) => m.id !== target.id).length;
      if (remainingCount === 0) {
        throw new OrganizationServiceError(
          "LAST_MANAGER_PROTECTED",
          "Không thể hạ quyền hoặc vô hiệu hóa Quản lý hoạt động cuối cùng của tổ chức.",
        );
      }
    }

    const [updated] = await tx
      .update(organizationMembers)
      .set({
        role: parsed.data.role,
        active: parsed.data.active,
      })
      .where(and(eq(organizationMembers.id, target.id), eq(organizationMembers.organizationId, orgId)))
      .returning();

    if (!updated) {
      throw new OrganizationServiceError("UPDATE_FAILED", "Không thể cập nhật thành viên.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "ORG_MEMBER_UPDATED",
      entityType: "ORGANIZATION_MEMBER",
      entityId: updated.id,
      metadata: {
        organizationId: orgId,
        targetUserId: target.userId,
        previousRole: target.role,
        newRole: parsed.data.role,
        previousActive: target.active,
        newActive: parsed.data.active,
      },
    });

    return updated;
  });
}
