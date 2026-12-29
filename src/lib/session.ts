import { and, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { organizationMembers, organizations, users } from "@/db/schema";
import { auth } from "./auth";

export const ACTIVE_ORG_COOKIE = "tc_active_org";

export type PlatformRole = "CUSTOMER" | "ADMIN";
export type UserStatus = "ACTIVE" | "DISABLED";
export type OrgMemberRole = "MANAGER" | "CHECK_IN_STAFF";
export type OrgStatus = "PENDING_APPROVAL" | "APPROVED" | "REJECTED";

export interface OrgMembershipSummary {
  organizationId: string;
  organizationName: string;
  organizationStatus: OrgStatus;
  role: OrgMemberRole;
  active: boolean;
}

export interface SessionUser {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  username: string;
  phone: string | null;
  platformRole: PlatformRole;
  status: UserStatus;
  memberships: OrgMembershipSummary[];
}

export type AuthGuardCode =
  | "UNAUTHENTICATED"
  | "ACCOUNT_DISABLED"
  | "EMAIL_UNVERIFIED"
  | "FORBIDDEN";

export class AuthGuardError extends Error {
  readonly code: AuthGuardCode;

  constructor(code: AuthGuardCode, message: string) {
    super(message);
    this.name = "AuthGuardError";
    this.code = code;
  }
}

export interface GuardOptions {
  /**
   * When true (for Server Components / pages), redirects instead of throwing AuthGuardError.
   * Leave false/omitted in Server Actions so actions can catch AuthGuardError and return fail().
   */
  redirectOnFail?: boolean;
}

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const cookieStore = await cookies();
  const hasSessionCookie = cookieStore
    .getAll()
    .some((cookie) => cookie.name.includes("session_token"));
  if (!hasSessionCookie) {
    return null;
  }

  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  if (!session?.user?.id) {
    return null;
  }

  const [userRows, membershipRows] = await Promise.all([
    db
      .select({
        id: users.id,
        email: users.email,
        emailVerified: users.emailVerified,
        name: users.name,
        username: users.username,
        phone: users.phone,
        platformRole: users.platformRole,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1),
    db
      .select({
        organizationId: organizationMembers.organizationId,
        organizationName: organizations.name,
        organizationStatus: organizations.status,
        role: organizationMembers.role,
        active: organizationMembers.active,
      })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
      .where(
        and(eq(organizationMembers.userId, session.user.id), eq(organizationMembers.active, true)),
      ),
  ]);

  const userRow = userRows[0];
  if (!userRow || userRow.status !== "ACTIVE") {
    return null;
  }

  return {
    id: userRow.id,
    email: userRow.email,
    emailVerified: userRow.emailVerified,
    name: userRow.name,
    username: userRow.username,
    phone: userRow.phone,
    platformRole: userRow.platformRole as PlatformRole,
    status: userRow.status as UserStatus,
    memberships: membershipRows.map((m) => ({
      organizationId: m.organizationId,
      organizationName: m.organizationName,
      organizationStatus: m.organizationStatus as OrgStatus,
      role: m.role as OrgMemberRole,
      active: m.active,
    })),
  };
});

export async function requireUser(options?: GuardOptions): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    if (options?.redirectOnFail) {
      redirect("/login");
    }
    throw new AuthGuardError("UNAUTHENTICATED", "Vui lòng đăng nhập để tiếp tục.");
  }
  return user;
}

export async function requireVerifiedUser(options?: GuardOptions): Promise<SessionUser> {
  const user = await requireUser(options);
  if (!user.emailVerified) {
    if (options?.redirectOnFail) {
      redirect("/verify-email");
    }
    throw new AuthGuardError(
      "EMAIL_UNVERIFIED",
      "Vui lòng xác minh email tài khoản trước khi thực hiện thao tác này.",
    );
  }
  return user;
}

export async function requireAdmin(options?: GuardOptions): Promise<SessionUser> {
  const user = await requireUser(options);
  if (user.platformRole !== "ADMIN") {
    if (options?.redirectOnFail) {
      redirect("/");
    }
    throw new AuthGuardError("FORBIDDEN", "Bạn không có quyền truy cập trang quản trị.");
  }
  return user;
}

export async function requireOrgMember(
  orgId: string,
  allowedRoles?: Array<OrgMemberRole>,
  options?: GuardOptions,
): Promise<{ user: SessionUser; role: OrgMemberRole }> {
  const user = await requireUser(options);
  const membership = user.memberships.find(
    (m) => m.organizationId === orgId && m.active && m.organizationStatus === "APPROVED",
  );

  if (!membership || (allowedRoles && !allowedRoles.includes(membership.role))) {
    if (options?.redirectOnFail) {
      redirect("/");
    }
    throw new AuthGuardError("FORBIDDEN", "Bạn không có quyền thực hiện thao tác trong tổ chức này.");
  }

  return { user, role: membership.role };
}

export async function getActiveOrgIdFromCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  const value = cookieStore.get(ACTIVE_ORG_COOKIE)?.value?.trim();
  return value ? value : null;
}
