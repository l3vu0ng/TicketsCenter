import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportResult } from "@/features/report/queries";
import type { SessionUser } from "@/lib/session";

const ORG_A_ID = "11111111-1111-4111-8111-111111111111";
const ORG_B_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const { getCurrentUserMock, runReportMock } = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn<() => Promise<SessionUser | null>>(),
  runReportMock: vi.fn<(filter: unknown) => Promise<ReportResult>>(),
}));

vi.mock("@/lib/session", () => ({
  getCurrentUser: () => getCurrentUserMock(),
}));

vi.mock("@/features/report/queries", () => ({
  runReport: (filter: unknown) => runReportMock(filter),
}));

import { GET } from "../export/route";

function makeUser(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: USER_ID,
    email: "user@example.com",
    emailVerified: true,
    name: "Nguyen Van A",
    username: "nguyenvana",
    phone: null,
    platformRole: "CUSTOMER",
    status: "ACTIVE",
    memberships: [],
    ...overrides,
  };
}

function makeRequest(query: string): Request {
  return new Request(`http://localhost:3000/api/reports/export${query ? `?${query}` : ""}`);
}

const SAMPLE_REPORT_RESULT: ReportResult = {
  type: "EVENT_SALES",
  fromDate: "2026-12-01",
  toDate: "2026-12-31",
  rows: [
    {
      eventId: "33333333-3333-4333-8333-333333333333",
      eventTitle: "=SUM(A1)",
      organizationName: "+cmd|' /C calc'!A0",
      eventStatus: "PUBLISHED",
      endTime: new Date("2026-12-20T15:00:00.000Z"),
      paidOrders: 2,
      activeTickets: 2,
      usedTickets: 0,
      refundedTickets: 0,
      grossRevenue: 1_000_000,
      completedRefunds: 0,
      commissionAmount: 50_000,
      netRevenue: 950_000,
      settlementStatus: "@IMPORT",
    },
  ],
  summary: {
    totalEvents: 1,
    totalPaidOrders: 2,
    totalActiveTickets: 2,
    totalUsedTickets: 0,
    totalRefundedTickets: 0,
    totalGrossRevenue: 1_000_000,
    totalCompletedRefunds: 0,
    totalCommissionAmount: 50_000,
    totalNetRevenue: 950_000,
  },
};

function assertSecurityHeaders(res: Response) {
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  expect(res.headers.get("Vary")).toBe("Cookie");
  expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
}

describe("GET /api/reports/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runReportMock.mockResolvedValue(SAMPLE_REPORT_RESULT);
  });

  it("returns 401 when unauthenticated", async () => {
    getCurrentUserMock.mockResolvedValue(null);
    const res = await GET(makeRequest(`scope=organizer&orgId=${ORG_A_ID}&type=COHORT_REVENUE`));
    expect(res.status).toBe(401);
    assertSecurityHeaders(res);
    expect(runReportMock).not.toHaveBeenCalled();
  });

  it("returns 403 when CHECK_IN_STAFF tries to export organizer report", async () => {
    getCurrentUserMock.mockResolvedValue(
      makeUser({
        memberships: [
          {
            organizationId: ORG_A_ID,
            organizationName: "Org A",
            organizationStatus: "APPROVED",
            role: "CHECK_IN_STAFF",
            active: true,
          },
        ],
      }),
    );
    const res = await GET(makeRequest(`scope=organizer&orgId=${ORG_A_ID}&type=COHORT_REVENUE`));
    expect(res.status).toBe(403);
    assertSecurityHeaders(res);
    expect(runReportMock).not.toHaveBeenCalled();
  });

  it("returns 403 when cross-org MANAGER tries to export another org's report", async () => {
    getCurrentUserMock.mockResolvedValue(
      makeUser({
        memberships: [
          {
            organizationId: ORG_A_ID,
            organizationName: "Org A",
            organizationStatus: "APPROVED",
            role: "MANAGER",
            active: true,
          },
        ],
      }),
    );
    const res = await GET(makeRequest(`scope=organizer&orgId=${ORG_B_ID}&type=COHORT_REVENUE`));
    expect(res.status).toBe(403);
    assertSecurityHeaders(res);
    expect(runReportMock).not.toHaveBeenCalled();
  });

  it("returns 403 when MANAGER of unapproved org tries to export organizer report", async () => {
    getCurrentUserMock.mockResolvedValue(
      makeUser({
        memberships: [
          {
            organizationId: ORG_A_ID,
            organizationName: "Org A",
            organizationStatus: "PENDING_APPROVAL",
            role: "MANAGER",
            active: true,
          },
        ],
      }),
    );
    const res = await GET(makeRequest(`scope=organizer&orgId=${ORG_A_ID}&type=COHORT_REVENUE`));
    expect(res.status).toBe(403);
    assertSecurityHeaders(res);
    expect(runReportMock).not.toHaveBeenCalled();
  });

  it("returns 403 when CUSTOMER tries to export admin report", async () => {
    getCurrentUserMock.mockResolvedValue(makeUser({ platformRole: "CUSTOMER" }));
    const res = await GET(makeRequest("scope=admin&type=COHORT_REVENUE"));
    expect(res.status).toBe(403);
    assertSecurityHeaders(res);
    expect(runReportMock).not.toHaveBeenCalled();
  });

  it.each([
    "scope=invalid",
    "",
    "scope=organizer",
    "scope=organizer&orgId=not-a-uuid",
    `scope=organizer&orgId=${ORG_A_ID}&from=2026-02-31&to=2026-03-01`,
    "scope=admin&orgId=not-a-uuid",
    "scope=admin&type=BAD_TYPE",
    "scope=admin&from=2026-12-20&to=2026-12-10",
  ])("returns 400 for invalid query %j", async (query) => {
    getCurrentUserMock.mockResolvedValue(
      makeUser({
        platformRole: "ADMIN",
        memberships: [
          {
            organizationId: ORG_A_ID,
            organizationName: "Org A",
            organizationStatus: "APPROVED",
            role: "MANAGER",
            active: true,
          },
        ],
      }),
    );
    const res = await GET(makeRequest(query));
    expect(res.status).toBe(400);
    assertSecurityHeaders(res);
    expect(runReportMock).not.toHaveBeenCalled();
  });

  it("returns 200 formula-safe CSV with BOM and security headers for approved org MANAGER", async () => {
    getCurrentUserMock.mockResolvedValue(
      makeUser({
        memberships: [
          {
            organizationId: ORG_A_ID,
            organizationName: "Org A",
            organizationStatus: "APPROVED",
            role: "MANAGER",
            active: true,
          },
        ],
      }),
    );

    const res = await GET(
      makeRequest(
        `scope=organizer&orgId=${ORG_A_ID}&type=EVENT_SALES&from=2026-12-01&to=2026-12-31`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="ticketscenter-event-sales-2026-12-01-to-2026-12-31\.csv"$/,
    );
    assertSecurityHeaders(res);

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text).toContain("\"\t=SUM(A1)\"");
    expect(text).toContain("\"\t+cmd|' /C calc'!A0\"");
    expect(text).toContain("\"\t@IMPORT\"");
    expect(runReportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "EVENT_SALES",
        fromDate: "2026-12-01",
        toDate: "2026-12-31",
        organizationId: ORG_A_ID,
      }),
    );
  });

  it("returns 200 formula-safe CSV for ADMIN across all orgs", async () => {
    getCurrentUserMock.mockResolvedValue(makeUser({ platformRole: "ADMIN" }));

    const res = await GET(
      makeRequest("scope=admin&type=EVENT_SALES&from=2026-12-01&to=2026-12-31"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    assertSecurityHeaders(res);

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text).toContain("\"\t=SUM(A1)\"");
    expect(runReportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "EVENT_SALES",
        organizationId: null,
      }),
    );
  });
});
