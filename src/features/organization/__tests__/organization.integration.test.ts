import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getTestDb,
  isTestDbReady,
  makeTestEmail,
  makeTestUsername,
} from "@/db/__tests__/test-db";
import {
  auditLogs,
  commissionRules,
  organizationMembers,
  organizations,
  users,
} from "@/db/schema";
import {
  approveOrganization,
  OrganizationServiceError,
  rejectOrganization,
  submitOrganizationRequest,
  updateOrganizationMember,
  upsertOrganizationMember,
} from "../service";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("organization service integration", () => {
  const db = getTestDb();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];

  let adminId: string;
  let requesterId: string;
  let secondUserId: string;

  beforeAll(async () => {
    const [admin] = await db
      .insert(users)
      .values({
        email: makeTestEmail("org-admin"),
        emailVerified: true,
        name: "Test Admin",
        username: makeTestUsername("org_admin"),
        platformRole: "ADMIN",
        status: "ACTIVE",
      })
      .returning({ id: users.id });

    const [requester] = await db
      .insert(users)
      .values({
        email: makeTestEmail("org-req"),
        emailVerified: true,
        name: "Test Requester",
        username: makeTestUsername("org_req"),
        platformRole: "CUSTOMER",
        status: "ACTIVE",
      })
      .returning({ id: users.id });

    const [secondUser] = await db
      .insert(users)
      .values({
        email: makeTestEmail("org-staff"),
        emailVerified: true,
        name: "Test Second Member",
        username: makeTestUsername("org_staff"),
        platformRole: "CUSTOMER",
        status: "ACTIVE",
      })
      .returning({ id: users.id });

    if (!admin || !requester || !secondUser) {
      throw new Error("Failed to seed test users");
    }

    adminId = admin.id;
    requesterId = requester.id;
    secondUserId = secondUser.id;
    createdUserIds.push(adminId, requesterId, secondUserId);
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await db
        .transaction(async (tx) => {
          // Bypass trg_protect_last_manager during test fixture teardown when running as superuser (e.g., CI Postgres)
          await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
          await tx
            .delete(commissionRules)
            .where(inArray(commissionRules.organizationId, createdOrgIds));
          await tx
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds));
          await tx.delete(organizations).where(inArray(organizations.id, createdOrgIds));
        })
        .catch(async () => {
          // Fallback for non-superuser DB roles: best-effort cleanup without failing teardown on trigger
          await db
            .delete(commissionRules)
            .where(inArray(commissionRules.organizationId, createdOrgIds))
            .catch(() => undefined);
          await db
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds))
            .catch(() => undefined);
          await db
            .delete(organizations)
            .where(inArray(organizations.id, createdOrgIds))
            .catch(() => undefined);
        });
    }
    if (createdUserIds.length > 0) {
      // audit_logs is append-only and references users.id, so ignore FK errors on test user cleanup
      await db
        .delete(users)
        .where(inArray(users.id, createdUserIds))
        .catch(() => undefined);
    }
  });

  it("enforces max 1 PENDING_APPROVAL per requester and allows re-submit after REJECTED", async () => {
    const firstOrg = await submitOrganizationRequest(requesterId, {
      name: "Tổ chức Kiểm thử 1",
      contactEmail: "contact1@test.local",
      contactPhone: "0901234567",
      description: "Mô tả tổ chức 1",
    });
    createdOrgIds.push(firstOrg.id);
    expect(firstOrg.status).toBe("PENDING_APPROVAL");

    await expect(
      submitOrganizationRequest(requesterId, {
        name: "Tổ chức Kiểm thử Trùng",
        contactEmail: "contact2@test.local",
      }),
    ).rejects.toThrow(OrganizationServiceError);

    const rejected = await rejectOrganization(
      adminId,
      firstOrg.id,
      "Hồ sơ chưa đầy đủ thông tin pháp lý cần thiết.",
    );
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.rejectionReason).toContain("Hồ sơ chưa đầy đủ");

    const secondOrg = await submitOrganizationRequest(requesterId, {
      name: "Tổ chức Kiểm thử 2",
      contactEmail: "contact2@test.local",
    });
    createdOrgIds.push(secondOrg.id);
    expect(secondOrg.status).toBe("PENDING_APPROVAL");

    // Clean up pending state for next test by approving secondOrg
    const approved = await approveOrganization(adminId, secondOrg.id);
    expect(approved.organization.status).toBe("APPROVED");
    expect(approved.commissionRule.ratePercent).toBe("5.0000");
    expect(approved.commissionRule.fixedFee).toBe(10000);
    expect(approved.membership.role).toBe("MANAGER");
    expect(approved.membership.active).toBe(true);

    const logs = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "ORGANIZATION"),
          eq(auditLogs.entityId, secondOrg.id),
          eq(auditLogs.action, "ORGANIZATION_APPROVED"),
        ),
      );
    expect(logs.length).toBeGreaterThanOrEqual(1);
  });

  it("protects the last active MANAGER from demotion/deactivation and allows once a second MANAGER exists", async () => {
    const orgId = createdOrgIds[createdOrgIds.length - 1];
    if (!orgId) {
      throw new Error("Expected an approved organization from previous test");
    }

    const [soleManager] = await db
      .select()
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, orgId),
          eq(organizationMembers.userId, requesterId),
        ),
      );
    expect(soleManager).toBeDefined();
    if (!soleManager) return;

    // Cannot demote last active manager
    await expect(
      updateOrganizationMember(requesterId, orgId, soleManager.id, {
        role: "CHECK_IN_STAFF",
        active: true,
      }),
    ).rejects.toThrow(OrganizationServiceError);

    // Cannot deactivate last active manager
    await expect(
      updateOrganizationMember(requesterId, orgId, soleManager.id, {
        role: "MANAGER",
        active: false,
      }),
    ).rejects.toThrow(OrganizationServiceError);

    // Add second manager
    const [secondUserRow] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, secondUserId));
    expect(secondUserRow).toBeDefined();
    if (!secondUserRow) return;

    const secondMember = await upsertOrganizationMember(requesterId, orgId, {
      identifier: secondUserRow.email,
      role: "MANAGER",
    });
    expect(secondMember.role).toBe("MANAGER");
    expect(secondMember.active).toBe(true);

    // Now demoting the first manager succeeds
    const demoted = await updateOrganizationMember(requesterId, orgId, soleManager.id, {
      role: "CHECK_IN_STAFF",
      active: true,
    });
    expect(demoted.role).toBe("CHECK_IN_STAFF");
  });
});
