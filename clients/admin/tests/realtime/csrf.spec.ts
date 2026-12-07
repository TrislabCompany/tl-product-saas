// The BFF refuses an unsafe request without X-CSRF, so SignalR's negotiate POST must carry it.
// Without the header the hub answers 403 and live notifications never connect.

import { expect, test, type Route } from "@playwright/test";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { ADMIN_PERMS, installAdminShellMocks } from "../helpers/shell-mocks";

test("the realtime negotiate request carries the X-CSRF header", async ({ page }) => {
  await seedAuthedSession(page, { ...TEST_USER, permissions: [...ADMIN_PERMS] });
  await installAdminShellMocks(page);
  const negotiate = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/realtime/hub/negotiate"));
  // Registered after the shell mocks, so it wins; the connection itself is never needed.
  await page.route("**/api/v1/realtime/**", (r: Route) => r.abort());
  await page.goto("/");
  const request = await negotiate;
  expect(request.headers()["x-csrf"]).toBe("1");
});
