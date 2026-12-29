import { and, asc, desc, eq, gte, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";
import {
  type AuditLogFilter,
  type AuditPageSize,
  escapeIlikePattern,
  sanitizeAuditMetadata,
} from "./validators";

export interface AuditLogAdminRow {
  id: number;
  createdAt: Date;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorUsername: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
}

export interface AuditLogsPageResult {
  rows: AuditLogAdminRow[];
  total: number;
  page: number;
  pageSize: AuditPageSize;
  totalPages: number;
  availableActions: string[];
  availableEntityTypes: string[];
}

export async function listAuditLogsForAdmin(
  filter: AuditLogFilter,
): Promise<AuditLogsPageResult> {
  const conditions: SQL[] = [
    gte(auditLogs.createdAt, filter.fromUtc),
    lt(auditLogs.createdAt, filter.toUtc),
  ];

  if (filter.action) {
    conditions.push(eq(auditLogs.action, filter.action));
  }

  if (filter.entityType) {
    conditions.push(eq(auditLogs.entityType, filter.entityType));
  }

  if (filter.entityId) {
    conditions.push(eq(auditLogs.entityId, filter.entityId));
  }

  if (filter.actorSearch) {
    const pattern = `%${escapeIlikePattern(filter.actorSearch)}%`;
    const actorClause = or(
      sql`${users.name} ILIKE ${pattern} ESCAPE '\\'`,
      sql`${users.email} ILIKE ${pattern} ESCAPE '\\'`,
      sql`${users.username} ILIKE ${pattern} ESCAPE '\\'`,
    );
    if (actorClause) {
      conditions.push(actorClause);
    }
  }

  const whereClause = and(...conditions);

  const countQuery = filter.actorSearch
    ? db
        .select({ total: sql<number>`count(*)::int` })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorId, users.id))
        .where(whereClause)
    : db
        .select({ total: sql<number>`count(*)::int` })
        .from(auditLogs)
        .where(whereClause);

  const [countRows, actionFacetRows, entityTypeFacetRows] = await Promise.all([
    countQuery,
    db
      .selectDistinct({ action: auditLogs.action })
      .from(auditLogs)
      .orderBy(asc(auditLogs.action)),
    db
      .selectDistinct({ entityType: auditLogs.entityType })
      .from(auditLogs)
      .orderBy(asc(auditLogs.entityType)),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));
  const offset = (filter.page - 1) * filter.pageSize;

  const availableActions = actionFacetRows.map((row) => row.action);
  const availableEntityTypes = entityTypeFacetRows.map((row) => row.entityType);

  if (total === 0 || offset >= total) {
    return {
      rows: [],
      total,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages,
      availableActions,
      availableEntityTypes,
    };
  }

  const rows = await db
    .select({
      id: auditLogs.id,
      createdAt: auditLogs.createdAt,
      actorId: auditLogs.actorId,
      actorName: users.name,
      actorEmail: users.email,
      actorUsername: users.username,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      metadata: auditLogs.metadata,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.actorId, users.id))
    .where(whereClause)
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(filter.pageSize)
    .offset(offset);

  return {
    rows: rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      actorId: row.actorId,
      actorName: row.actorName,
      actorEmail: row.actorEmail,
      actorUsername: row.actorUsername,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      metadata: sanitizeAuditMetadata(row.metadata),
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    totalPages,
    availableActions,
    availableEntityTypes,
  };
}
