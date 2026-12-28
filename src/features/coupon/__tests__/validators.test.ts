import { describe, expect, it } from "vitest";
import {
  couponInputSchema,
  parseStrictIntegerInput,
  parseStrictNumberInput,
} from "../validators";

const VALID_FROM = new Date("2026-12-01T00:00:00.000Z");
const VALID_TO = new Date("2026-12-31T23:59:00.000Z");

describe("coupon strict numeric parsers", () => {
  it("parseStrictIntegerInput rejects empty, whitespace, decimals, and non-numeric strings", () => {
    expect(parseStrictIntegerInput("")).toBeNull();
    expect(parseStrictIntegerInput("   ")).toBeNull();
    expect(parseStrictIntegerInput(null)).toBeNull();
    expect(parseStrictIntegerInput(undefined)).toBeNull();
    expect(parseStrictIntegerInput("12.5")).toBeNull();
    expect(parseStrictIntegerInput("1e4")).toBeNull();
    expect(parseStrictIntegerInput("abc")).toBeNull();
    expect(parseStrictIntegerInput("100đ")).toBeNull();

    expect(parseStrictIntegerInput("0")).toBe(0);
    expect(parseStrictIntegerInput("  42 ")).toBe(42);
    expect(parseStrictIntegerInput("-10")).toBe(-10);
    expect(parseStrictIntegerInput("1000000")).toBe(1_000_000);
  });

  it("parseStrictNumberInput rejects empty, whitespace, and malformed decimals", () => {
    expect(parseStrictNumberInput("")).toBeNull();
    expect(parseStrictNumberInput("   ")).toBeNull();
    expect(parseStrictNumberInput(null)).toBeNull();
    expect(parseStrictNumberInput(undefined)).toBeNull();
    expect(parseStrictNumberInput("12.")).toBeNull();
    expect(parseStrictNumberInput(".5")).toBeNull();
    expect(parseStrictNumberInput("1.2.3")).toBeNull();
    expect(parseStrictNumberInput("1e2")).toBeNull();
    expect(parseStrictNumberInput("15%")).toBeNull();

    expect(parseStrictNumberInput("0")).toBe(0);
    expect(parseStrictNumberInput(" 15.5 ")).toBe(15.5);
    expect(parseStrictNumberInput("30.00")).toBe(30);
    expect(parseStrictNumberInput("0.01")).toBe(0.01);
  });
});

describe("couponInputSchema", () => {
  it("trims, uppercases, and validates coupon code pattern and length", () => {
    const parsed = couponInputSchema.safeParse({
      code: "  summer_26-a  ",
      discountType: "PERCENTAGE",
      percentageValue: 15,
      fixedAmount: null,
      maxUses: 100,
      validFrom: VALID_FROM,
      validTo: VALID_TO,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.code).toBe("SUMMER_26-A");
      expect(parsed.data.active).toBe(true);
      expect(parsed.data.maxDiscountAmount).toBeNull();
      expect(parsed.data.fixedAmount).toBeNull();
    }

    // Boundary lengths
    expect(
      couponInputSchema.safeParse({
        code: "ABC",
        discountType: "PERCENTAGE",
        percentageValue: 10,
        fixedAmount: null,
        maxUses: 1,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      }).success,
    ).toBe(true);

    expect(
      couponInputSchema.safeParse({
        code: "A".repeat(50),
        discountType: "PERCENTAGE",
        percentageValue: 10,
        fixedAmount: null,
        maxUses: 1,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      }).success,
    ).toBe(true);

    // Invalid lengths and characters
    for (const badCode of ["", "AB", "A".repeat(51), "SAVE 10", "GIẢM10", "SAVE!10", "SAVE.10"]) {
      const res = couponInputSchema.safeParse({
        code: badCode,
        discountType: "PERCENTAGE",
        percentageValue: 10,
        fixedAmount: null,
        maxUses: 10,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      });
      expect(res.success, `expected code "${badCode}" to fail`).toBe(false);
    }
  });

  it("validates PERCENTAGE rules (0 < value <= 30, max 2 decimals, fixedAmount null)", () => {
    for (const badPct of [0, -5, 30.01, 50, 12.345, 0.001, null, undefined]) {
      const res = couponInputSchema.safeParse({
        code: "PCTTEST",
        discountType: "PERCENTAGE",
        percentageValue: badPct,
        fixedAmount: null,
        maxUses: 10,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      });
      expect(res.success, `expected percentageValue=${String(badPct)} to fail`).toBe(false);
    }

    for (const goodPct of [0.01, 10, 15.5, 19.99, 30]) {
      const res = couponInputSchema.safeParse({
        code: "PCTOK",
        discountType: "PERCENTAGE",
        percentageValue: goodPct,
        fixedAmount: null,
        maxUses: 10,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      });
      expect(res.success, `expected percentageValue=${goodPct} to pass`).toBe(true);
    }

    // Mismatched fixedAmount must fail
    expect(
      couponInputSchema.safeParse({
        code: "PCTMIX",
        discountType: "PERCENTAGE",
        percentageValue: 15,
        fixedAmount: 10000,
        maxUses: 10,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      }).success,
    ).toBe(false);

    // Omitted fixedAmount normalizes to null
    const omitted = couponInputSchema.safeParse({
      code: "PCTOMIT",
      discountType: "PERCENTAGE",
      percentageValue: 15,
      maxUses: 10,
      validFrom: VALID_FROM,
      validTo: VALID_TO,
    });
    expect(omitted.success).toBe(true);
    if (omitted.success) {
      expect(omitted.data.fixedAmount).toBeNull();
    }
  });

  it("validates FIXED_AMOUNT rules (integer > 0, percentageValue null)", () => {
    for (const badFixed of [0, -1000, 1000.5, null, undefined]) {
      const res = couponInputSchema.safeParse({
        code: "FIXTEST",
        discountType: "FIXED_AMOUNT",
        percentageValue: null,
        fixedAmount: badFixed,
        maxUses: 10,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      });
      expect(res.success, `expected fixedAmount=${String(badFixed)} to fail`).toBe(false);
    }

    const okRes = couponInputSchema.safeParse({
      code: "FIX50K",
      discountType: "FIXED_AMOUNT",
      fixedAmount: 50_000,
      maxUses: 20,
      validFrom: VALID_FROM,
      validTo: VALID_TO,
      active: false,
    });
    expect(okRes.success).toBe(true);
    if (okRes.success) {
      expect(okRes.data.percentageValue).toBeNull();
      expect(okRes.data.fixedAmount).toBe(50_000);
      expect(okRes.data.active).toBe(false);
    }

    // Mismatched percentageValue must fail
    expect(
      couponInputSchema.safeParse({
        code: "FIXMIX",
        discountType: "FIXED_AMOUNT",
        percentageValue: 10,
        fixedAmount: 50_000,
        maxUses: 10,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      }).success,
    ).toBe(false);
  });

  it("validates maxDiscountAmount (null or integer >= 0)", () => {
    for (const badCap of [-1, -100, 100.5]) {
      expect(
        couponInputSchema.safeParse({
          code: "CAPBAD",
          discountType: "PERCENTAGE",
          percentageValue: 10,
          maxDiscountAmount: badCap,
          maxUses: 10,
          validFrom: VALID_FROM,
          validTo: VALID_TO,
        }).success,
      ).toBe(false);
    }

    for (const goodCap of [null, undefined, 0, 100_000]) {
      const res = couponInputSchema.safeParse({
        code: "CAPOK",
        discountType: "PERCENTAGE",
        percentageValue: 10,
        maxDiscountAmount: goodCap,
        maxUses: 10,
        validFrom: VALID_FROM,
        validTo: VALID_TO,
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.maxDiscountAmount).toBe(goodCap ?? null);
      }
    }
  });

  it("validates maxUses range [1, 1_000_000]", () => {
    for (const badUses of [0, -1, 1.5, 1_000_001]) {
      expect(
        couponInputSchema.safeParse({
          code: "USESBAD",
          discountType: "FIXED_AMOUNT",
          fixedAmount: 10_000,
          maxUses: badUses,
          validFrom: VALID_FROM,
          validTo: VALID_TO,
        }).success,
      ).toBe(false);
    }

    for (const goodUses of [1, 500, 1_000_000]) {
      expect(
        couponInputSchema.safeParse({
          code: "USESOK",
          discountType: "FIXED_AMOUNT",
          fixedAmount: 10_000,
          maxUses: goodUses,
          validFrom: VALID_FROM,
          validTo: VALID_TO,
        }).success,
      ).toBe(true);
    }
  });

  it("validates validFrom < validTo and rejects invalid dates", () => {
    expect(
      couponInputSchema.safeParse({
        code: "DATEEQ",
        discountType: "PERCENTAGE",
        percentageValue: 10,
        maxUses: 5,
        validFrom: VALID_FROM,
        validTo: VALID_FROM,
      }).success,
    ).toBe(false);

    expect(
      couponInputSchema.safeParse({
        code: "DATEREV",
        discountType: "PERCENTAGE",
        percentageValue: 10,
        maxUses: 5,
        validFrom: VALID_TO,
        validTo: VALID_FROM,
      }).success,
    ).toBe(false);

    expect(
      couponInputSchema.safeParse({
        code: "DATEINV",
        discountType: "PERCENTAGE",
        percentageValue: 10,
        maxUses: 5,
        validFrom: new Date("invalid"),
        validTo: VALID_TO,
      }).success,
    ).toBe(false);
  });
});
