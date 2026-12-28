import { describe, expect, it } from "vitest";
import { isValidCronAuthorization } from "../cron-auth";

describe("isValidCronAuthorization", () => {
  it("accepts exact Bearer token match", () => {
    expect(isValidCronAuthorization("Bearer super-secret-token", "super-secret-token")).toBe(true);
  });

  it("rejects missing, empty, wrong scheme, wrong length, and mismatched secrets", () => {
    expect(isValidCronAuthorization(null, "super-secret-token")).toBe(false);
    expect(isValidCronAuthorization("", "super-secret-token")).toBe(false);
    expect(isValidCronAuthorization("Bearer ", "")).toBe(false);
    expect(isValidCronAuthorization("Bearer super-secret-token", "")).toBe(false);
    expect(isValidCronAuthorization("Basic super-secret-token", "super-secret-token")).toBe(false);
    expect(isValidCronAuthorization("Bearer short", "super-secret-token")).toBe(false);
    expect(isValidCronAuthorization("Bearer super-secret-token!", "super-secret-token")).toBe(false);
    expect(isValidCronAuthorization("Bearer  super-secret-token", "super-secret-token")).toBe(false);
  });
});
