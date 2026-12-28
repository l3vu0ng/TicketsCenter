import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import {
  commissionRules,
  organizationMembers,
  organizations,
  type PlannedEventSummary,
  users,
} from "@/db/schema";
import {
  getActiveOrgIdFromCookie,
  type OrgMemberRole,
  type OrgMembershipSummary,
  type OrgStatus,
  requireUser,
  type SessionUser,
  type UserStatus,
} from "@/lib/session";

export interface OrganizerContext {
  user: SessionUser;
  activeOrg: OrgMembershipSummary;
  managerOrgs: OrgMembershipSummary[];
}

export async function getOrganizerContext(): Promise<OrganizerContext> {
  const user = await requireUser({ redirectOnFail: true });
  const managerOrgs = user.memberships.filter(
    (m) => m.active && m.organizationStatus === "APPROVED" && m.role === "MANAGER",
  );

  if (managerOrgs.length === 0) {
    redirect("/");
  }

  const cookieOrgId = await getActiveOrgIdFromCookie();
  const activeOrg =
    (cookieOrgId ? managerOrgs.find((m) => m.organizationId === cookieOrgId) : undefined) ??
    managerOrgs[0];

  if (!activeOrg) {
    redirect("/");
  }

  return {
    user,
    activeOrg,
    managerOrgs,
  };
}

export interface UserOrgRequestItem {
  id: string;
  name: string;
  contactEmail: string;
  contactPhone: string | null;
  description: string | null;
  plannedEventSummary: PlannedEventSummary | null;
  status: OrgStatus;
  rejectionReason: string | null;
  submittedAt: Date;
  decidedAt: Date | null;
}

export async function getUserOrganizationRequests(userId: string): Promise<UserOrgRequestItem[]> {
  const rows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      contactEmail: organizations.contactEmail,
      contactPhone: organizations.contactPhone,
      description: organizations.description,
      plannedEventSummary: organizations.plannedEventSummary,
      status: organizations.status,
      rejectionReason: organizations.rejectionReason,
      submittedAt: organizations.submittedAt,
      decidedAt: organizations.decidedAt,
    })
    .from(organizations)
    .where(eq(organizations.requesterId, userId))
    .orderBy(desc(organizations.submittedAt));

  return rows.map((r) => ({
    ...r,
    status: r.status as OrgStatus,
  }));
}

export interface AdminOrgListItem {
  id: string;
  name: string;
  contactEmail: string;
  contactPhone: string | null;
  description: string | null;
  plannedEventSummary: PlannedEventSummary | null;
  status: OrgStatus;
  rejectionReason: string | null;
  submittedAt: Date;
  decidedAt: Date | null;
  requesterName: string;
  requesterEmail: string;
  requesterUsername: string;
  latestCommission: {
    ratePercent: string;
    fixedFee: number;
  } | null;
}

export interface AdminOrgListResult {
  items: AdminOrgListItem[];
  counts: {
    all: number;
    pending: number;
    approved: number;
    rejected: number;
  };
}

export async function listOrganizationsForAdmin(
  statusFilter: "ALL" | OrgStatus = "ALL",
): Promise<AdminOrgListResult> {
  const rows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      contactEmail: organizations.contactEmail,
      contactPhone: organizations.contactPhone,
      description: organizations.description,
      plannedEventSummary: organizations.plannedEventSummary,
      status: organizations.status,
      rejectionReason: organizations.rejectionReason,
      submittedAt: organizations.submittedAt,
      decidedAt: organizations.decidedAt,
      requesterName: users.name,
      requesterEmail: users.email,
      requesterUsername: users.username,
    })
    .from(organizations)
    .innerJoin(users, eq(organizations.requesterId, users.id))
    .orderBy(desc(organizations.submittedAt));

  const ruleRows = await db
    .select({
      organizationId: commissionRules.organizationId,
      ratePercent: commissionRules.ratePercent,
      fixedFee: commissionRules.fixedFee,
      effectiveFrom: commissionRules.effectiveFrom,
    })
    .from(commissionRules)
    .orderBy(desc(commissionRules.effectiveFrom));

  const commissionByOrg = new Map<string, { ratePercent: string; fixedFee: number }>();
  for (const rule of ruleRows) {
    if (!commissionByOrg.has(rule.organizationId)) {
      commissionByOrg.set(rule.organizationId, {
        ratePercent: rule.ratePercent,
        fixedFee: rule.fixedFee,
      });
    }
  }

  let pending = 0;
  let approved = 0;
  let rejected = 0;

  const mapped: AdminOrgListItem[] = rows.map((row) => {
    const status = row.status as OrgStatus;
    if (status === "PENDING_APPROVAL") pending += 1;
    else if (status === "APPROVED") approved += 1;
    else if (status === "REJECTED") rejected += 1;

    return {
      ...row,
      status,
      latestCommission: commissionByOrg.get(row.id) ?? null,
    };
  });

  const filtered =
    statusFilter === "ALL" ? mapped : mapped.filter((item) => item.status === statusFilter);

  return {
    items: filtered,
    counts: {
      all: mapped.length,
      pending,
      approved,
      rejected,
    },
  };
}

export interface OrganizationMemberRow {
  id: string;
  organizationId: string;
  userId: string;
  name: string;
  username: string;
  email: string;
  userStatus: UserStatus;
  role: OrgMemberRole;
  active: boolean;
  joinedAt: Date;
}

export async function listOrganizationMembers(orgId: string): Promise<{
  members: OrganizationMemberRow[];
  activeManagerCount: number;
}> {
  const rows = await db
    .select({
      id: organizationMembers.id,
      organizationId: organizationMembers.organizationId,
      userId: organizationMembers.userId,
      name: users.name,
      username: users.username,
      email: users.email,
      userStatus: users.status,
      role: organizationMembers.role,
      active: organizationMembers.active,
      joinedAt: organizationMembers.joinedAt,
    })
    .from(organizationMembers)
    .innerJoin(users, eq(organizationMembers.userId, users.id))
    .where(eq(organizationMembers.organizationId, orgId))
    .orderBy(desc(organizationMembers.role), asc(organizationMembers.joinedAt));

  const members: OrganizationMemberRow[] = rows.map((r) => ({
    ...r,
    userStatus: r.userStatus as UserStatus,
    role: r.role as OrgMemberRole,
  }));

  const activeManagerCount = members.filter(
    (m) => m.role === "MANAGER" && m.active && m.userStatus === "ACTIVE",
  ).length;

  return { members, activeManagerCount };
}
