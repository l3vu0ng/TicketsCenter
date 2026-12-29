import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { commissionRules, events, organizations } from "@/db/schema";
import { appendAuditLog } from "@/lib/audit";
import {
  FinanceServiceError,
  MAX_FIXED_FEE,
  formatRatePercentForDb,
  hasAtMostFourDecimals,
  uuidSchema,
} from "./validators";

export interface CommissionRuleSummary {
  id: string;
  organizationId: string;
  ratePercent: number;
  fixedFee: number;
  effectiveFrom: Date;
  effectiveTo: Date;
  createdAt: Date;
  updatedAt: Date;
}

function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === "string") return record.code;
  if (typeof record.cause?.code === "string") return record.cause.code;
  return undefined;
}

function assertValidRuleFields(input: {
  ratePercent: number;
  fixedFee: number;
  effectiveFrom: Date;
  effectiveTo: Date;
}): void {
  if (
    !Number.isFinite(input.ratePercent) ||
    input.ratePercent < 0 ||
    input.ratePercent > 100 ||
    !hasAtMostFourDecimals(input.ratePercent)
  ) {
    throw new FinanceServiceError(
      "VALIDATION_ERROR",
      "Tỷ lệ hoa hồng phải từ 0% đến 100% và tối đa 4 chữ số thập phân.",
    );
  }

  if (
    !Number.isSafeInteger(input.fixedFee) ||
    input.fixedFee < 0 ||
    input.fixedFee > MAX_FIXED_FEE
  ) {
    throw new FinanceServiceError(
      "VALIDATION_ERROR",
      "Phí cố định phải là số nguyên lớn hơn hoặc bằng 0.",
    );
  }

  if (
    !(input.effectiveFrom instanceof Date) ||
    Number.isNaN(input.effectiveFrom.getTime()) ||
    !(input.effectiveTo instanceof Date) ||
    Number.isNaN(input.effectiveTo.getTime())
  ) {
    throw new FinanceServiceError("VALIDATION_ERROR", "Ngày giờ hiệu lực không hợp lệ.");
  }

  if (input.effectiveFrom.getTime() >= input.effectiveTo.getTime()) {
    throw new FinanceServiceError(
      "VALIDATION_ERROR",
      "Thời gian kết thúc hiệu lực phải sau thời gian bắt đầu hiệu lực.",
    );
  }
}

export async function createCommissionRule(
  adminId: string,
  input: {
    organizationId: string;
    ratePercent: number;
    fixedFee: number;
    effectiveFrom: Date;
    effectiveTo: Date;
  },
): Promise<CommissionRuleSummary> {
  if (!uuidSchema.safeParse(input.organizationId).success) {
    throw new FinanceServiceError("VALIDATION_ERROR", "Mã tổ chức không hợp lệ.");
  }
  assertValidRuleFields(input);

  return db.transaction(async (tx) => {
    const [org] = await tx
      .select({ id: organizations.id, status: organizations.status })
      .from(organizations)
      .where(eq(organizations.id, input.organizationId))
      .limit(1);

    if (!org) {
      throw new FinanceServiceError("ORG_NOT_FOUND", "Không tìm thấy tổ chức.");
    }
    if (org.status !== "APPROVED") {
      throw new FinanceServiceError(
        "VALIDATION_ERROR",
        "Chỉ có thể tạo chính sách hoa hồng cho tổ chức đã được phê duyệt.",
      );
    }

    const [created] = await tx
      .insert(commissionRules)
      .values({
        organizationId: input.organizationId,
        ratePercent: formatRatePercentForDb(input.ratePercent),
        fixedFee: input.fixedFee,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo,
      })
      .returning();

    if (!created) {
      throw new Error("Không thể tạo chính sách hoa hồng.");
    }

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "COMMISSION_RULE_CREATED",
      entityType: "COMMISSION_RULE",
      entityId: created.id,
      metadata: {
        organizationId: input.organizationId,
        ratePercent: input.ratePercent,
        fixedFee: input.fixedFee,
        effectiveFrom: input.effectiveFrom.toISOString(),
        effectiveTo: input.effectiveTo.toISOString(),
      },
    });

    return {
      id: created.id,
      organizationId: created.organizationId,
      ratePercent: Number(created.ratePercent),
      fixedFee: created.fixedFee,
      effectiveFrom: created.effectiveFrom,
      effectiveTo: created.effectiveTo,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };
  });
}

export async function updateCommissionRule(
  adminId: string,
  input: {
    ruleId: string;
    ratePercent: number;
    fixedFee: number;
    effectiveFrom: Date;
    effectiveTo: Date;
  },
): Promise<CommissionRuleSummary> {
  if (!uuidSchema.safeParse(input.ruleId).success) {
    throw new FinanceServiceError("VALIDATION_ERROR", "Mã chính sách hoa hồng không hợp lệ.");
  }
  assertValidRuleFields(input);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(commissionRules)
      .where(eq(commissionRules.id, input.ruleId))
      .for("update");

    if (!existing) {
      throw new FinanceServiceError("RULE_NOT_FOUND", "Không tìm thấy chính sách hoa hồng.");
    }

    const [eventCountRow] = await tx
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(events)
      .where(eq(events.commissionRuleId, input.ruleId));

    if ((eventCountRow?.count ?? 0) > 0) {
      throw new FinanceServiceError(
        "RULE_LOCKED_BY_EVENT",
        "Chính sách hoa hồng đã được gán cho sự kiện, không thể chỉnh sửa.",
      );
    }

    const [updated] = await tx
      .update(commissionRules)
      .set({
        ratePercent: formatRatePercentForDb(input.ratePercent),
        fixedFee: input.fixedFee,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo,
        updatedAt: new Date(),
      })
      .where(eq(commissionRules.id, input.ruleId))
      .returning();

    if (!updated) {
      throw new Error("Không thể cập nhật chính sách hoa hồng.");
    }

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "COMMISSION_RULE_UPDATED",
      entityType: "COMMISSION_RULE",
      entityId: input.ruleId,
      metadata: {
        organizationId: existing.organizationId,
        previous: {
          ratePercent: Number(existing.ratePercent),
          fixedFee: existing.fixedFee,
          effectiveFrom: existing.effectiveFrom.toISOString(),
          effectiveTo: existing.effectiveTo.toISOString(),
        },
        next: {
          ratePercent: input.ratePercent,
          fixedFee: input.fixedFee,
          effectiveFrom: input.effectiveFrom.toISOString(),
          effectiveTo: input.effectiveTo.toISOString(),
        },
      },
    });

    return {
      id: updated.id,
      organizationId: updated.organizationId,
      ratePercent: Number(updated.ratePercent),
      fixedFee: updated.fixedFee,
      effectiveFrom: updated.effectiveFrom,
      effectiveTo: updated.effectiveTo,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  });
}

export async function deleteCommissionRule(
  adminId: string,
  ruleId: string,
): Promise<{ deletedId: string }> {
  if (!uuidSchema.safeParse(ruleId).success) {
    throw new FinanceServiceError("VALIDATION_ERROR", "Mã chính sách hoa hồng không hợp lệ.");
  }

  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(commissionRules)
        .where(eq(commissionRules.id, ruleId))
        .for("update");

      if (!existing) {
        throw new FinanceServiceError("RULE_NOT_FOUND", "Không tìm thấy chính sách hoa hồng.");
      }

      const [eventCountRow] = await tx
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(events)
        .where(eq(events.commissionRuleId, ruleId));

      if ((eventCountRow?.count ?? 0) > 0) {
        throw new FinanceServiceError(
          "RULE_LOCKED_BY_EVENT",
          "Chính sách hoa hồng đã được gán cho sự kiện, không thể xóa.",
        );
      }

      await tx.delete(commissionRules).where(eq(commissionRules.id, ruleId));

      await appendAuditLog(tx, {
        actorId: adminId,
        action: "COMMISSION_RULE_DELETED",
        entityType: "COMMISSION_RULE",
        entityId: ruleId,
        metadata: {
          organizationId: existing.organizationId,
          ratePercent: Number(existing.ratePercent),
          fixedFee: existing.fixedFee,
          effectiveFrom: existing.effectiveFrom.toISOString(),
          effectiveTo: existing.effectiveTo.toISOString(),
        },
      });

      return { deletedId: ruleId };
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23503") {
      throw new FinanceServiceError(
        "RULE_LOCKED_BY_EVENT",
        "Chính sách hoa hồng đã được gán cho sự kiện, không thể xóa.",
      );
    }
    throw err;
  }
}
