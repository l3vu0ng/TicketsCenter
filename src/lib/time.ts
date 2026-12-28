export const VN_TIMEZONE = "Asia/Ho_Chi_Minh";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function toDate(date: Date | string): Date {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value: ${String(date)}`);
  }
  return d;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getVnParts(date: Date) {
  // Asia/Ho_Chi_Minh is fixed UTC+7 with no DST
  const shifted = new Date(date.getTime() + VN_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

/**
 * Formats a UTC Date or ISO string in Asia/Ho_Chi_Minh (UTC+7) as "HH:mm DD/MM/YYYY".
 */
export function formatVnDateTime(date: Date | string): string {
  const p = getVnParts(toDate(date));
  return `${pad2(p.hour)}:${pad2(p.minute)} ${pad2(p.day)}/${pad2(p.month)}/${p.year}`;
}

/**
 * Formats a UTC Date or ISO string in Asia/Ho_Chi_Minh (UTC+7) as "DD/MM/YYYY".
 */
export function formatVnDate(date: Date | string): string {
  const p = getVnParts(toDate(date));
  return `${pad2(p.day)}/${pad2(p.month)}/${p.year}`;
}

/**
 * Parses a Vietnam local datetime string (e.g. "2026-12-30T19:00" from <input type="datetime-local">)
 * into a UTC Date.
 */
export function parseVnLocalToUtc(localStr: string): Date {
  const trimmed = localStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid VN local datetime string: ${localStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - VN_OFFSET_MS;
  const result = new Date(utcMs);
  if (Number.isNaN(result.getTime())) {
    throw new Error(`Invalid VN local datetime value: ${localStr}`);
  }
  const parts = getVnParts(result);
  if (
    parts.year !== year ||
    parts.month !== month ||
    parts.day !== day ||
    parts.hour !== hour ||
    parts.minute !== minute ||
    parts.second !== second
  ) {
    throw new Error(`Invalid VN local datetime value: ${localStr}`);
  }
  return result;
}

/**
 * Converts a UTC Date into a "YYYY-MM-DDTHH:mm" string in Asia/Ho_Chi_Minh (UTC+7)
 * suitable for <input type="datetime-local">.
 */
export function toVnDatetimeLocal(date: Date): string {
  const p = getVnParts(toDate(date));
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}
