/**
 * Safe redirect path and checkout URL validation helpers.
 * Prevents open-redirect attacks (including protocol-relative //, /\ backslash,
 * ASCII control characters, and unsafe URI schemes like javascript: or data:).
 */

const ASCII_CONTROL_RE = /[\u0000-\u001f\u007f]/;

export function sanitizeRedirectPath(
  raw: string | null | undefined,
  fallback = "/",
): string {
  if (!raw || ASCII_CONTROL_RE.test(raw)) {
    return fallback;
  }
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\")
  ) {
    return fallback;
  }
  return trimmed;
}

export function isSafeCheckoutRedirectUrl(
  raw: string,
  currentOrigin?: string,
): boolean {
  if (!raw || ASCII_CONTROL_RE.test(raw)) {
    return false;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }

  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.startsWith("/\\");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol === "https:") {
    return true;
  }

  if (parsed.protocol === "http:") {
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      return true;
    }
    if (currentOrigin) {
      try {
        return parsed.origin === new URL(currentOrigin).origin;
      } catch {
        return false;
      }
    }
  }

  return false;
}
