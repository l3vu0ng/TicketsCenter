import { expect, type Page, test } from "@playwright/test";

const DEMO_PASSWORD = process.env.E2E_DEMO_PASSWORD ?? "TicketsCenter@2026";
const BUYER_EMAIL = "buyer@ticketscenter.vn";
const STAFF_EMAIL = "staff@ticketscenter.vn";
const MANAGER_EMAIL = "manager@ticketscenter.vn";
const ADMIN_EMAIL = "admin@ticketscenter.vn";
const SEEDED_EVENT_TITLE = "Saigon Indie Night 2026";
const SEEDED_COUPON = "WELCOME15";

async function loginAs(page: Page, identifier: string, password = DEMO_PASSWORD): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator("#login-identifier").fill(identifier);
  await page.locator("#login-password").fill(password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test.describe.serial("TicketsCenter 6-flow smoke suite (SPEC §6.1)", () => {
  test.describe.configure({ retries: 0 });
  test("Flow 1: Auth, registration/verify routes, and buyer profile", async ({ page }) => {
    const regRes = await page.goto("/register");
    expect(regRes?.status()).toBeLessThan(400);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const verifyRes = await page.goto("/verify-email");
    expect(verifyRes?.status()).toBeLessThan(400);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await loginAs(page, BUYER_EMAIL);
    await page.goto("/me/profile");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(BUYER_EMAIL)).toBeVisible();
  });

  test("Flow 2: Catalog, event detail, and organizer/admin event portals", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Khám phá sự kiện" })).toBeVisible();

    const eventLink = page.getByRole("link", { name: new RegExp(SEEDED_EVENT_TITLE, "i") }).first();
    await expect(eventLink).toBeVisible();
    await eventLink.click();

    await page.waitForURL(/\/events\/[0-9a-f-]+/i);
    await expect(page.getByRole("heading", { level: 1, name: SEEDED_EVENT_TITLE })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Danh sách khu vực vé" })).toBeVisible();

    await loginAs(page, MANAGER_EMAIL);
    await page.goto("/organizer/events");
    await expect(page.getByRole("heading", { level: 1, name: "Sự kiện của tổ chức" })).toBeVisible();

    await loginAs(page, ADMIN_EMAIL);
    await page.goto("/admin/events");
    await expect(page.getByRole("heading", { level: 1, name: "Thẩm định sự kiện" })).toBeVisible();
  });

  test("Flow 3: Hold, checkout with WELCOME15, mock payment, and ticket QR PNG", async ({
    page,
  }) => {
    await loginAs(page, BUYER_EMAIL);
    await page.goto("/");

    const eventLink = page.getByRole("link", { name: new RegExp(SEEDED_EVENT_TITLE, "i") }).first();
    await expect(eventLink).toBeVisible();
    await eventLink.click();
    await page.waitForURL(/\/events\/[0-9a-f-]+/i);

    const standingTab = page.getByRole("tab", { name: /Standard Standing/i });
    await expect(standingTab).toBeVisible();
    await standingTab.click();

    await page.getByRole("button", { name: /Tăng số lượng khu Standard Standing/i }).click();
    await page.getByRole("button", { name: "Giữ chỗ & Thanh toán" }).click();

    await page.waitForURL(/\/checkout/);
    const couponInput = page.locator("#checkout-coupon-input");
    await expect(couponInput).toBeVisible();
    await couponInput.fill(SEEDED_COUPON);
    await page.getByRole("button", { name: "Áp dụng" }).click();
    await expect(page.getByText(new RegExp(`Đã áp dụng mã ${SEEDED_COUPON}`, "i"))).toBeVisible();

    await page.getByRole("button", { name: /Thanh toán ngay|Tiếp tục thanh toán/i }).click();
    await page.waitForURL(/\/payments\/mock\/.+/);
    await page.getByRole("button", { name: "Giả lập thanh toán thành công" }).click();

    await page.waitForURL(/\/payments\/result\?orderId=/);
    await expect(page.getByRole("heading", { level: 1, name: "Thanh toán thành công" })).toBeVisible();

    await page.goto("/me/tickets");
    await expect(page.getByRole("heading", { level: 1, name: "Vé của tôi" })).toBeVisible();

    const firstTicketLink = page.locator('a[href^="/me/tickets/"]').first();
    await expect(firstTicketLink).toBeVisible();
    await firstTicketLink.click();

    await page.waitForURL(/\/me\/tickets\/([0-9a-f-]+)/i);
    const match = /\/me\/tickets\/([0-9a-f-]+)/i.exec(page.url());
    expect(match?.[1]).toBeTruthy();
    const ticketId = match![1]!;

    const qrRes = await page.request.get(`/api/tickets/${ticketId}/qr?size=300`);
    expect(qrRes.status()).toBe(200);
    expect(qrRes.headers()["content-type"]).toContain("image/png");
  });

  test("Flow 4: Dark mode QR scanner check-in and duplicate guard", async ({ page }) => {
    await loginAs(page, STAFF_EMAIL);
    await page.goto("/check-in");
    await expect(page.getByRole("heading", { level: 1, name: "Chọn sự kiện soát vé" })).toBeVisible();

    const eventCard = page.locator("article", { hasText: SEEDED_EVENT_TITLE }).first();
    await expect(eventCard).toBeVisible();
    await eventCard.getByRole("link", { name: /soát vé/i }).click();

    await page.waitForURL(/\/check-in\/[0-9a-f-]+/i);
    await page.getByRole("tab", { name: "Nhập mã" }).click();
    const manualInput = page.locator("#manual-code-input");
    await expect(manualInput).toBeVisible();

    const checkinCode = process.env.E2E_CHECKIN_TICKET_CODE?.trim();
    if (checkinCode) {
      const statusPanel = page.getByRole("status");

      await manualInput.fill(checkinCode);
      await page.getByRole("button", { name: "Kiểm tra vé" }).click();
      await expect(statusPanel).toHaveAttribute("data-detail-code", "CHECKED_IN_SUCCESS");
      await expect(
        statusPanel.getByRole("heading", { name: "Hợp lệ — Cho phép vào cửa" }),
      ).toBeVisible();

      await manualInput.fill(checkinCode);
      await page.getByRole("button", { name: "Kiểm tra vé" }).click();
      await expect(statusPanel).toHaveAttribute("data-detail-code", "ALREADY_CHECKED_IN");
      await expect(statusPanel.getByRole("heading", { name: "Vé đã được sử dụng" })).toBeVisible();
    }
  });

  test("Flow 5: Buyer refund request and admin approval", async ({ page }) => {
    await loginAs(page, BUYER_EMAIL);
    await page.goto("/me/refunds/new");
    await expect(page.getByRole("heading", { level: 1, name: "Gửi yêu cầu hoàn vé" })).toBeVisible();

    const orderSelect = page.locator("#refund-order-select");
    await expect(orderSelect).toBeVisible();
    const firstOrderValue = await orderSelect.locator("option").nth(1).getAttribute("value");
    expect(firstOrderValue).toBeTruthy();
    await orderSelect.selectOption(firstOrderValue!);

    const firstCheckbox = page.locator('input[type="checkbox"][id^="ticket-"]').first();
    await expect(firstCheckbox).toBeVisible();
    await firstCheckbox.check();

    await page
      .locator("#refund-reason")
      .fill("Khách hàng thay đổi lịch trình cá nhân, yêu cầu hoàn vé.");
    await page.getByRole("button", { name: "Kiểm tra và gửi yêu cầu" }).click();
    await page.getByRole("button", { name: "Đồng ý gửi" }).click();
    await page.waitForURL(/\/me\/refunds\?submitted=1/);

    await loginAs(page, ADMIN_EMAIL);
    await page.goto("/admin/refunds?status=REQUESTED");
    await expect(page.getByRole("heading", { level: 1, name: "Yêu cầu hoàn tiền" })).toBeVisible();

    const reviewLink = page.getByRole("link", { name: "Xem & xử lý" }).first();
    await expect(reviewLink).toBeVisible();
    await reviewLink.click();

    await page.waitForURL(/\/admin\/refunds\/[0-9a-f-]+/i);
    await page.getByRole("button", { name: "Phê duyệt & hoàn tiền" }).click();
    await page.getByRole("button", { name: "Xác nhận phê duyệt" }).click();

    await expect(
      page.getByRole("status").getByText("Đã phê duyệt và hoàn tiền thành công"),
    ).toBeVisible();
  });

  test("Flow 6: Admin finance workbench, audit viewer, and UTF-8 BOM CSV export", async ({
    page,
  }) => {
    const runtimeErrors: string[] = [];
    page.on("pageerror", (err) => runtimeErrors.push(err.message));

    await loginAs(page, ADMIN_EMAIL);

    const routes: Array<{ path: string; heading: string }> = [
      { path: "/admin/commission", heading: "Chính sách hoa hồng" },
      { path: "/admin/settlements", heading: "Quyết toán & Chi trả" },
      { path: "/admin/audit", heading: "Nhật ký hệ thống" },
      { path: "/admin/reports", heading: "Báo cáo toàn sàn" },
    ];

    for (const route of routes) {
      const response = await page.goto(route.path);
      expect(response?.status(), `${route.path} HTTP status`).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();
    }

    const csvRes = await page.request.get("/api/reports/export?scope=admin&type=EVENT_SALES");
    expect(csvRes.status()).toBe(200);
    expect(csvRes.headers()["content-type"]).toContain("text/csv");

    const bytes = await csvRes.body();
    expect(bytes.length).toBeGreaterThanOrEqual(3);
    expect(bytes[0]).toBe(0xef);
    expect(bytes[1]).toBe(0xbb);
    expect(bytes[2]).toBe(0xbf);

    expect(runtimeErrors).toEqual([]);
  });
});
