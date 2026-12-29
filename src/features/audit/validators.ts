import { uuidSchema } from "@/features/finance/validators";
import { parsePageParam } from "@/features/purchase/buyer-queries";
import {
  getDefaultVnDateRange,
  parseVnDateRange,
  ReportValidationError,
} from "@/features/report/validators";

import {
  AUDIT_PAGE_SIZES,
  type AuditPageSize,
  buildAuditQueryString,
  DEFAULT_AUDIT_PAGE_SIZE,
} from "./query-string";

export { AUDIT_PAGE_SIZES, type AuditPageSize, buildAuditQueryString, DEFAULT_AUDIT_PAGE_SIZE };
export const MAX_METADATA_STRING_LEN = 240;
export const MAX_METADATA_DEPTH = 5;
export const MAX_METADATA_ARRAY_LEN = 25;

export const MAX_ACTION_FILTER_LEN = 80;
export const MAX_ENTITY_TYPE_FILTER_LEN = 80;
export const MAX_ACTOR_SEARCH_LEN = 100;

export const SENSITIVE_KEY_PATTERN =
  /password|secret|token|cookie|auth|qr|signature|checksum|apikey|api_key|bankaccountnumber|bank_account_number|privatekey|private_key/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sanitizeValue(value: unknown, depth: number): { keep: boolean; value: unknown } {
  if (value === null) {
    return { keep: true, value: null };
  }

  const valueType = typeof value;
  if (valueType === "boolean") {
    return { keep: true, value };
  }

  if (valueType === "number") {
    return Number.isFinite(value as number)
      ? { keep: true, value }
      : { keep: false, value: undefined };
  }

  if (valueType === "string") {
    const str = value as string;
    return {
      keep: true,
      value:
        str.length > MAX_METADATA_STRING_LEN
          ? `${str.slice(0, MAX_METADATA_STRING_LEN)}…`
          : str,
    };
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? { keep: false, value: undefined }
      : { keep: true, value: value.toISOString() };
  }

  if (Array.isArray(value)) {
    if (depth >= MAX_METADATA_DEPTH) {
      return { keep: true, value: "[...]" };
    }
    const items: unknown[] = [];
    const slice = value.slice(0, MAX_METADATA_ARRAY_LEN);
    for (const item of slice) {
      const sanitized = sanitizeValue(item, depth + 1);
      if (sanitized.keep) {
        items.push(sanitized.value);
      }
    }
    return { keep: true, value: items };
  }

  if (isPlainObject(value)) {
    if (depth >= MAX_METADATA_DEPTH) {
      return { keep: true, value: "[...]" };
    }
    const result: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }
      const sanitized = sanitizeValue(entryValue, depth + 1);
      if (sanitized.keep) {
        result[key] = sanitized.value;
      }
    }
    return { keep: true, value: result };
  }

  return { keep: false, value: undefined };
}

/**
 * Recursively strips sensitive keys, enforces max nesting depth, array length,
 * and string length on audit log metadata before displaying to admins.
 */
export function sanitizeAuditMetadata(
  raw: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!isPlainObject(raw)) {
    return null;
  }

  const sanitized = sanitizeValue(raw, 0);
  if (!sanitized.keep || !isPlainObject(sanitized.value)) {
    return null;
  }

  return Object.keys(sanitized.value).length > 0 ? sanitized.value : null;
}

/**
 * Escapes PostgreSQL LIKE/ILIKE wildcard characters (\, %, _) for ESCAPE '\'.
 */
export function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

export interface AuditLogFilter {
  fromDate: string;
  toDate: string;
  fromUtc: Date;
  toUtc: Date;
  action: string | null;
  entityType: string | null;
  actorSearch: string | null;
  entityId: string | null;
  page: number;
  pageSize: AuditPageSize;
}

export interface RawAuditLogFilterParams {
  from?: string | string[];
  to?: string | string[];
  action?: string | string[];
  entityType?: string | string[];
  actor?: string | string[];
  entityId?: string | string[];
  page?: string | string[];
  pageSize?: string | string[];
}

function firstParam(value?: string | string[]): string | undefined {
  const candidate = Array.isArray(value) ? value[0] : value;
  const trimmed = candidate?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeOptionalText(raw: string | string[] | undefined, maxLen: number): string | null {
  const value = firstParam(raw);
  if (!value) return null;
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function parseAuditPageSize(raw?: string | string[]): AuditPageSize {
  const value = firstParam(raw);
  if (!value) return DEFAULT_AUDIT_PAGE_SIZE;
  const parsed = Number(value);
  if (AUDIT_PAGE_SIZES.includes(parsed as AuditPageSize)) {
    return parsed as AuditPageSize;
  }
  return DEFAULT_AUDIT_PAGE_SIZE;
}

export function parseAuditLogFilterParams(
  raw: RawAuditLogFilterParams,
  now = new Date(),
): { filter: AuditLogFilter; validationError: string | null } {
  const errors: string[] = [];

  let range;
  try {
    range = parseVnDateRange(firstParam(raw.from), firstParam(raw.to), now);
  } catch (err) {
    if (err instanceof ReportValidationError) {
      errors.push(err.message);
      range = getDefaultVnDateRange(now);
    } else {
      throw err;
    }
  }

  let entityId: string | null = null;
  const rawEntityId = firstParam(raw.entityId);
  if (rawEntityId) {
    const parsedUuid = uuidSchema.safeParse(rawEntityId);
    if (parsedUuid.success) {
      entityId = parsedUuid.data;
    } else {
      errors.push("Mã đối tượng (entityId) phải đúng định dạng UUID.");
    }
  }

  const filter: AuditLogFilter = {
    fromDate: range.fromDate,
    toDate: range.toDate,
    fromUtc: range.fromUtc,
    toUtc: range.toUtc,
    action: normalizeOptionalText(raw.action, MAX_ACTION_FILTER_LEN),
    entityType: normalizeOptionalText(raw.entityType, MAX_ENTITY_TYPE_FILTER_LEN),
    actorSearch: normalizeOptionalText(raw.actor, MAX_ACTOR_SEARCH_LEN),
    entityId,
    page: parsePageParam(raw.page),
    pageSize: parseAuditPageSize(raw.pageSize),
  };

  return {
    filter,
    validationError: errors.length > 0 ? errors.join(" ") : null,
  };
}
