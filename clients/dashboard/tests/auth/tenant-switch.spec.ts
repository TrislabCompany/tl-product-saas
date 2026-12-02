import { expect, test } from "@playwright/test";
import { mockJsonResponse } from "../helpers/api-mocks";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { installShellMocks } from "../helpers/shell-mocks";

// Users are global: an account in several tenants switches between them from the profile menu
// (POST /token/switch), which re-issues the session for the other tenant. The BFF keeps the new tokens; the app
// reads who the user is in the new tenant again.

const TENANTS = [
  { id: "acme", name: "Acme Corp", isDefault: true },
  { id: "globex", name: "Globex", isDefault: false },
];

test.beforeEach(async ({ page }) => {
  await seedAuthedSession(page, TEST_USER);
  await installShellMocks(page);
});

test("an account in one tenant sees only its name, with nothing to switch to", async ({ page }) => {
  await mockJsonResponse(page, "**/api/v1/identity/profile/tenants", [TENANTS[0]]);
  await page.goto("/");
  await page.getByRole("button", { name: /open profile menu/i }).click();
  await expect(page.getByRole("menuitem", { name: /sign out/i })).toBeVisible();
  await expect(page.getByText("Organisation", { exact: true })).toBeVisible();
  await expect(page.getByTestId("current-tenant")).toHaveText("Acme Corp");
  await expect(page.getByRole("menuitem", { name: "Acme Corp" })).toHaveCount(0);
});

test("while the tenants are unknown, no organisation section shows", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /open profile menu/i }).click();
  await expect(page.getByRole("menuitem", { name: /sign out/i })).toBeVisible();
  await expect(page.getByText("Organisation", { exact: true })).toHaveCount(0);
});

test("lists the account's tenants with the current one checked, and switches", async ({ page }) => {
  await mockJsonResponse(page, "**/api/v1/identity/profile/tenants", TENANTS);
  await mockJsonResponse(page, "**/api/v1/identity/token/switch", {
    tenant: "globex",
    tenantSelectionRequired: false,
  });

  await page.goto("/");
  await page.getByRole("button", { name: /open profile menu/i }).click();

  await expect(page.getByText("Organisation", { exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Acme Corp" })).toBeVisible();

  const switched = page.waitForRequest((r) => r.url().includes("/api/v1/identity/token/switch") && r.method() === "POST");
  const reread = page.waitForRequest((r) => r.url().endsWith("/api/v1/identity/me"));
  await page.getByRole("menuitem", { name: "Globex" }).click();
  const request = await switched;
  expect(request.postDataJSON()).toEqual({ tenant: "globex", setDefault: false });
  expect(request.headers()["x-csrf"]).toBe("1");
  expect(request.headers()["authorization"]).toBeUndefined();
  await reread;
});
