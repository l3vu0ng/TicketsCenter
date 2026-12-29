import { describe, expect, it } from "vitest";
import { formatReportAsCsv } from "../csv-export";
import type { ReportResult } from "../queries";
import {
  parseReportFilterParams,
  parseVnDateRange,
  ReportValidationError,
} from "../validators";

describe("parseVnDateRange", () => {
  it("converts 2026-12-01..2026-12-31 VN range to exact half-open UTC bounds", () => {
    const range = parseVnDateRange("2026-12-01", "2026-12-31");
    expect(range.fromDate).toBe("2026-12-01");
    expect(range.toDate).toBe("2026-12-31");
    expect(range.fromUtc.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    expect(range.toUtc.toISOString()).toBe("2026-12-31T17:00:00.000Z");
  });

  it("defaults to last 30 VN calendar days when omitted", () => {
    // 2026-12-30T18:00:00Z is already 2026-12-31 01:00 in Asia/Ho_Chi_Minh
    const now = new Date("2026-12-30T18:00:00.000Z");
    const range = parseVnDateRange(undefined, undefined, now);
    expect(range.toDate).toBe("2026-12-31");
    expect(range.fromDate).toBe("2026-12-02");
    expect(range.fromUtc.toISOString()).toBe("2026-12-01T17:00:00.000Z");
    expect(range.toUtc.toISOString()).toBe("2026-12-31T17:00:00.000Z");
  });

  it("accepts a single-day range and leap day 2024-02-29", () => {
    const range = parseVnDateRange("2024-02-29", "2024-02-29");
    expect(range.fromUtc.toISOString()).toBe("2024-02-28T17:00:00.000Z");
    expect(range.toUtc.toISOString()).toBe("2024-02-29T17:00:00.000Z");
  });

  it("accepts an exact 366-day leap-year range", () => {
    const range = parseVnDateRange("2024-01-01", "2024-12-31");
    expect(range.fromDate).toBe("2024-01-01");
    expect(range.toDate).toBe("2024-12-31");
  });

  it("rejects calendar-rollover invalid dates like 2026-02-31", () => {
    expect(() => parseVnDateRange("2026-02-31", "2026-03-01")).toThrow(ReportValidationError);
    expect(() => parseVnDateRange("2026-02-01", "2026-02-29")).toThrow(ReportValidationError);
    expect(() => parseVnDateRange("2026-04-31", "2026-05-01")).toThrow(ReportValidationError);
    expect(() => parseVnDateRange("2026-13-01", "2026-13-05")).toThrow(ReportValidationError);
    expect(() => parseVnDateRange("01/12/2026", "31/12/2026")).toThrow(ReportValidationError);
  });

  it("rejects inverted ranges where from > to", () => {
    expect(() => parseVnDateRange("2026-12-20", "2026-12-10")).toThrow(ReportValidationError);
  });

  it("rejects ranges exceeding 366 VN days (accepts non-leap 2026-01-01..2027-01-01 = 366 inclusive days)", () => {
    expect(parseVnDateRange("2026-01-01", "2027-01-01").fromDate).toBe("2026-01-01");
    expect(() => parseVnDateRange("2026-01-01", "2027-01-02")).toThrow(ReportValidationError);
    expect(() => parseVnDateRange("2024-01-01", "2025-01-01")).toThrow(ReportValidationError);
  });
});

describe("parseReportFilterParams", () => {
  const validOrgId = "11111111-2222-4333-8444-555555555555";
  const now = new Date("2026-12-15T05:00:00.000Z");

  it("defaults type to COHORT_REVENUE and validates orgId when allowOrgFilter is true", () => {
    const filter = parseReportFilterParams(
      { from: "2026-12-01", to: "2026-12-15", orgId: validOrgId },
      { allowOrgFilter: true },
      now,
    );
    expect(filter.type).toBe("COHORT_REVENUE");
    expect(filter.organizationId).toBe(validOrgId);
    expect(filter.fromDate).toBe("2026-12-01");
    expect(filter.toDate).toBe("2026-12-15");
  });

  it("uses forcedOrgId when provided even if raw.orgId differs", () => {
    const filter = parseReportFilterParams(
      {
        type: "CASH_FLOW",
        from: "2026-12-01",
        to: "2026-12-15",
        orgId: "99999999-9999-4999-8999-999999999999",
      },
      { allowOrgFilter: false, forcedOrgId: validOrgId },
      now,
    );
    expect(filter.type).toBe("CASH_FLOW");
    expect(filter.organizationId).toBe(validOrgId);
  });

  it("rejects invalid report type and invalid orgId UUID", () => {
    expect(() =>
      parseReportFilterParams({ type: "UNKNOWN_TYPE" }, { allowOrgFilter: true }, now),
    ).toThrow(ReportValidationError);
    expect(() =>
      parseReportFilterParams({ orgId: "not-a-uuid" }, { allowOrgFilter: true }, now),
    ).toThrow(ReportValidationError);
  });
});

describe("formatReportAsCsv", () => {
  it("neutralizes spreadsheet formula payloads with leading tab, includes UTF-8 BOM and CRLF", () => {
    const report: ReportResult = {
      type: "EVENT_SALES",
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
      rows: [
        {
          eventId: "11111111-1111-4111-8111-111111111111",
          eventTitle: "=SUM(A1)",
          organizationName: "+cmd",
          eventStatus: "PUBLISHED",
          endTime: new Date("2026-12-20T14:00:00.000Z"),
          paidOrders: 3,
          activeTickets: 2,
          usedTickets: 1,
          refundedTickets: 0,
          grossRevenue: 1_500_000,
          completedRefunds: 0,
          commissionAmount: 75_000,
          netRevenue: 1_425_000,
          settlementStatus: "-1",
        },
        {
          eventId: "22222222-2222-4222-8222-222222222222",
          eventTitle: "@IMPORT(\"https://evil.example\")",
          organizationName: "Safe \"Org\" Co",
          eventStatus: "CANCELLED",
          endTime: new Date("2026-12-21T15:00:00.000Z"),
          paidOrders: 1,
          activeTickets: 0,
          usedTickets: 0,
          refundedTickets: 1,
          grossRevenue: 500_000,
          completedRefunds: 500_000,
          commissionAmount: 0,
          netRevenue: 0,
          settlementStatus: "CONFIRMED",
        },
      ],
      summary: {
        totalEvents: 2,
        totalPaidOrders: 4,
        totalActiveTickets: 2,
        totalUsedTickets: 1,
        totalRefundedTickets: 1,
        totalGrossRevenue: 2_000_000,
        totalCompletedRefunds: 500_000,
        totalCommissionAmount: 75_000,
        totalNetRevenue: 1_425_000,
      },
    };

    const { filename, csv } = formatReportAsCsv(report);

    expect(filename).toMatch(/^ticketscenter-event-sales-2026-12-01-to-2026-12-31\.csv$/);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv).toContain("\"\t=SUM(A1)\"");
    expect(csv).toContain("\"\t+cmd\"");
    expect(csv).toContain("\"\t-1\"");
    expect(csv).toContain("\"\t@IMPORT(\"\"https://evil.example\"\")\"");
    expect(csv).toContain("\"Safe \"\"Org\"\" Co\"");
  });

  it("formats COHORT_REVENUE, CASH_FLOW, and SETTLEMENT_BALANCE reports with BOM and CRLF", () => {
    const cohort = formatReportAsCsv({
      type: "COHORT_REVENUE",
      fromDate: "2026-12-01",
      toDate: "2026-12-10",
      rows: [
        {
          date: "2026-12-10",
          paidOrders: 2,
          grossRevenue: 1_000_000,
          completedRefunds: 200_000,
          netRevenue: 800_000,
        },
      ],
      summary: {
        totalPaidOrders: 2,
        totalGrossRevenue: 1_000_000,
        totalCompletedRefunds: 200_000,
        totalNetRevenue: 800_000,
      },
    });
    expect(cohort.csv.startsWith("\uFEFF")).toBe(true);
    expect(cohort.csv).toContain("\"2026-12-10\",\"2\",\"1000000\",\"200000\",\"800000\"");

    const cashFlow = formatReportAsCsv({
      type: "CASH_FLOW",
      fromDate: "2026-12-01",
      toDate: "2026-12-10",
      rows: [
        {
          date: "2026-12-10",
          ticketInflow: 1_000_000,
          compensationInflow: 50_000,
          customerRefundOutflow: 200_000,
          compensationOutflow: 50_000,
          netCashFlow: 800_000,
        },
      ],
      summary: {
        totalTicketInflow: 1_000_000,
        totalCompensationInflow: 50_000,
        totalCustomerRefundOutflow: 200_000,
        totalCompensationOutflow: 50_000,
        totalNetCashFlow: 800_000,
      },
    });
    expect(cashFlow.csv.startsWith("\uFEFF")).toBe(true);
    expect(cashFlow.csv).toContain("\"2026-12-10\",\"1000000\",\"50000\",\"200000\",\"50000\",\"800000\"");

    const settlement = formatReportAsCsv({
      type: "SETTLEMENT_BALANCE",
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
      rows: [
        {
          settlementId: "33333333-3333-4333-8333-333333333333",
          eventId: "44444444-4444-4444-8444-444444444444",
          eventTitle: "Year End Concert",
          organizationName: "Saigon Sound",
          endTime: new Date("2026-12-25T15:00:00.000Z"),
          status: "CONFIRMED",
          grossRevenue: 2_000_000,
          totalRefund: 200_000,
          totalCommission: 180_000,
          netPayable: 1_620_000,
          paidAmount: 0,
          availableToPay: 1_620_000,
          confirmedAt: new Date("2026-12-26T03:00:00.000Z"),
          paidAt: null,
        },
      ],
      summary: {
        totalSettlements: 1,
        totalGrossRevenue: 2_000_000,
        totalRefund: 200_000,
        totalCommission: 180_000,
        totalNetPayable: 1_620_000,
        totalPaid: 0,
        totalAvailableToPay: 1_620_000,
      },
    });
    expect(settlement.csv.startsWith("\uFEFF")).toBe(true);
    expect(settlement.csv).toContain("\"Year End Concert\",\"Saigon Sound\"");
    expect(settlement.csv).toContain("\"1620000\",\"0\",\"1620000\"");
  });
});
