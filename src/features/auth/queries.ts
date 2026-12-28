import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { organizationMembers, organizations, users } from "@/db/schema";
import type { OrgMemberRole, OrgStatus, PlatformRole, UserStatus } from "@/lib/session";

export interface UserProfileRecord {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  username: string;
  phone: string | null;
  platformRole: PlatformRole;
  status: UserStatus;
  createdAt: Date;
}

export interface ProfileMembershipItem {
  organizationId: string;
  organizationName: string;
  organizationStatus: OrgStatus;
  role: OrgMemberRole;
  active: boolean;
  joinedAt: Date;
}

export interface OrgRequestSummary {
  id: string;
  name: string;
  status: "PENDING_APPROVAL" | "REJECTED";
  rejectionReason: string | null;
  submittedAt: Date;
  decidedAt: Date | null;
}

export interface UserProfileData {
  user: UserProfileRecord;
  memberships: ProfileMembershipItem[];
  orgRequest: OrgRequestSummary | null;
}

export async function getUserProfileData(userId: string): Promise<UserProfileData | null> {
  const [userRow] = await db
    .select({
      id: users.id,
      email: users.email,
      emailVerified: users.emailVerified,
      name: users.name,
      username: users.username,
      phone: users.phone,
      platformRole: users.platformRole,
      status: users.status,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) {
    return null;
  }

  const [membershipRows, requestRows] = await Promise.all([
    db
      .select({
        organizationId: organizationMembers.organizationId,
        organizationName: organizations.name,
        organizationStatus: organizations.status,
        role: organizationMembers.role,
        active: organizationMembers.active,
        joinedAt: organizationMembers.joinedAt,
      })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
      .where(and(eq(organizationMembers.userId, userId), eq(organizationMembers.active, true)))
      .orderBy(desc(organizationMembers.joinedAt)),
    db
      .select({
        id: organizations.id,
        name: organizations.name,
        status: organizations.status,
        rejectionReason: organizations.rejectionReason,
        submittedAt: organizations.submittedAt,
        decidedAt: organizations.decidedAt,
      })
      .from(organizations)
      .where(
        and(
          eq(organizations.requesterId, userId),
          inArray(organizations.status, ["PENDING_APPROVAL", "REJECTED"]),
        ),
      )
      .orderBy(desc(organizations.submittedAt))
      .limit(1),
  ]);

  const latestRequest = requestRows[0];

  return {
    user: {
      id: userRow.id,
      email: userRow.email,
      emailVerified: userRow.emailVerified,
      name: userRow.name,
      username: userRow.username,
      phone: userRow.phone,
      platformRole: userRow.platformRole as PlatformRole,
      status: userRow.status as UserStatus,
      createdAt: userRow.createdAt,
    },
    memberships: membershipRows.map((m) => ({
      organizationId: m.organizationId,
      organizationName: m.organizationName,
      organizationStatus: m.organizationStatus as OrgStatus,
      role: m.role as OrgMemberRole,
      active: m.active,
      joinedAt: m.joinedAt,
    })),
    orgRequest: latestRequest
      ? {
          id: latestRequest.id,
          name: latestRequest.name,
          status: latestRequest.status as "PENDING_APPROVAL" | "REJECTED",
          rejectionReason: latestRequest.rejectionReason,
          submittedAt: latestRequest.submittedAt,
          decidedAt: latestRequest.decidedAt,
        }
      : null,
  };
}
