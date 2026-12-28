const FORMULA_LEADERS = new Set(["=", "+", "-", "@", "＝", "＋", "－", "＠"]);

/**
 * Neutralizes spreadsheet formula injection (SPEC §3.11) by prefixing a literal tab
 * whenever the first non-blank character is a formula trigger or leading control char exists.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  if (raw.includes("\0")) {
    throw new Error("CSV cell cannot contain NUL bytes");
  }

  let needsTab = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    const code = ch.charCodeAt(0);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      needsTab = true;
      break;
    }
    if (ch === " " || ch === "\u00a0") continue;
    if (FORMULA_LEADERS.has(ch)) {
      needsTab = true;
    }
    break;
  }

  const safe = needsTab ? `\t${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildSafeCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
