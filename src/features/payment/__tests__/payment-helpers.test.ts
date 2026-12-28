import { afterEach, describe, expect, it } from "vitest";
import {
  generateOrderCode,
  generateTicketCode,
} from "@/features/purchase/order-service";
import {
  generatePayosOrderCode,
  isNotFoundGatewayError,
  PaymentServiceError,
  verifyPayosWebhookPayload,
} from "../service";

describe("payment & order code helpers", () => {
  const originalEnv = {
    PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
    PAYOS_CLIENT_ID: process.env.PAYOS_CLIENT_ID,
    PAYOS_API_KEY: process.env.PAYOS_API_KEY,
    PAYOS_CHECKSUM_KEY: process.env.PAYOS_CHECKSUM_KEY,
  };

  afterEach(() => {
    if (originalEnv.PAYMENT_PROVIDER === undefined) {
      delete process.env.PAYMENT_PROVIDER;
    } else {
      process.env.PAYMENT_PROVIDER = originalEnv.PAYMENT_PROVIDER;
    }
    if (originalEnv.PAYOS_CLIENT_ID === undefined) {
      delete process.env.PAYOS_CLIENT_ID;
    } else {
      process.env.PAYOS_CLIENT_ID = originalEnv.PAYOS_CLIENT_ID;
    }
    if (originalEnv.PAYOS_API_KEY === undefined) {
      delete process.env.PAYOS_API_KEY;
    } else {
      process.env.PAYOS_API_KEY = originalEnv.PAYOS_API_KEY;
    }
    if (originalEnv.PAYOS_CHECKSUM_KEY === undefined) {
      delete process.env.PAYOS_CHECKSUM_KEY;
    } else {
      process.env.PAYOS_CHECKSUM_KEY = originalEnv.PAYOS_CHECKSUM_KEY;
    }
  });

  it("generates ORD- + 12 uppercase hex chars for order codes", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const code = generateOrderCode();
      expect(code).toMatch(/^ORD-[0-9A-F]{12}$/);
      codes.add(code);
    }
    expect(codes.size).toBe(20);
  });

  it("generates TC- + 12 uppercase hex chars for ticket codes", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const code = generateTicketCode();
      expect(code).toMatch(/^TC-[0-9A-F]{12}$/);
      codes.add(code);
    }
    expect(codes.size).toBe(20);
  });

  it("generates safe positive integers <= Number.MAX_SAFE_INTEGER for payOS orderCode", () => {
    for (let i = 0; i < 20; i += 1) {
      const orderCode = generatePayosOrderCode();
      expect(Number.isSafeInteger(orderCode)).toBe(true);
      expect(orderCode).toBeGreaterThan(0);
      expect(orderCode).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    }
  });

  it("rejects payOS webhook verification when PAYMENT_PROVIDER is not payos", async () => {
    process.env.PAYMENT_PROVIDER = "mock";
    await expect(
      verifyPayosWebhookPayload({
        code: "00",
        desc: "success",
        success: true,
        data: { orderCode: 123456, amount: 100_000 },
        signature: "fake-sig",
      }),
    ).rejects.toMatchObject({
      code: "PAYOS_DISABLED",
    });
  });

  it("rejects payOS webhook verification when signature is invalid", async () => {
    process.env.PAYMENT_PROVIDER = "payos";
    process.env.PAYOS_CLIENT_ID = "test-client-id";
    process.env.PAYOS_API_KEY = "test-api-key";
    process.env.PAYOS_CHECKSUM_KEY = "test-checksum-key-1234567890";

    let caught: unknown;
    try {
      await verifyPayosWebhookPayload({
        code: "00",
        desc: "success",
        success: true,
        data: {
          orderCode: 123456,
          amount: 100_000,
          description: "ORD-AABBCCDDEEFF",
          accountNumber: "123456789",
          reference: "FT123456",
          transactionDateTime: "2026-12-28 11:00:00",
          currency: "VND",
          paymentLinkId: "pl_123",
          code: "00",
          desc: "Thanh cong",
        },
        signature: "0".repeat(64),
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(PaymentServiceError);
    expect((caught as PaymentServiceError).code).toBe("INVALID_WEBHOOK_SIGNATURE");
  });

  it("recognizes payOS LINK_NOT_FOUND code 101 and rejects ORDER_CODE_EXISTS code 231", () => {
    expect(isNotFoundGatewayError({ code: "101" })).toBe(true);
    expect(isNotFoundGatewayError({ code: "231" })).toBe(false);
    expect(isNotFoundGatewayError({ status: 404 })).toBe(true);
    expect(isNotFoundGatewayError({ name: "NotFoundError" })).toBe(true);
    expect(isNotFoundGatewayError({ message: "Payment link not found" })).toBe(true);
    expect(isNotFoundGatewayError({ message: "Đơn hàng không tồn tại" })).toBe(true);
    expect(isNotFoundGatewayError(null)).toBe(false);
  });
});
