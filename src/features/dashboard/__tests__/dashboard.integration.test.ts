import { describe, expect, it } from "vitest";
import { getTestDb, isTestDbReady } from "@/db/__tests__/test-db";
import { organizations } from "@/db/schema";
import { getAdminDashboardData, getOrganizerDashboardData } from "../queries";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("dashboard queries integration", () => {
  const db = getTestDb();

  it("loads admin dashboard metrics and 7-day series without Date serialization errors", async () => {
    const data = await getAdminDashboardData(new Date());

    expect(data.dailySeries7d).toHaveLength(7);
    expect(data.scale.totalUsers).toBeGreaterThanOrEqual(0);
    expect(data.cumulative.netCashflow).toBe(
      data.cumulative.grossRevenue - data.cumulative.completedRefunds,
    );
    expect(data.today.netCashflow).toBe(data.today.grossRevenue - data.today.completedRefunds);
  });

  it("loads organizer dashboard metrics and 7-day series without Date serialization errors", async () => {
    const [org] = await db.select({ id: organizations.id }).from(organizations).limit(1);
    const orgId = org?.id ?? "00000000-0000-4000-8000-000000000001";

    const data = await getOrganizerDashboardData(orgId, new Date());

    expect(data.dailySeries7d).toHaveLength(7);
    expect(data.kpis.netCashflow).toBe(data.kpis.grossRevenue - data.kpis.completedRefunds);
    expect(Array.isArray(data.recentEvents)).toBe(true);
  });
});
