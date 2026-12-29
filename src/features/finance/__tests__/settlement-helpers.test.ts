import { describe, expect, it } from "vitest";
import {
  buildSettlementBlockers,
  isPgPayoutUniqueViolation,
  maskBankAccountNumber,
} from "../settlement-service";

describe("maskBankAccountNumber", () => {
  it("masks bank account numbers to last 4 digits while hiding short accounts completely", () => {
    expect(maskBankAccountNumber("0123456789")).toBe("****6789");
    expect(maskBankAccountNumber("0123-4567 89AB")).toBe("****89AB");
    expect(maskBankAccountNumber("12345")).toBe("****2345");
    expect(maskBankAccountNumber("1234")).toBe("****");
    expect(maskBankAccountNumber("12-34")).toBe("****");
  });
});

describe("buildSettlementBlockers", () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const pastEnd = new Date("2026-12-28T10:00:00.000Z");
  const futureEnd = new Date("2026-12-30T10:00:00.000Z");

  it("returns empty array when event ended and there are no open orders, payments, or refunds", () => {
    expect(
      buildSettlementBlockers({
        eventEndTime: pastEnd,
        now,
        pendingOrdersCount: 0,
        openPaymentsCount: 0,
        openRefundsCount: 0,
      }),
    ).toEqual([]);
  });

  it("returns all 3 blockers with accurate counts when each condition triggers", () => {
    const blockers = buildSettlementBlockers({
      eventEndTime: futureEnd,
      now,
      pendingOrdersCount: 2,
      openPaymentsCount: 1,
      openRefundsCount: 3,
    });

    expect(blockers.map((b) => b.code)).toEqual([
      "EVENT_NOT_ENDED",
      "OPEN_ORDERS_OR_PAYMENTS",
      "OPEN_REFUNDS",
    ]);
    expect(blockers[1]?.count).toBe(3);
    expect(blockers[2]?.count).toBe(3);
  });

  it("treats exact endTime boundary as ended", () => {
    expect(
      buildSettlementBlockers({
        eventEndTime: now,
        now,
        pendingOrdersCount: 0,
        openPaymentsCount: 0,
        openRefundsCount: 0,
      }),
    ).toEqual([]);
  });
});

describe("isPgPayoutUniqueViolation", () => {
  it("detects PostgreSQL 23505 strictly on settlement_id constraint", () => {
    expect(
      isPgPayoutUniqueViolation({
        code: "23505",
        constraint: "settlement_payouts_settlement_id_unique",
      }),
    ).toBe(true);
    expect(
      isPgPayoutUniqueViolation({
        cause: {
          code: "23505",
          constraint_name: "settlement_payouts_settlement_id_unique",
        },
      }),
    ).toBe(true);
    expect(
      isPgPayoutUniqueViolation({
        code: "23505",
        constraint: "settlement_payouts_pkey",
      }),
    ).toBe(false);
    expect(isPgPayoutUniqueViolation({ code: "23505" })).toBe(false);
    expect(
      isPgPayoutUniqueViolation({
        code: "23503",
        constraint: "settlement_payouts_settlement_id_unique",
      }),
    ).toBe(false);
    expect(isPgPayoutUniqueViolation(new Error("boom"))).toBe(false);
    expect(isPgPayoutUniqueViolation(null)).toBe(false);
  });
});
