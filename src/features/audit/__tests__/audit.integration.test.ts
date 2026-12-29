import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getTestDb,
  isTestDbReady,
  makeTestEmail,
  makeTestUsername,
  uniqueTestSuffix,
} from "@/db/__tests__/test-db";
import { auditLogs, users } from "@/db/schema";
import { appendAuditLog } from "@/lib/audit";
import { listAuditLogsForAdmin } from "../queries";
import { parseAuditLogFilterParams } from "../validators";

const dbReady = await isTestDbReady();

function extractErrorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: unknown }).cause;
  const causeText = cause instanceof Error ? cause.message : cause ? String(cause) : "";
  return `${err.message} ${causeText}`;
}

describe.skipIf(!dbReady)("system audit logs append-only & admin queries integration", () => {
  const db = getTestDb();
  const createdUserIds: string[] = [];
  const createdEntityIds: string[] = [];

  let actorAId: string;
  let actorAName: string;
  let actorBId: string;
  let suffix: string;

  let entityAId: string;
  let entityBId: string;
  let entityCId: string;

  let actionA: string;
  let actionB: string;
  let entityTypeA: string;
  let entityTypeB: string;

  let seededLogAId: number;

  beforeAll(async () => {
    suffix = uniqueTestSuffix();
    actorAName = `Audit 100% Actor_${suffix}`;
    actionA = `AUDIT_IT_ACTION_A_${suffix.toUpperCase()}`;
    actionB = `AUDIT_IT_ACTION_B_${suffix.toUpperCase()}`;
    entityTypeA = `IT_ENTITY_A_${suffix.toUpperCase()}`;
    entityTypeB = `IT_ENTITY_B_${suffix.toUpperCase()}`;

    entityAId = randomUUID();
    entityBId = randomUUID();
    entityCId = randomUUID();
    createdEntityIds.push(entityAId, entityBId, entityCId);

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          email: makeTestEmail("audit-a"),
          emailVerified: true,
          name: actorAName,
          username: makeTestUsername("aud_a"),
          platformRole: "ADMIN",
          status: "ACTIVE",
        },
        {
          email: makeTestEmail("audit-b"),
          emailVerified: true,
          name: `Audit Second Actor ${suffix}`,
          username: makeTestUsername("aud_b"),
          platformRole: "CUSTOMER",
          status: "ACTIVE",
        },
      ])
      .returning({ id: users.id });

    if (insertedUsers.length !== 2) throw new Error("Failed to seed audit test users");
    actorAId = insertedUsers[0]!.id;
    actorBId = insertedUsers[1]!.id;
    createdUserIds.push(actorAId, actorBId);

    await appendAuditLog(db, {
      actorId: actorAId,
      action: actionA,
      entityType: entityTypeA,
      entityId: entityAId,
      metadata: {
        qrContent: "TOP.SECRET",
        token: "xyz",
        nested: {
          password: "pw",
          safeKey: "ok",
        },
        amount: 150_000,
      },
    });

    await appendAuditLog(db, {
      actorId: actorBId,
      action: actionB,
      entityType: entityTypeB,
      entityId: entityBId,
      metadata: {
        note: "second row",
      },
    });

    await appendAuditLog(db, {
      actorId: null,
      action: actionA,
      entityType: entityTypeB,
      entityId: entityCId,
      metadata: {
        source: "system",
      },
    });

    const [logA] = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(and(eq(auditLogs.entityId, entityAId), eq(auditLogs.action, actionA)))
      .orderBy(desc(auditLogs.id))
      .limit(1);

    if (!logA) throw new Error("Failed to resolve seeded audit log A");
    seededLogAId = logA.id;
  });

  afterAll(async () => {
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        if (createdEntityIds.length > 0) {
          await tx.delete(auditLogs).where(inArray(auditLogs.entityId, createdEntityIds));
        }
        if (createdUserIds.length > 0) {
          await tx.delete(users).where(inArray(users.id, createdUserIds));
        }
      })
      .catch(async () => {
        // Non-superuser fallback: audit_logs cannot be deleted when trigger is active.
        if (createdUserIds.length > 0) {
          await db
            .delete(users)
            .where(inArray(users.id, createdUserIds))
            .catch(() => undefined);
        }
      });
  });

  it("blocks UPDATE and DELETE on audit_logs via trg_audit_logs_append_only", async () => {
    let updateErr: unknown = null;
    try {
      await db
        .update(auditLogs)
        .set({ action: "TAMPERED" })
        .where(eq(auditLogs.id, seededLogAId));
    } catch (err) {
      updateErr = err;
    }
    expect(updateErr).not.toBeNull();
    expect(extractErrorText(updateErr).toLowerCase()).toContain("append-only");

    let deleteErr: unknown = null;
    try {
      await db.delete(auditLogs).where(eq(auditLogs.id, seededLogAId));
    } catch (err) {
      deleteErr = err;
    }
    expect(deleteErr).not.toBeNull();
    expect(extractErrorText(deleteErr).toLowerCase()).toContain("append-only");
  });

  it("filters accurately by VN date range, action, entityType, entityId, and ILIKE-escaped actorSearch while sanitizing metadata", async () => {
    // Use real current VN date window with a safe 1-day margin around now
    const nowUtc = new Date();
    const vnShifted = new Date(nowUtc.getTime() + 7 * 60 * 60 * 1000);
    const vnToday = vnShifted.toISOString().slice(0, 10);
    const vnYesterday = new Date(vnShifted.getTime() - 86_400_000).toISOString().slice(0, 10);

    // 1. Filter by action + sanitize metadata
    const byAction = parseAuditLogFilterParams({
      from: vnYesterday,
      to: vnToday,
      action: actionA,
    });
    const actionRes = await listAuditLogsForAdmin(byAction.filter);
    expect(actionRes.total).toBe(2);
    expect(actionRes.availableActions).toContain(actionA);
    expect(actionRes.availableActions).toContain(actionB);
    expect(actionRes.availableEntityTypes).toContain(entityTypeA);
    expect(actionRes.availableEntityTypes).toContain(entityTypeB);

    const rowA = actionRes.rows.find((r) => r.entityId === entityAId);
    expect(rowA).toBeDefined();
    expect(rowA?.metadata).toEqual({
      nested: {
        safeKey: "ok",
      },
      amount: 150_000,
    });
    expect(rowA?.metadata).not.toHaveProperty("qrContent");
    expect(rowA?.metadata).not.toHaveProperty("token");
    expect((rowA?.metadata?.nested as Record<string, unknown>)?.password).toBeUndefined();

    // 2. Filter by entityType + action
    const byEntityType = parseAuditLogFilterParams({
      from: vnYesterday,
      to: vnToday,
      action: actionA,
      entityType: entityTypeB,
    });
    const entityTypeRes = await listAuditLogsForAdmin(byEntityType.filter);
    expect(entityTypeRes.total).toBe(1);
    expect(entityTypeRes.rows[0]?.entityId).toBe(entityCId);
    expect(entityTypeRes.rows[0]?.actorId).toBeNull();

    // 3. Filter by exact entityId
    const byEntityId = parseAuditLogFilterParams({
      from: vnYesterday,
      to: vnToday,
      entityId: entityBId,
    });
    const entityIdRes = await listAuditLogsForAdmin(byEntityId.filter);
    expect(entityIdRes.total).toBe(1);
    expect(entityIdRes.rows[0]?.action).toBe(actionB);

    // 4. Filter by actorSearch containing literal '%' and '_' (must escape ILIKE wildcards!)
    const byWildcardActor = parseAuditLogFilterParams({
      from: vnYesterday,
      to: vnToday,
      actor: `100% Actor_${suffix}`,
    });
    const wildcardRes = await listAuditLogsForAdmin(byWildcardActor.filter);
    expect(wildcardRes.total).toBe(1);
    expect(wildcardRes.rows[0]?.entityId).toBe(entityAId);

    const nonMatchingPercent = parseAuditLogFilterParams({
      from: vnYesterday,
      to: vnToday,
      actor: "%%%",
    });
    const nonMatchRes = await listAuditLogsForAdmin(nonMatchingPercent.filter);
    expect(nonMatchRes.total).toBe(0);
    expect(nonMatchRes.rows).toEqual([]);

    // 5. Out-of-range page returns empty rows while preserving accurate total & totalPages
    const outOfRange = parseAuditLogFilterParams({
      from: vnYesterday,
      to: vnToday,
      action: actionA,
      page: "99",
      pageSize: "20",
    });
    const outRes = await listAuditLogsForAdmin(outOfRange.filter);
    expect(outRes.rows).toEqual([]);
    expect(outRes.total).toBe(2);
    expect(outRes.totalPages).toBe(1);
    expect(outRes.page).toBe(99);
  });
});
