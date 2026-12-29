import { describe, expect, it } from "vitest";
import {
  AUDIT_PAGE_SIZES,
  buildAuditQueryString,
  escapeIlikePattern,
  MAX_METADATA_ARRAY_LEN,
  MAX_METADATA_DEPTH,
  MAX_METADATA_STRING_LEN,
  parseAuditLogFilterParams,
  sanitizeAuditMetadata,
  SENSITIVE_KEY_PATTERN,
} from "../validators";

describe("audit validators & pure helpers", () => {
  describe("SENSITIVE_KEY_PATTERN & sanitizeAuditMetadata", () => {
    it("returns null for null or non-plain objects", () => {
      expect(sanitizeAuditMetadata(null)).toBeNull();
      expect(sanitizeAuditMetadata(undefined as unknown as Record<string, unknown>)).toBeNull();
      expect(sanitizeAuditMetadata([] as unknown as Record<string, unknown>)).toBeNull();
      expect(sanitizeAuditMetadata("secret" as unknown as Record<string, unknown>)).toBeNull();
      expect(sanitizeAuditMetadata(new Date() as unknown as Record<string, unknown>)).toBeNull();
    });

    it("strips sensitive keys at top-level, nested objects, and inside arrays", () => {
      const input: Record<string, unknown> = {
        eventId: "11111111-1111-4111-8111-111111111111",
        amount: 150_000,
        status: "PAID",
        bankAccountMasked: "****1234",
        password: "super-secret-password",
        clientSecret: "sec_123",
        accessToken: "tok_abc",
        authorization: "Bearer xyz",
        cookie: "session=abc",
        qrContent: "TC1.PAYLOAD.SIG",
        apiKey: "ak_123",
        api_key: "ak_456",
        "api-key": "ak_789",
        "x-api-key": "ak_000",
        checksum: "deadbeef",
        signature: "hmac_sig",
        bankAccountNumber: "0123456789",
        bank_account_number: "9876543210",
        "bank-account-number": "1111222233",
        privateKey: "-----BEGIN PRIVATE KEY-----",
        private_key: "pk_raw",
        "private-key": "pk_dash",
        nested: {
          safeKey: "ok",
          password: "nested-password",
          authHeader: "Basic abc",
          deep: {
            token: "deep-token",
            kept: 42,
          },
        },
        items: [
          {
            ticketCode: "TC-001",
            qrPayload: "SENSITIVE_QR",
            secretCode: "NOPE",
          },
          "plain-item",
          123,
        ],
      };

      expect(SENSITIVE_KEY_PATTERN.test("qrContent")).toBe(true);
      expect(SENSITIVE_KEY_PATTERN.test("api-key")).toBe(true);
      expect(SENSITIVE_KEY_PATTERN.test("x-api-key")).toBe(true);
      expect(SENSITIVE_KEY_PATTERN.test("private-key")).toBe(true);
      expect(SENSITIVE_KEY_PATTERN.test("bank-account-number")).toBe(true);
      expect(SENSITIVE_KEY_PATTERN.test("bankAccountMasked")).toBe(false);

      const sanitized = sanitizeAuditMetadata(input);
      expect(sanitized).toEqual({
        eventId: "11111111-1111-4111-8111-111111111111",
        amount: 150_000,
        status: "PAID",
        bankAccountMasked: "****1234",
        nested: {
          safeKey: "ok",
          deep: {
            kept: 42,
          },
        },
        items: [
          {
            ticketCode: "TC-001",
          },
          "plain-item",
          123,
        ],
      });
    });

    it("returns null if all top-level keys are stripped or dropped", () => {
      expect(
        sanitizeAuditMetadata({
          password: "pw",
          token: "tok",
          secret: "sec",
          nothing: undefined,
          fn: () => "ignored",
          sym: Symbol("x"),
        }),
      ).toBeNull();
      expect(sanitizeAuditMetadata({})).toBeNull();
    });

    it("preserves finite numbers, booleans, null, and converts Date to ISO string while dropping non-finite/undefined/functions", () => {
      const stamp = new Date("2026-12-29T04:00:00.000Z");
      const sanitized = sanitizeAuditMetadata({
        ok: true,
        failed: false,
        empty: null,
        zero: 0,
        ratio: 12.5,
        timestamp: stamp,
        nanVal: Number.NaN,
        infVal: Number.POSITIVE_INFINITY,
        undef: undefined,
        fn: () => 1,
      });

      expect(sanitized).toEqual({
        ok: true,
        failed: false,
        empty: null,
        zero: 0,
        ratio: 12.5,
        timestamp: "2026-12-29T04:00:00.000Z",
      });
    });

    it("truncates strings longer than MAX_METADATA_STRING_LEN with ellipsis", () => {
      const longStr = "a".repeat(MAX_METADATA_STRING_LEN + 20);
      const exactStr = "b".repeat(MAX_METADATA_STRING_LEN);
      const sanitized = sanitizeAuditMetadata({ longStr, exactStr });

      expect(sanitized).toEqual({
        longStr: `${"a".repeat(MAX_METADATA_STRING_LEN)}…`,
        exactStr,
      });
    });

    it("enforces MAX_METADATA_ARRAY_LEN and MAX_METADATA_DEPTH", () => {
      const longArray = Array.from({ length: MAX_METADATA_ARRAY_LEN + 10 }, (_, idx) => idx);
      let deepObj: Record<string, unknown> = { leaf: "too-deep" };
      for (let i = 0; i < MAX_METADATA_DEPTH + 3; i++) {
        deepObj = { [`lvl${i}`]: deepObj };
      }

      const sanitized = sanitizeAuditMetadata({ longArray, deepObj });
      expect(sanitized).not.toBeNull();
      expect((sanitized?.longArray as number[]).length).toBe(MAX_METADATA_ARRAY_LEN);
      expect((sanitized?.longArray as number[])[0]).toBe(0);
      expect((sanitized?.longArray as number[])[MAX_METADATA_ARRAY_LEN - 1]).toBe(
        MAX_METADATA_ARRAY_LEN - 1,
      );

      let cursor: unknown = sanitized?.deepObj;
      let sawSentinel = false;
      for (let i = 0; i <= MAX_METADATA_DEPTH + 3; i++) {
        if (cursor === "[...]") {
          sawSentinel = true;
          break;
        }
        if (cursor && typeof cursor === "object") {
          const vals = Object.values(cursor as Record<string, unknown>);
          cursor = vals[0];
        } else {
          break;
        }
      }
      expect(sawSentinel).toBe(true);
    });
  });

  describe("escapeIlikePattern", () => {
    it("escapes backslash, percent, and underscore for safe Postgres ILIKE", () => {
      expect(escapeIlikePattern("100%_test\\name")).toBe("100\\%\\_test\\\\name");
      expect(escapeIlikePattern("admin@ticketscenter.vn")).toBe("admin@ticketscenter.vn");
    });
  });

  describe("parseAuditLogFilterParams", () => {
    const fixedNow = new Date("2026-12-29T05:00:00.000Z"); // 2026-12-29 12:00 VN
    const validUuid = "550e8400-e29b-41d4-a716-446655440000";

    it("defaults to 30-day VN range, page 1, pageSize 20, and null optional filters", () => {
      const { filter, validationError } = parseAuditLogFilterParams({}, fixedNow);
      expect(validationError).toBeNull();
      expect(filter.fromDate).toBe("2026-11-30");
      expect(filter.toDate).toBe("2026-12-29");
      expect(filter.fromUtc.toISOString()).toBe("2026-11-29T17:00:00.000Z");
      expect(filter.toUtc.toISOString()).toBe("2026-12-29T17:00:00.000Z");
      expect(filter.action).toBeNull();
      expect(filter.entityType).toBeNull();
      expect(filter.actorSearch).toBeNull();
      expect(filter.entityId).toBeNull();
      expect(filter.page).toBe(1);
      expect(filter.pageSize).toBe(20);
      expect(AUDIT_PAGE_SIZES).toEqual([20, 50, 100]);
    });

    it("parses valid explicit filter params including array params and truncation bounds", () => {
      const { filter, validationError } = parseAuditLogFilterParams(
        {
          from: ["2026-12-01", "ignored"],
          to: "2026-12-15",
          action: `  ${"X".repeat(120)}  `,
          entityType: "  SETTLEMENT  ",
          actor: `  ${"a".repeat(150)}  `,
          entityId: `  ${validUuid}  `,
          page: "3",
          pageSize: "50",
        },
        fixedNow,
      );

      expect(validationError).toBeNull();
      expect(filter.fromDate).toBe("2026-12-01");
      expect(filter.toDate).toBe("2026-12-15");
      expect(filter.action).toHaveLength(80);
      expect(filter.entityType).toBe("SETTLEMENT");
      expect(filter.actorSearch).toHaveLength(100);
      expect(filter.entityId).toBe(validUuid);
      expect(filter.page).toBe(3);
      expect(filter.pageSize).toBe(50);
    });

    it("falls back safely to default 30-day VN range when date range is invalid", () => {
      const { filter, validationError } = parseAuditLogFilterParams(
        { from: "2026-12-20", to: "2026-12-10" },
        fixedNow,
      );

      expect(validationError).toBeTruthy();
      expect(filter.fromDate).toBe("2026-11-30");
      expect(filter.toDate).toBe("2026-12-29");
    });

    it("clears invalid entityId UUID and populates validationError", () => {
      const { filter, validationError } = parseAuditLogFilterParams(
        { entityId: "not-a-uuid" },
        fixedNow,
      );

      expect(filter.entityId).toBeNull();
      expect(validationError).toContain("UUID");
    });

    it("whitelists pageSize to 20 | 50 | 100 and defaults invalid values to 20", () => {
      expect(parseAuditLogFilterParams({ pageSize: "100" }, fixedNow).filter.pageSize).toBe(100);
      expect(parseAuditLogFilterParams({ pageSize: "50" }, fixedNow).filter.pageSize).toBe(50);
      expect(parseAuditLogFilterParams({ pageSize: "20" }, fixedNow).filter.pageSize).toBe(20);
      expect(parseAuditLogFilterParams({ pageSize: "999" }, fixedNow).filter.pageSize).toBe(20);
      expect(parseAuditLogFilterParams({ pageSize: "abc" }, fixedNow).filter.pageSize).toBe(20);
    });
  });

  describe("buildAuditQueryString", () => {
    it("omits empty filters, default page 1, and default pageSize 20", () => {
      expect(
        buildAuditQueryString({
          from: "2026-12-01",
          to: "2026-12-29",
          action: null,
          entityType: "",
          actor: "  ",
          entityId: null,
          page: 1,
          pageSize: 20,
        }),
      ).toBe("from=2026-12-01&to=2026-12-29");
    });

    it("includes non-default pagination and active filters", () => {
      const qs = buildAuditQueryString({
        from: "2026-12-01",
        to: "2026-12-29",
        action: "SETTLEMENT_CONFIRMED",
        entityType: "SETTLEMENT",
        actor: "admin@ticketscenter.vn",
        entityId: "550e8400-e29b-41d4-a716-446655440000",
        page: 2,
        pageSize: 50,
      });

      const params = new URLSearchParams(qs);
      expect(params.get("from")).toBe("2026-12-01");
      expect(params.get("to")).toBe("2026-12-29");
      expect(params.get("action")).toBe("SETTLEMENT_CONFIRMED");
      expect(params.get("entityType")).toBe("SETTLEMENT");
      expect(params.get("actor")).toBe("admin@ticketscenter.vn");
      expect(params.get("entityId")).toBe("550e8400-e29b-41d4-a716-446655440000");
      expect(params.get("page")).toBe("2");
      expect(params.get("pageSize")).toBe("50");
    });
  });
});
