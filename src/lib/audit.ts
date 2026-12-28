import type { Database } from "@/db";
import { auditLogs } from "@/db/schema";

export interface AuditLogInput {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
}

type DbInsertable = Pick<Database, "insert">;

export async function appendAuditLog(tx: DbInsertable, input: AuditLogInput): Promise<void> {
  await tx.insert(auditLogs).values({
    actorId: input.actorId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    metadata: input.metadata ?? null,
  });
}
