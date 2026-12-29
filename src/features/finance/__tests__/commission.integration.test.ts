import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getTestDb,
  isTestDbReady,
  makeTestEmail,
  makeTestUsername,
  uniqueTestSuffix,
} from "@/db/__tests__/test-db";
import {
  auditLogs,
  commissionRules,
  eventCategories,
  events,
  organizationMembers,
  organizations,
  users,
} from "@/db/schema";
import { listCommissionRulesForAdmin, listOrganizationsForCommissionSelect } from "../commission-queries";
import {
  createCommissionRule,
  deleteCommissionRule,
  updateCommissionRule,
} from "../commission-service";
import { FinanceServiceError } from "../validators";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("admin commission rules management integration", () => {
  const db = getTestDb();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdRuleIds: string[] = [];

  let adminId: string;
  let managerId: string;
  let orgId: string;
  let pendingOrgId: string;
  let categoryId: string;

  const now = Date.now();
  const day = 86_400_000;
  const fromDate = new Date(now - day);
  const toDate = new Date(now + 365 * day);

  beforeAll(async () => {
    const suffix = uniqueTestSuffix();

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("comm-admin"),
          emailVerified: true,
          name: "Commission Admin",
          username: makeTestUsername("comm_adm"),
          platformRole: "ADMIN",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("comm-mgr"),
          emailVerified: true,
          name: "Commission Manager",
          username: makeTestUsername("comm_mgr"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    if (insertedUsers.length !== 2) throw new Error("Failed to seed users");
    adminId = insertedUsers[0]!.id;
    managerId = insertedUsers[1]!.id;
    createdUserIds.push(adminId, managerId);

    const [cat] = await db
      .insert(eventCategories)
      .values({ name: `Commission Cat ${suffix}`, slug: `commission-cat-${suffix}` })
      .returning({ id: eventCategories.id });
    if (!cat) throw new Error("Failed to seed category");
    categoryId = cat.id;
    createdCategoryIds.push(categoryId);

    const insertedOrgs = await db
      .insert(organizations)
      .values([
        {
          requesterId: managerId,
          name: `Commission Org ${suffix}`,
          contactEmail: `comm-org-${suffix}@test.local`,
          status: "APPROVED",
          decidedAt: new Date(),
        },
        {
          requesterId: managerId,
          name: `Pending Commission Org ${suffix}`,
          contactEmail: `comm-pending-${suffix}@test.local`,
          status: "PENDING_APPROVAL",
        },
      ])
      .returning({ id: organizations.id });

    if (insertedOrgs.length !== 2) throw new Error("Failed to seed organizations");
    orgId = insertedOrgs[0]!.id;
    pendingOrgId = insertedOrgs[1]!.id;
    createdOrgIds.push(orgId, pendingOrgId);

    await db.insert(organizationMembers).values({
      organizationId: orgId,
      userId: managerId,
      role: "MANAGER",
      active: true,
    });
  });

  afterAll(async () => {
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        if (createdEventIds.length > 0) {
          await tx.delete(events).where(inArray(events.id, createdEventIds));
        }
        if (createdRuleIds.length > 0) {
          await tx.delete(commissionRules).where(inArray(commissionRules.id, createdRuleIds));
        }
        if (createdUserIds.length > 0) {
          await tx.delete(auditLogs).where(inArray(auditLogs.actorId, createdUserIds));
        }
        if (createdOrgIds.length > 0) {
          await tx
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds));
          await tx.delete(organizations).where(inArray(organizations.id, createdOrgIds));
        }
        if (createdCategoryIds.length > 0) {
          await tx
            .delete(eventCategories)
            .where(inArray(eventCategories.id, createdCategoryIds));
        }
        if (createdUserIds.length > 0) {
          await tx.delete(users).where(inArray(users.id, createdUserIds));
        }
      })
      .catch(async () => {
        if (createdEventIds.length > 0) {
          await db
            .delete(events)
            .where(inArray(events.id, createdEventIds))
            .catch(() => undefined);
        }
        if (createdRuleIds.length > 0) {
          await db
            .delete(commissionRules)
            .where(inArray(commissionRules.id, createdRuleIds))
            .catch(() => undefined);
        }
        if (createdOrgIds.length > 0) {
          await db
            .delete(organizationMembers)
            .where(inArray(organizationMembers.organizationId, createdOrgIds))
            .catch(() => undefined);
          await db
            .delete(organizations)
            .where(inArray(organizations.id, createdOrgIds))
            .catch(() => undefined);
        }
        if (createdCategoryIds.length > 0) {
          await db
            .delete(eventCategories)
            .where(inArray(eventCategories.id, createdCategoryIds))
            .catch(() => undefined);
        }
        if (createdUserIds.length > 0) {
          await db
            .delete(users)
            .where(inArray(users.id, createdUserIds))
            .catch(() => undefined);
        }
      });
  });

  it("creates, updates, and deletes an unlocked commission rule with audit logs", async () => {
    const created = await createCommissionRule(adminId, {
      organizationId: orgId,
      ratePercent: 6.25,
      fixedFee: 12_000,
      effectiveFrom: fromDate,
      effectiveTo: toDate,
    });
    createdRuleIds.push(created.id);

    expect(created.organizationId).toBe(orgId);
    expect(created.ratePercent).toBe(6.25);
    expect(created.fixedFee).toBe(12_000);

    const [createdAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "COMMISSION_RULE"),
          eq(auditLogs.entityId, created.id),
          eq(auditLogs.action, "COMMISSION_RULE_CREATED"),
        ),
      );
    expect(createdAudit).toBeDefined();

    const updatedTo = new Date(now + 400 * day);
    const updated = await updateCommissionRule(adminId, {
      ruleId: created.id,
      ratePercent: 8.5,
      fixedFee: 0,
      effectiveFrom: fromDate,
      effectiveTo: updatedTo,
    });
    expect(updated.ratePercent).toBe(8.5);
    expect(updated.fixedFee).toBe(0);

    const [updatedAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "COMMISSION_RULE"),
          eq(auditLogs.entityId, created.id),
          eq(auditLogs.action, "COMMISSION_RULE_UPDATED"),
        ),
      );
    expect(updatedAudit).toBeDefined();

    const deleted = await deleteCommissionRule(adminId, created.id);
    expect(deleted.deletedId).toBe(created.id);

    const [remaining] = await db
      .select({ id: commissionRules.id })
      .from(commissionRules)
      .where(eq(commissionRules.id, created.id));
    expect(remaining).toBeUndefined();

    const [deletedAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "COMMISSION_RULE"),
          eq(auditLogs.entityId, created.id),
          eq(auditLogs.action, "COMMISSION_RULE_DELETED"),
        ),
      );
    expect(deletedAudit).toBeDefined();
  });

  it("rejects creating a rule for a non-approved or missing organization", async () => {
    await expect(
      createCommissionRule(adminId, {
        organizationId: pendingOrgId,
        ratePercent: 5,
        fixedFee: 10_000,
        effectiveFrom: fromDate,
        effectiveTo: toDate,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      createCommissionRule(adminId, {
        organizationId: "99999999-9999-4999-8999-999999999999",
        ratePercent: 5,
        fixedFee: 10_000,
        effectiveFrom: fromDate,
        effectiveTo: toDate,
      }),
    ).rejects.toMatchObject({ code: "ORG_NOT_FOUND" });
  });

  it("locks commission rule when bound to an event and reports boundEventCount/isLocked in queries", async () => {
    const suffix = uniqueTestSuffix();

    const boundRule = await createCommissionRule(adminId, {
      organizationId: orgId,
      ratePercent: 5,
      fixedFee: 10_000,
      effectiveFrom: fromDate,
      effectiveTo: toDate,
    });
    createdRuleIds.push(boundRule.id);

    const unboundRule = await createCommissionRule(adminId, {
      organizationId: orgId,
      ratePercent: 7,
      fixedFee: 5_000,
      effectiveFrom: fromDate,
      effectiveTo: toDate,
    });
    createdRuleIds.push(unboundRule.id);

    const [ev] = await db
      .insert(events)
      .values({
        organizationId: orgId,
        categoryId,
        commissionRuleId: boundRule.id,
        title: `Commission Bound Event ${suffix}`,
        description: "Sự kiện kiểm thử khóa chính sách hoa hồng.",
        venueName: "Nhà hát Lớn",
        venueAddress: "01 Tràng Tiền, Hà Nội",
        saleStart: new Date(now + day),
        saleEnd: new Date(now + 10 * day),
        startTime: new Date(now + 11 * day),
        endTime: new Date(now + 12 * day),
        status: "DRAFT",
      })
      .returning({ id: events.id });
    if (!ev) throw new Error("Failed to seed event");
    createdEventIds.push(ev.id);

    await expect(
      updateCommissionRule(adminId, {
        ruleId: boundRule.id,
        ratePercent: 12,
        fixedFee: 20_000,
        effectiveFrom: fromDate,
        effectiveTo: toDate,
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof FinanceServiceError && err.code === "RULE_LOCKED_BY_EVENT",
    );

    await expect(deleteCommissionRule(adminId, boundRule.id)).rejects.toSatisfy(
      (err: unknown) => err instanceof FinanceServiceError && err.code === "RULE_LOCKED_BY_EVENT",
    );

    // Ensure locked rule remained untouched
    const [persisted] = await db
      .select()
      .from(commissionRules)
      .where(eq(commissionRules.id, boundRule.id));
    expect(persisted).toBeDefined();
    expect(Number(persisted!.ratePercent)).toBe(5);
    expect(persisted!.fixedFee).toBe(10_000);

    // Query reports boundEventCount & isLocked accurately
    const rows = await listCommissionRulesForAdmin({ organizationId: orgId });
    const boundRow = rows.find((r) => r.id === boundRule.id);
    const unboundRow = rows.find((r) => r.id === unboundRule.id);

    expect(boundRow?.boundEventCount).toBe(1);
    expect(boundRow?.isLocked).toBe(true);
    expect(unboundRow?.boundEventCount).toBe(0);
    expect(unboundRow?.isLocked).toBe(false);

    // Invalid UUID filter returns empty array safely
    expect(await listCommissionRulesForAdmin({ organizationId: "not-a-uuid" })).toEqual([]);

    // Org select helper includes approved org
    const orgOptions = await listOrganizationsForCommissionSelect();
    expect(orgOptions.some((o) => o.id === orgId && o.status === "APPROVED")).toBe(true);
    expect(orgOptions.some((o) => o.id === pendingOrgId)).toBe(false);
  });
});
