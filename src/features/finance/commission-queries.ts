import { asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { commissionRules, events, organizations } from "@/db/schema";
import type { OrgStatus } from "@/lib/session";
import { uuidSchema } from "./validators";

export interface CommissionRuleAdminRow {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationStatus: OrgStatus;
  ratePercent: number;
  fixedFee: number;
  effectiveFrom: Date;
  effectiveTo: Date;
  createdAt: Date;
  updatedAt: Date;
  boundEventCount: number;
  isLocked: boolean;
}

export interface CommissionOrgOption {
  id: string;
  name: string;
  status: OrgStatus;
}

export async function listCommissionRulesForAdmin(options?: {
  organizationId?: string | null;
}): Promise<CommissionRuleAdminRow[]> {
  const rawOrgId = options?.organizationId?.trim() ?? "";
  let filterOrgId: string | null = null;

  if (rawOrgId !== "") {
    const parsed = uuidSchema.safeParse(rawOrgId);
    if (!parsed.success) {
      return [];
    }
    filterOrgId = parsed.data;
  }

  const baseQuery = db
    .select({
      id: commissionRules.id,
      organizationId: commissionRules.organizationId,
      organizationName: organizations.name,
      organizationStatus: organizations.status,
      ratePercent: commissionRules.ratePercent,
      fixedFee: commissionRules.fixedFee,
      effectiveFrom: commissionRules.effectiveFrom,
      effectiveTo: commissionRules.effectiveTo,
      createdAt: commissionRules.createdAt,
      updatedAt: commissionRules.updatedAt,
      boundEventCount: sql<number>`COUNT(${events.id})::int`,
    })
    .from(commissionRules)
    .innerJoin(organizations, eq(commissionRules.organizationId, organizations.id))
    .leftJoin(events, eq(events.commissionRuleId, commissionRules.id));

  const rows = filterOrgId
    ? await baseQuery
        .where(eq(commissionRules.organizationId, filterOrgId))
        .groupBy(commissionRules.id, organizations.id)
        .orderBy(
          asc(organizations.name),
          desc(commissionRules.effectiveFrom),
          desc(commissionRules.createdAt),
        )
    : await baseQuery
        .groupBy(commissionRules.id, organizations.id)
        .orderBy(
          asc(organizations.name),
          desc(commissionRules.effectiveFrom),
          desc(commissionRules.createdAt),
        );

  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    organizationStatus: row.organizationStatus as OrgStatus,
    ratePercent: Number(row.ratePercent),
    fixedFee: row.fixedFee,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    boundEventCount: row.boundEventCount,
    isLocked: row.boundEventCount > 0,
  }));
}

export async function listOrganizationsForCommissionSelect(): Promise<CommissionOrgOption[]> {
  const rows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      status: organizations.status,
    })
    .from(organizations)
    .where(
      or(
        eq(organizations.status, "APPROVED"),
        sql`EXISTS (SELECT 1 FROM ${commissionRules} WHERE ${commissionRules.organizationId} = ${organizations.id})`,
      ),
    )
    .orderBy(asc(organizations.name));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status as OrgStatus,
  }));
}
