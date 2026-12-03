import { expect, test, type Page } from "@playwright/test";
import { mockBffSession, mockMe, seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { ADMIN_PERMS, installAdminShellMocks } from "../helpers/shell-mocks";

// At start the console asks its web app's BFF whether this browser has a session (GET /bff/session); the browser
// holds only the BFF's httpOnly cookie, never a token (D-46). The BFF refreshes the tokens itself:
//   • a session → the app reads who the user is and stays signed in, with nothing in its storage;
//   • none, or a session the API no longer takes → /login, without flashing the console;
//   • after a single sign-on, a pending authenticator code → the code step.

async function mockConfig(page: Page) {
  await page.route("**/config.json", (route) =>
    route.fulfill({
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ PUBLIC_DEFAULT_TENANT: "root" }),
    }),
  );
}

test.describe("session restore at start", () => {
  test("routes to /login when the BFF has no session", async ({ page }) => {
    await mockConfig(page);
    await mockBffSession(page, false);

    await page.goto("/");

    await expect(page).toHaveURL(/\/login$/);
  });

  test("routes to /login when the API no longer takes the session", async ({ page }) => {
    await mockConfig(page);
    await mockBffSession(page, true);
    await page.route("**/api/v1/identity/**", (route) =>
      route.fulfill({
        status: 401,
        headers: { "Content-Type": "application/problem+json" },
        body: JSON.stringify({ title: "Unauthorized", status: 401 }),
      }),
    );

    await page.goto("/");

    await expect(page).toHaveURL(/\/login$/);
  });

  test("stays signed in with the BFF's session and keeps no token in the page", async ({ page }) => {
    await mockConfig(page);
    await installAdminShellMocks(page);
    await seedAuthedSession(page, { ...TEST_USER, permissions: [...ADMIN_PERMS] });
    const withToken: string[] = [];
    page.on("request", (r) => {
      if (r.headers()["authorization"]) withToken.push(r.url());
    });

    await page.goto("/");

    await expect(page).not.toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: /open profile menu/i })).toBeVisible();
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toMatch(/token/i);
    expect(withToken).toEqual([]);
  });

  test("after a single sign-on, asks for the authenticator code and sends it to the BFF", async ({ page }) => {
    await mockConfig(page);
    await installAdminShellMocks(page);
    await mockBffSession(page, false, true);
    await page.route("**/bff/sso/two-factor", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ isSignedIn: true }) }),
    );
    await mockMe(page, TEST_USER);

    await page.goto("/login");
    await page.getByLabel("Authentication code").fill("123456");
    const sent = page.waitForRequest((r) => r.url().endsWith("/bff/sso/two-factor"));
    await page.getByRole("button", { name: /^verify$/i }).click();
    const request = await sent;
    expect(request.postDataJSON()).toEqual({ code: "123456" });
    expect(request.headers()["x-csrf"]).toBe("1");
    await expect(page).not.toHaveURL(/\/login$/);
  });
});
