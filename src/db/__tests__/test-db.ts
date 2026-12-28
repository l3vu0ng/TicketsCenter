import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { db, type Database } from "../index";

let probePromise: Promise<boolean> | null = null;

/**
 * Probes DATABASE_URL with a fast ~1s timeout.
 * Returns true if PostgreSQL is reachable; false otherwise so integration tests
 * can skip cleanly on machines without a local Postgres instance while running
 * in full in CI or whenever DATABASE_URL is active.
 */
export function isTestDbReady(): Promise<boolean> {
  if (probePromise) return probePromise;

  const connectionString =
    process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/ticketscenter";

  probePromise = (async () => {
    const probeClient = postgres(connectionString, {
      max: 1,
      connect_timeout: 1,
      idle_timeout: 2,
      prepare: false,
    });
    try {
      await probeClient`SELECT 1`;
      return true;
    } catch {
      return false;
    } finally {
      await probeClient.end({ timeout: 1 }).catch(() => undefined);
    }
  })();

  return probePromise;
}

export function getTestDb(): Database {
  return db;
}

export async function withTestDbCleanup(
  cleanupFn: (database: Database) => Promise<void>,
): Promise<void> {
  if (!(await isTestDbReady())) return;
  await cleanupFn(db);
}

export function uniqueTestSuffix(): string {
  return randomUUID().slice(0, 8);
}

export function makeTestEmail(prefix = "it"): string {
  return `${prefix}-${uniqueTestSuffix()}@test.ticketscenter.local`;
}

export function makeTestUsername(prefix = "it"): string {
  return `${prefix}_${uniqueTestSuffix()}`;
}
