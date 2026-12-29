import { describe, expect, it } from "vitest";
import {
  FinanceServiceError,
  confirmSettlementSchema,
  createCommissionRuleSchema,
  deleteCommissionRuleSchema,
  executePayoutSchema,
  formatRatePercentForDb,
  recalculateSettlementSchema,
  updateCommissionRuleSchema,
} from "../validators";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const RULE_ID = "22222222-2222-4222-8222-222222222222";
const EVENT_ID = "33333333-3333-4333-8333-333333333333";
const SETTLEMENT_ID = "44444444-4444-4444-8444-444444444444";

describe("FinanceServiceError", () => {
  it("carries code, message, and optional blockers", () => {
    const blockers = [
      { code: "EVENT_NOT_ENDED" as const, message: "Sự kiện chưa kết thúc." },
      { code: "OPEN_REFUNDS" as const, message: "Còn yêu cầu hoàn vé.", count: 2 },
    ];
    const err = new FinanceServiceError("SETTLEMENT_BLOCKED", "Bị chặn", blockers);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("FinanceServiceError");
    expect(err.code).toBe("SETTLEMENT_BLOCKED");
    expect(err.message).toBe("Bị chặn");
    expect(err.blockers).toEqual(blockers);
  });
});

describe("formatRatePercentForDb", () => {
  it("formats numeric rates to 4 decimal places for numeric(7, 4)", () => {
    expect(formatRatePercentForDb(0)).toBe("0.0000");
    expect(formatRatePercentForDb(-0)).toBe("0.0000");
    expect(formatRatePercentForDb(5)).toBe("5.0000");
    expect(formatRatePercentForDb(5.1234)).toBe("5.1234");
    expect(formatRatePercentForDb(100)).toBe("100.0000");
  });
});

describe("createCommissionRuleSchema", () => {
  it("accepts valid VN local datetime strings and converts to UTC Dates", () => {
    const result = createCommissionRuleSchema.safeParse({
      organizationId: ORG_ID,
      ratePercent: 5.1234,
      fixedFee: 10_000,
      effectiveFrom: "2026-01-01T00:00",
      effectiveTo: "2027-01-01T00:00:00",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.organizationId).toBe(ORG_ID);
      expect(result.data.ratePercent).toBe(5.1234);
      expect(result.data.fixedFee).toBe(10_000);
      expect(result.data.effectiveFrom.toISOString()).toBe("2025-12-31T17:00:00.000Z");
      expect(result.data.effectiveTo.toISOString()).toBe("2026-12-31T17:00:00.000Z");
    }
  });

  it("accepts valid ISO datetime strings with Z or numeric offset", () => {
    const result = createCommissionRuleSchema.safeParse({
      organizationId: ORG_ID,
      ratePercent: 0,
      fixedFee: 0,
      effectiveFrom: "2026-06-01T00:00:00.000Z",
      effectiveTo: "2026-06-01T08:00:00+07:00",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.effectiveFrom.toISOString()).toBe("2026-06-01T00:00:00.000Z");
      expect(result.data.effectiveTo.toISOString()).toBe("2026-06-01T01:00:00.000Z");
    }
  });

  it("accepts boundary ratePercent values (0, 0.0001, 100) and rejects invalid values", () => {
    for (const rate of [0, 0.0001, 5.5, 99.9999, 100]) {
      const res = createCommissionRuleSchema.safeParse({
        organizationId: ORG_ID,
        ratePercent: rate,
        fixedFee: 0,
        effectiveFrom: "2026-01-01T00:00",
        effectiveTo: "2026-12-31T23:59",
      });
      expect(res.success, `expected ratePercent=${rate} to pass`).toBe(true);
    }

    for (const badRate of [-0.0001, -1, 100.0001, 101, 5.12345, 0.00001, Number.NaN, Infinity]) {
      const res = createCommissionRuleSchema.safeParse({
        organizationId: ORG_ID,
        ratePercent: badRate,
        fixedFee: 0,
        effectiveFrom: "2026-01-01T00:00",
        effectiveTo: "2026-12-31T23:59",
      });
      expect(res.success, `expected ratePercent=${String(badRate)} to fail`).toBe(false);
    }
  });

  it("accepts valid non-negative integer fixedFee and rejects negative, fractional, or oversized values", () => {
    for (const fee of [0, 1, 10_000, 1_000_000_000_000]) {
      const res = createCommissionRuleSchema.safeParse({
        organizationId: ORG_ID,
        ratePercent: 5,
        fixedFee: fee,
        effectiveFrom: "2026-01-01T00:00",
        effectiveTo: "2026-12-31T23:59",
      });
      expect(res.success, `expected fixedFee=${fee} to pass`).toBe(true);
    }

    for (const badFee of [-1, 100.5, 1_000_000_000_001, Number.NaN, Infinity]) {
      const res = createCommissionRuleSchema.safeParse({
        organizationId: ORG_ID,
        ratePercent: 5,
        fixedFee: badFee,
        effectiveFrom: "2026-01-01T00:00",
        effectiveTo: "2026-12-31T23:59",
      });
      expect(res.success, `expected fixedFee=${String(badFee)} to fail`).toBe(false);
    }
  });

  it("rejects effectiveFrom >= effectiveTo, invalid calendar dates, and bad UUID", () => {
    expect(
      createCommissionRuleSchema.safeParse({
        organizationId: ORG_ID,
        ratePercent: 5,
        fixedFee: 10_000,
        effectiveFrom: "2026-05-01T10:00",
        effectiveTo: "2026-05-01T10:00",
      }).success,
    ).toBe(false);

    expect(
      createCommissionRuleSchema.safeParse({
        organizationId: ORG_ID,
        ratePercent: 5,
        fixedFee: 10_000,
        effectiveFrom: "2026-05-02T10:00",
        effectiveTo: "2026-05-01T10:00",
      }).success,
    ).toBe(false);

    for (const badDate of [
      "",
      "not-a-date",
      "2026-02-31T10:00",
      "2026-02-29T10:00",
      "2026-04-31T08:00:00Z",
      "2026-02-30T10:00:00+07:00",
    ]) {
      const res = createCommissionRuleSchema.safeParse({
        organizationId: ORG_ID,
        ratePercent: 5,
        fixedFee: 10_000,
        effectiveFrom: badDate,
        effectiveTo: "2027-01-01T00:00",
      });
      expect(res.success, `expected effectiveFrom="${badDate}" to fail`).toBe(false);
    }

    expect(
      createCommissionRuleSchema.safeParse({
        organizationId: "not-a-uuid",
        ratePercent: 5,
        fixedFee: 10_000,
        effectiveFrom: "2026-01-01T00:00",
        effectiveTo: "2027-01-01T00:00",
      }).success,
    ).toBe(false);
  });
});

describe("updateCommissionRuleSchema & deleteCommissionRuleSchema", () => {
  it("validates updateCommissionRuleSchema", () => {
    const valid = updateCommissionRuleSchema.safeParse({
      ruleId: RULE_ID,
      ratePercent: 7.25,
      fixedFee: 5_000,
      effectiveFrom: "2026-03-01T00:00",
      effectiveTo: "2026-09-01T00:00",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.ruleId).toBe(RULE_ID);
      expect(valid.data.effectiveFrom.toISOString()).toBe("2026-02-28T17:00:00.000Z");
    }

    expect(
      updateCommissionRuleSchema.safeParse({
        ruleId: "bad-id",
        ratePercent: 5,
        fixedFee: 0,
        effectiveFrom: "2026-03-01T00:00",
        effectiveTo: "2026-09-01T00:00",
      }).success,
    ).toBe(false);

    expect(
      updateCommissionRuleSchema.safeParse({
        ruleId: RULE_ID,
        ratePercent: 5,
        fixedFee: 0,
        effectiveFrom: "2026-09-01T00:00",
        effectiveTo: "2026-03-01T00:00",
      }).success,
    ).toBe(false);

    expect(
      updateCommissionRuleSchema.safeParse({
        ruleId: RULE_ID,
        ratePercent: 5,
        fixedFee: 0,
        effectiveFrom: "",
        effectiveTo: "2026-03-01T00:00",
      }).success,
    ).toBe(false);
  });

  it("validates deleteCommissionRuleSchema", () => {
    expect(deleteCommissionRuleSchema.safeParse({ ruleId: RULE_ID }).success).toBe(true);
    expect(deleteCommissionRuleSchema.safeParse({ ruleId: "nope" }).success).toBe(false);
  });
});

describe("settlement shared schemas", () => {
  it("validates recalculateSettlementSchema and confirmSettlementSchema", () => {
    expect(recalculateSettlementSchema.safeParse({ eventId: EVENT_ID }).success).toBe(true);
    expect(recalculateSettlementSchema.safeParse({ eventId: "invalid" }).success).toBe(false);

    expect(confirmSettlementSchema.safeParse({ settlementId: SETTLEMENT_ID }).success).toBe(true);
    expect(confirmSettlementSchema.safeParse({ settlementId: "invalid" }).success).toBe(false);
  });

  it("validates executePayoutSchema including bank charset, lengths, and blank note normalization", () => {
    const validWithBlankNote = executePayoutSchema.safeParse({
      settlementId: SETTLEMENT_ID,
      bankName: "  Vietcombank  ",
      bankAccountNumber: "  0123-4567 89AB  ",
      accountHolderName: "  CONG TY TNHH SU KIEN  ",
      note: "   ",
    });
    expect(validWithBlankNote.success).toBe(true);
    if (validWithBlankNote.success) {
      expect(validWithBlankNote.data.bankName).toBe("Vietcombank");
      expect(validWithBlankNote.data.bankAccountNumber).toBe("0123-4567 89AB");
      expect(validWithBlankNote.data.accountHolderName).toBe("CONG TY TNHH SU KIEN");
      expect(validWithBlankNote.data.note).toBeNull();
    }

    const validWithoutNote = executePayoutSchema.safeParse({
      settlementId: SETTLEMENT_ID,
      bankName: "Techcombank",
      bankAccountNumber: "190366668888",
      accountHolderName: "NGUYEN VAN A",
    });
    expect(validWithoutNote.success).toBe(true);
    if (validWithoutNote.success) {
      expect(validWithoutNote.data.note).toBeNull();
    }

    // Invalid bankName / accountHolderName lengths
    expect(
      executePayoutSchema.safeParse({
        settlementId: SETTLEMENT_ID,
        bankName: "A",
        bankAccountNumber: "123456",
        accountHolderName: "Nguyen Van A",
      }).success,
    ).toBe(false);

    expect(
      executePayoutSchema.safeParse({
        settlementId: SETTLEMENT_ID,
        bankName: "A".repeat(151),
        bankAccountNumber: "123456",
        accountHolderName: "Nguyen Van A",
      }).success,
    ).toBe(false);

    expect(
      executePayoutSchema.safeParse({
        settlementId: SETTLEMENT_ID,
        bankName: "ACB",
        bankAccountNumber: "123456",
        accountHolderName: "A",
      }).success,
    ).toBe(false);

    expect(
      executePayoutSchema.safeParse({
        settlementId: SETTLEMENT_ID,
        bankName: "ACB",
        bankAccountNumber: "123456",
        accountHolderName: "A".repeat(151),
      }).success,
    ).toBe(false);

    // Invalid bankAccountNumber length and charset
    for (const badAcct of ["123", "1".repeat(51), "1234_5678", "1234@5678", "1234.5678"]) {
      expect(
        executePayoutSchema.safeParse({
          settlementId: SETTLEMENT_ID,
          bankName: "ACB",
          bankAccountNumber: badAcct,
          accountHolderName: "Nguyen Van A",
        }).success,
        `expected bankAccountNumber="${badAcct}" to fail`,
      ).toBe(false);
    }

    // Oversized note
    expect(
      executePayoutSchema.safeParse({
        settlementId: SETTLEMENT_ID,
        bankName: "ACB",
        bankAccountNumber: "12345678",
        accountHolderName: "Nguyen Van A",
        note: "x".repeat(501),
      }).success,
    ).toBe(false);
  });
});
