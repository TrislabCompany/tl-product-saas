import { expect, test, type Page } from "@playwright/test";
import { mockJsonResponse } from "../helpers/api-mocks";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { grantPermissions, installShellMocks, paged } from "../helpers/shell-mocks";

// The API keys settings tab: the tenant's service accounts and their keys (D-46). A key's secret is shown once,
// right after it is created; the page keeps it nowhere else.

const VIEW = "Permissions.ServiceAccounts.View";
const MANAGE = "Permissions.ServiceAccounts.Manage";
const MANAGE_ROLES = "Permissions.Users.ManageRoles";

const KEY = {
  id: "key-1",
  name: "ci",
  prefix: "abcd1234",
  createdOnUtc: "2026-11-01T10:00:00Z",
  expiresAtUtc: "2099-01-01T00:00:00Z",
  lastUsedAtUtc: null,
  revokedAtUtc: null,
};

const ACCOUNT = {
  id: "sa-1",
  name: "billing-sync",
  isActive: true,
  createdOnUtc: "2026-11-01T09:00:00Z",
  roles: ["Basic"],
  keys: [KEY],
};

async function openApiKeys(page: Page, perms: string[], accounts: unknown[] = [ACCOUNT]) {
  await seedAuthedSession(page, TEST_USER);
  await installShellMocks(page);
  await grantPermissions(page, perms);
  await mockJsonResponse(page, "**/api/v1/identity/service-accounts", accounts);
  await page.goto("/settings/api-keys");
}

test("lists the service accounts with their roles and keys, and no secret", async ({ page }) => {
  await openApiKeys(page, [VIEW]);

  const account = page.getByRole("listitem", { name: "billing-sync" });
  await expect(account).toBeVisible();
  await expect(account.getByText("Basic")).toBeVisible();
  await expect(account.getByText("tlk_abcd1234_…")).toBeVisible();
  // Reading only: no way to change anything.
  await expect(page.getByRole("button", { name: "New service account" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
});

test("without ServiceAccounts.View the tab is gone and the page is refused", async ({ page }) => {
  let asked = false;
  page.on("request", (r) => {
    if (r.url().includes("/service-accounts")) asked = true;
  });
  await openApiKeys(page, []);

  await expect(page.getByRole("link", { name: /API keys/ })).toHaveCount(0);
  await expect(page.getByText("billing-sync")).toHaveCount(0);
  expect(asked).toBe(false);
});

test("creates a service account with the chosen roles", async ({ page }) => {
  await mockJsonResponse(page, /\/api\/v1\/identity\/roles(\?|$)/, paged([
    { id: "r1", name: "Basic", description: null, permissions: null },
    { id: "r2", name: "Admin", description: null, permissions: null },
  ]));
  await openApiKeys(page, [VIEW, MANAGE, MANAGE_ROLES], []);
  const created: unknown[] = [];
  await page.route("**/api/v1/identity/service-accounts", async (route) => {
    if (route.request().method() === "POST") {
      created.push(route.request().postDataJSON());
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ...ACCOUNT, keys: [] }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });

  await page.getByRole("button", { name: "New service account" }).click();
  await page.getByLabel("Name").fill("billing-sync");
  await page.getByRole("checkbox", { name: "Basic" }).check();
  await page.getByRole("dialog").getByRole("button", { name: "New service account" }).click();

  await expect.poll(() => created).toEqual([{ name: "billing-sync", roles: ["Basic"] }]);
});

test("a new key's secret is shown once, and gone when the dialog closes", async ({ page }) => {
  await openApiKeys(page, [VIEW, MANAGE]);
  let body: unknown = null;
  await page.route("**/api/v1/identity/service-accounts/sa-1/keys", async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ key: { ...KEY, id: "key-2", name: "deploy" }, secret: "tlk_abcd9999_s3cr3t" }),
    });
  });

  await page.getByRole("button", { name: "New key" }).click();
  await page.getByLabel("Key name").fill("deploy");
  await page.getByRole("button", { name: "365 days" }).click();
  await page.getByRole("button", { name: "Create key" }).click();

  await expect(page.getByTestId("api-key-secret")).toHaveText("tlk_abcd9999_s3cr3t");
  expect(body).toEqual({ name: "deploy", expiresInDays: 365 });
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain("s3cr3t");

  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("tlk_abcd9999_s3cr3t")).toHaveCount(0);
});

test("revokes a key after a confirmation", async ({ page }) => {
  await openApiKeys(page, [VIEW, MANAGE]);
  const revoked: string[] = [];
  await page.route("**/api/v1/identity/service-accounts/sa-1/keys/key-1", async (route) => {
    revoked.push(route.request().method());
    await route.fulfill({ status: 204 });
  });
  page.on("dialog", (dialog) => void dialog.accept());

  await page.getByRole("button", { name: "Revoke" }).click();

  await expect.poll(() => revoked).toEqual(["DELETE"]);
});
