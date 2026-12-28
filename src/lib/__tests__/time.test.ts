import { describe, expect, it } from "vitest";
import {
  formatVnDate,
  formatVnDateTime,
  parseVnLocalToUtc,
  toVnDatetimeLocal,
} from "../time";

describe("VN timezone helpers (Asia/Ho_Chi_Minh, UTC+7)", () => {
  it("parses VN local datetime string to exact UTC Date", () => {
    const utc = parseVnLocalToUtc("2026-12-30T19:00");
    expect(utc.toISOString()).toBe("2026-12-30T12:00:00.000Z");
  });

  it("round-trips between parseVnLocalToUtc and toVnDatetimeLocal", () => {
    const localInput = "2026-12-30T19:00";
    const utc = parseVnLocalToUtc(localInput);
    expect(toVnDatetimeLocal(utc)).toBe(localInput);

    // Also check day rollover across midnight UTC
    const earlyMorningVn = "2027-01-01T02:30";
    const utcPrevDay = parseVnLocalToUtc(earlyMorningVn);
    expect(utcPrevDay.toISOString()).toBe("2026-12-31T19:30:00.000Z");
    expect(toVnDatetimeLocal(utcPrevDay)).toBe(earlyMorningVn);
  });

  it("formats UTC Date in Asia/Ho_Chi_Minh (UTC+7)", () => {
    const utc = new Date("2026-12-30T12:00:00.000Z");
    const formattedDateTime = formatVnDateTime(utc);
    expect(formattedDateTime).toContain("19:00");
    expect(formattedDateTime).toContain("30/12/2026");

    const formattedDate = formatVnDate("2026-12-31T19:30:00.000Z");
    expect(formattedDate).toBe("01/01/2027");
  });

  it("rejects calendar rollover dates in parseVnLocalToUtc", () => {
    expect(() => parseVnLocalToUtc("2026-02-31T10:00")).toThrow();
    expect(() => parseVnLocalToUtc("2026-04-31T08:30:00")).toThrow();
    expect(() => parseVnLocalToUtc("2026-13-01T10:00")).toThrow();
    expect(() => parseVnLocalToUtc("2026-02-29T10:00")).toThrow();
    expect(parseVnLocalToUtc("2028-02-29T10:00").toISOString()).toBe("2028-02-29T03:00:00.000Z");
  });
});
