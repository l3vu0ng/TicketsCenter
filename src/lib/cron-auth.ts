import { createHash, timingSafeEqual } from "node:crypto";

function sha256Digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Constant-time comparison of an HTTP Authorization header against `Bearer <expectedSecret>`.
 * Hashes both sides with SHA-256 before `timingSafeEqual` to avoid secret-length timing leaks.
 */
export function isValidCronAuthorization(
  authHeader: string | null,
  expectedSecret: string,
): boolean {
  if (!authHeader || !expectedSecret) {
    return false;
  }
  const actual = sha256Digest(authHeader);
  const expected = sha256Digest(`Bearer ${expectedSecret}`);
  return timingSafeEqual(actual, expected);
}
