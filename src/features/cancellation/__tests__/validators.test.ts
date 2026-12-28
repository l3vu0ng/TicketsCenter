import { describe, expect, it } from "vitest";
import {
  adminDirectCancelSchema,
  approveCancellationSchema,
  parseCancellationStatusFilter,
  rejectCancellationSchema,
  submitCancellationRequestSchema,
} from "../validators";

const VALID_ORG_ID = "11111111-1111-4111-8111-111111111111";
const VALID_EVENT_ID = "22222222-2222-4222-8222-222222222222";

describe("cancellation validators", () => {
  describe("submitCancellationRequestSchema", () => {
    it("accepts reason at exact lower (10) and upper (500) bounds and trims whitespace", () => {
      const min = submitCancellationRequestSchema.safeParse({
        orgId: VALID_ORG_ID,
        eventId: VALID_EVENT_ID,
        reason: `  ${"a".repeat(10)}  `,
      });
      expect(min.success).toBe(true);
      if (min.success) {
        expect(min.data.reason).toBe("a".repeat(10));
      }

      const max = submitCancellationRequestSchema.safeParse({
        orgId: VALID_ORG_ID,
        eventId: VALID_EVENT_ID,
        reason: "b".repeat(500),
      });
      expect(max.success).toBe(true);
    });

    it("rejects reason length 9 and 501 (including after trimming)", () => {
      const tooShort = submitCancellationRequestSchema.safeParse({
        orgId: VALID_ORG_ID,
        eventId: VALID_EVENT_ID,
        reason: "123456789",
      });
      expect(tooShort.success).toBe(false);

      const paddedTooShort = submitCancellationRequestSchema.safeParse({
        orgId: VALID_ORG_ID,
        eventId: VALID_EVENT_ID,
        reason: "   123456789   ",
      });
      expect(paddedTooShort.success).toBe(false);

      const tooLong = submitCancellationRequestSchema.safeParse({
        orgId: VALID_ORG_ID,
        eventId: VALID_EVENT_ID,
        reason: "x".repeat(501),
      });
      expect(tooLong.success).toBe(false);
    });

    it("rejects invalid orgId or eventId UUIDs", () => {
      expect(
        submitCancellationRequestSchema.safeParse({
          orgId: "not-a-uuid",
          eventId: VALID_EVENT_ID,
          reason: "Lý do hủy sự kiện hợp lệ",
        }).success,
      ).toBe(false);

      expect(
        submitCancellationRequestSchema.safeParse({
          orgId: VALID_ORG_ID,
          eventId: "bad-event-id",
          reason: "Lý do hủy sự kiện hợp lệ",
        }).success,
      ).toBe(false);
    });
  });

  describe("approveCancellationSchema", () => {
    it("accepts missing, blank, and <= 1000 char adminNote", () => {
      const omitted = approveCancellationSchema.safeParse({ eventId: VALID_EVENT_ID });
      expect(omitted.success).toBe(true);
      if (omitted.success) {
        expect(omitted.data.adminNote).toBeUndefined();
      }

      const blank = approveCancellationSchema.safeParse({
        eventId: VALID_EVENT_ID,
        adminNote: "   ",
      });
      expect(blank.success).toBe(true);
      if (blank.success) {
        expect(blank.data.adminNote).toBeUndefined();
      }

      const maxNote = approveCancellationSchema.safeParse({
        eventId: VALID_EVENT_ID,
        adminNote: `  ${"n".repeat(1000)}  `,
      });
      expect(maxNote.success).toBe(true);
      if (maxNote.success) {
        expect(maxNote.data.adminNote).toBe("n".repeat(1000));
      }
    });

    it("rejects adminNote > 1000 chars and invalid eventId", () => {
      expect(
        approveCancellationSchema.safeParse({
          eventId: VALID_EVENT_ID,
          adminNote: "n".repeat(1001),
        }).success,
      ).toBe(false);

      expect(
        approveCancellationSchema.safeParse({
          eventId: "invalid-uuid",
        }).success,
      ).toBe(false);
    });
  });

  describe("rejectCancellationSchema", () => {
    it("enforces rejectionReason length 10..500 and valid eventId", () => {
      expect(
        rejectCancellationSchema.safeParse({
          eventId: VALID_EVENT_ID,
          rejectionReason: "a".repeat(9),
        }).success,
      ).toBe(false);

      expect(
        rejectCancellationSchema.safeParse({
          eventId: VALID_EVENT_ID,
          rejectionReason: "a".repeat(10),
        }).success,
      ).toBe(true);

      expect(
        rejectCancellationSchema.safeParse({
          eventId: VALID_EVENT_ID,
          rejectionReason: "a".repeat(500),
        }).success,
      ).toBe(true);

      expect(
        rejectCancellationSchema.safeParse({
          eventId: VALID_EVENT_ID,
          rejectionReason: "a".repeat(501),
        }).success,
      ).toBe(false);

      expect(
        rejectCancellationSchema.safeParse({
          eventId: "bad-id",
          rejectionReason: "Lý do từ chối hợp lệ cho yêu cầu hủy",
        }).success,
      ).toBe(false);
    });
  });

  describe("adminDirectCancelSchema", () => {
    it("validates eventId, reason 10..500, and optional adminNote <= 1000", () => {
      const ok = adminDirectCancelSchema.safeParse({
        eventId: VALID_EVENT_ID,
        reason: "  Sự cố an toàn sân khấu không thể khắc phục  ",
        adminNote: "  Đã liên hệ ban tổ chức  ",
      });
      expect(ok.success).toBe(true);
      if (ok.success) {
        expect(ok.data.reason).toBe("Sự cố an toàn sân khấu không thể khắc phục");
        expect(ok.data.adminNote).toBe("Đã liên hệ ban tổ chức");
      }

      expect(
        adminDirectCancelSchema.safeParse({
          eventId: VALID_EVENT_ID,
          reason: "Quá ngắn",
        }).success,
      ).toBe(false);

      expect(
        adminDirectCancelSchema.safeParse({
          eventId: VALID_EVENT_ID,
          reason: "r".repeat(501),
        }).success,
      ).toBe(false);

      expect(
        adminDirectCancelSchema.safeParse({
          eventId: VALID_EVENT_ID,
          reason: "Lý do hủy trực tiếp hợp lệ",
          adminNote: "m".repeat(1001),
        }).success,
      ).toBe(false);

      expect(
        adminDirectCancelSchema.safeParse({
          eventId: "invalid-id",
          reason: "Lý do hủy trực tiếp hợp lệ",
        }).success,
      ).toBe(false);
    });
  });

  describe("parseCancellationStatusFilter", () => {
    it("parses valid statuses case-insensitively and defaults unknown/empty to PENDING", () => {
      expect(parseCancellationStatusFilter("pending")).toBe("PENDING");
      expect(parseCancellationStatusFilter("APPROVED")).toBe("APPROVED");
      expect(parseCancellationStatusFilter("rejected")).toBe("REJECTED");
      expect(parseCancellationStatusFilter("all")).toBe("ALL");
      expect(parseCancellationStatusFilter("UNKNOWN")).toBe("PENDING");
      expect(parseCancellationStatusFilter(undefined)).toBe("PENDING");
      expect(parseCancellationStatusFilter(["REJECTED", "ALL"])).toBe("REJECTED");
    });
  });
});
