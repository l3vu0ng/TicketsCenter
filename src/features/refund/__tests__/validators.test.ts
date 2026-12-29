import { describe, expect, it } from "vitest";
import { SimulatedRefundGateway } from "../gateway";
import {
  approveRefundSchema,
  createRefundRequestSchema,
  normalizeAdminRefundPageSize,
  parseRefundPurposeFilter,
  parseRefundStatusFilter,
  rejectRefundSchema,
  retryRefundTransferSchema,
} from "../validators";

const UUIDS = [
  "11111111-1111-4111-8111-111111111101",
  "11111111-1111-4111-8111-111111111102",
  "11111111-1111-4111-8111-111111111103",
  "11111111-1111-4111-8111-111111111104",
  "11111111-1111-4111-8111-111111111105",
  "11111111-1111-4111-8111-111111111106",
  "11111111-1111-4111-8111-111111111107",
  "11111111-1111-4111-8111-111111111108",
  "11111111-1111-4111-8111-111111111109",
];

const ORDER_ID = "22222222-2222-4222-8222-222222222201";
const REFUND_ID = "33333333-3333-4333-8333-333333333301";

describe("refund validators", () => {
  describe("createRefundRequestSchema", () => {
    it("accepts 1 unique ticketId and reason of exactly 10 chars", () => {
      const res = createRefundRequestSchema.safeParse({
        orderId: ORDER_ID,
        ticketIds: [UUIDS[0]],
        reason: "1234567890",
      });
      expect(res.success).toBe(true);
    });

    it("accepts 8 unique ticketIds and reason of exactly 500 chars", () => {
      const res = createRefundRequestSchema.safeParse({
        orderId: ORDER_ID,
        ticketIds: UUIDS.slice(0, 8),
        reason: "a".repeat(500),
      });
      expect(res.success).toBe(true);
    });

    it("rejects 0 ticketIds", () => {
      const res = createRefundRequestSchema.safeParse({
        orderId: ORDER_ID,
        ticketIds: [],
        reason: "Bận việc đột xuất không tham dự được",
      });
      expect(res.success).toBe(false);
    });

    it("rejects 9 ticketIds", () => {
      const res = createRefundRequestSchema.safeParse({
        orderId: ORDER_ID,
        ticketIds: UUIDS,
        reason: "Bận việc đột xuất không tham dự được",
      });
      expect(res.success).toBe(false);
    });

    it("rejects duplicate ticketIds", () => {
      const res = createRefundRequestSchema.safeParse({
        orderId: ORDER_ID,
        ticketIds: [UUIDS[0], UUIDS[0]],
        reason: "Bận việc đột xuất không tham dự được",
      });
      expect(res.success).toBe(false);
    });

    it("rejects invalid UUIDs", () => {
      expect(
        createRefundRequestSchema.safeParse({
          orderId: "not-a-uuid",
          ticketIds: [UUIDS[0]],
          reason: "Bận việc đột xuất không tham dự được",
        }).success,
      ).toBe(false);

      expect(
        createRefundRequestSchema.safeParse({
          orderId: ORDER_ID,
          ticketIds: ["not-a-uuid"],
          reason: "Bận việc đột xuất không tham dự được",
        }).success,
      ).toBe(false);
    });

    it("enforces trimmed reason length between 10 and 500 chars", () => {
      expect(
        createRefundRequestSchema.safeParse({
          orderId: ORDER_ID,
          ticketIds: [UUIDS[0]],
          reason: "123456789",
        }).success,
      ).toBe(false);

      expect(
        createRefundRequestSchema.safeParse({
          orderId: ORDER_ID,
          ticketIds: [UUIDS[0]],
          reason: "   123456789   ",
        }).success,
      ).toBe(false);

      expect(
        createRefundRequestSchema.safeParse({
          orderId: ORDER_ID,
          ticketIds: [UUIDS[0]],
          reason: "a".repeat(501),
        }).success,
      ).toBe(false);
    });
  });

  describe("rejectRefundSchema", () => {
    it("accepts rejectionReason of 1 and 1000 chars", () => {
      expect(
        rejectRefundSchema.safeParse({
          refundId: REFUND_ID,
          rejectionReason: "x",
        }).success,
      ).toBe(true);

      expect(
        rejectRefundSchema.safeParse({
          refundId: REFUND_ID,
          rejectionReason: "a".repeat(1000),
          adminNote: "Ghi chú nội bộ",
        }).success,
      ).toBe(true);
    });

    it("rejects empty, whitespace-only, or 1001-char rejectionReason", () => {
      expect(
        rejectRefundSchema.safeParse({
          refundId: REFUND_ID,
          rejectionReason: "",
        }).success,
      ).toBe(false);

      expect(
        rejectRefundSchema.safeParse({
          refundId: REFUND_ID,
          rejectionReason: "   \n\t  ",
        }).success,
      ).toBe(false);

      expect(
        rejectRefundSchema.safeParse({
          refundId: REFUND_ID,
          rejectionReason: "a".repeat(1001),
        }).success,
      ).toBe(false);
    });
  });

  describe("approveRefundSchema & retryRefundTransferSchema", () => {
    it("defaults simulateFailure to false and trims adminNote", () => {
      const a = approveRefundSchema.parse({
        refundId: REFUND_ID,
        adminNote: "  Đã xác minh  ",
      });
      expect(a.simulateFailure).toBe(false);
      expect(a.adminNote).toBe("Đã xác minh");

      const r = retryRefundTransferSchema.parse({
        refundId: REFUND_ID,
        simulateFailure: true,
      });
      expect(r.simulateFailure).toBe(true);
    });
  });

  describe("normalizeAdminRefundPageSize", () => {
    it("accepts only 20, 50, 100 and defaults to 20", () => {
      expect(normalizeAdminRefundPageSize(undefined)).toBe(20);
      expect(normalizeAdminRefundPageSize("")).toBe(20);
      expect(normalizeAdminRefundPageSize(6)).toBe(20);
      expect(normalizeAdminRefundPageSize("6")).toBe(20);
      expect(normalizeAdminRefundPageSize("10")).toBe(20);
      expect(normalizeAdminRefundPageSize("25")).toBe(20);
      expect(normalizeAdminRefundPageSize("200")).toBe(20);
      expect(normalizeAdminRefundPageSize("abc")).toBe(20);
      expect(normalizeAdminRefundPageSize(20)).toBe(20);
      expect(normalizeAdminRefundPageSize("20")).toBe(20);
      expect(normalizeAdminRefundPageSize(50)).toBe(50);
      expect(normalizeAdminRefundPageSize("50")).toBe(50);
      expect(normalizeAdminRefundPageSize(100)).toBe(100);
      expect(normalizeAdminRefundPageSize(["50", "100"])).toBe(50);
    });
  });

  describe("parseRefundStatusFilter & parseRefundPurposeFilter", () => {
    it("parses valid statuses and purposes case-insensitively", () => {
      expect(parseRefundStatusFilter("requested")).toBe("REQUESTED");
      expect(parseRefundStatusFilter("retryable")).toBe("RETRYABLE");
      expect(parseRefundStatusFilter("NEEDS_RECONCILIATION")).toBe("NEEDS_RECONCILIATION");
      expect(parseRefundStatusFilter("INVALID")).toBeUndefined();

      expect(parseRefundPurposeFilter("customer_refund")).toBe("CUSTOMER_REFUND");
      expect(parseRefundPurposeFilter("PAYMENT_COMPENSATION")).toBe("PAYMENT_COMPENSATION");
      expect(parseRefundPurposeFilter("OTHER")).toBeUndefined();
    });
  });

  describe("SimulatedRefundGateway", () => {
    it("returns deterministic SIM-REF-<8HEX>-A<attemptNo> on success", async () => {
      const r1 = await SimulatedRefundGateway.executeRefundTransfer({
        refundId: REFUND_ID,
        attemptNo: 1,
        amount: 250_000,
      });
      const r2 = await SimulatedRefundGateway.executeRefundTransfer({
        refundId: REFUND_ID,
        attemptNo: 1,
        amount: 250_000,
      });
      const r3 = await SimulatedRefundGateway.executeRefundTransfer({
        refundId: REFUND_ID,
        attemptNo: 2,
        amount: 250_000,
      });

      expect(r1.status).toBe("SUCCEEDED");
      if (r1.status === "SUCCEEDED" && r2.status === "SUCCEEDED" && r3.status === "SUCCEEDED") {
        expect(r1.providerReference).toMatch(/^SIM-REF-[0-9A-F]{8}-A1$/);
        expect(r2.providerReference).toBe(r1.providerReference);
        expect(r3.providerReference).toMatch(/^SIM-REF-[0-9A-F]{8}-A2$/);
      }
    });

    it("returns FAILED with Vietnamese message when simulateFailure is true", async () => {
      const res = await SimulatedRefundGateway.executeRefundTransfer({
        refundId: REFUND_ID,
        attemptNo: 1,
        amount: 250_000,
        simulateFailure: true,
      });
      expect(res).toEqual({
        status: "FAILED",
        failureReason: "Cổng hoàn tiền mô phỏng tạm thời từ chối giao dịch",
      });
    });
  });
});
