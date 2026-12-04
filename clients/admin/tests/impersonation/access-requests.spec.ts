import { expect, test, type Page } from "@playwright/test";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { installAdminShellMocks, ADMIN_PERMS, paged } from "../helpers/shell-mocks";
import { mockJsonResponse } from "../helpers/api-mocks";

// Impersonation only reads and needs the user's approval (D-44): the operator requests access with a reason,
// the user answers in the dashboard, and only an approved request starts, once, from the tenant's page.

const TENANT_ID = "acme";

const TENANT = {
  id: TENANT_ID,
  name: "Acme Corp",
  adminEmail: "admin@acme.com",
  isActive: true,
  validUpto: "2027-01-01T00:00:00Z",
  issuer: "tl.demo.acme",
};

const ALICE = {
  id: "u-alice",
  userName: "alice",
  email: "alice@acme.com",
  firstName: "Alice",
  lastName: "Smith",
  isActive: true,
  emailConfirmed: true,
};

const request = (over: Record<string, unknown>) => ({
  id: "req-1",
  actorUserId: TEST_USER.sub,
  actorUserName: "rootadmin",
  actorTenantId: "root",
  targetUserId: ALICE.id,
  targetUserName: "alice@acme.com",
  targetTenantId: TENANT_ID,
  reason: "Customer ticket 4821",
  requestedAtUtc: "2026-05-23T10:00:00Z",
  expiresAtUtc: "2026-05-24T10:00:00Z",
  answeredAtUtc: null,
  grantId: null,
  status: "Pending",
  ...over,
});

async function openTenantPage(page: Page, perms: readonly string[] = ADMIN_PERMS, sent: unknown[] = []) {
  await seedAuthedSession(page, { ...TEST_USER, permissions: [...perms] });
  await installAdminShellMocks(page, perms);
  await mockJsonResponse(page, "**/api/v1/tenants/theme", { lightPalette: {}, darkPalette: {}, brandAssets: {}, isDefault: true });
  await mockJsonResponse(page, "**/api/v1/identity/impersonation/grants**", []);
  await mockJsonResponse(page, "**/api/v1/identity/users/search**", paged([ALICE]));
  await mockJsonResponse(page, "**/api/v1/identity/users/*/roles**", []);
  await mockJsonResponse(page, `**/api/v1/tenants/${TENANT_ID}/status`, TENANT);
  await mockJsonResponse(page, `**/api/v1/tenants/${TENANT_ID}/provisioning`, null);
  await mockJsonResponse(page, "**/api/v1/identity/impersonation/requests?**", sent, { method: "GET" });
  await page.goto(`/tenants/${TENANT_ID}`);
  await expect(page.getByRole("heading", { name: "Acme Corp" }).first()).toBeVisible({ timeout: 10_000 });
}

test("the dialog asks the user for access with a reason; it starts nothing", async ({ page }) => {
  await openTenantPage(page);
  const posted: Record<string, unknown>[] = [];
  let started = false;
  await page.route("**/api/v1/identity/impersonation/requests", async (route) => {
    posted.push(JSON.parse(route.request().postData() ?? "{}"));
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(request({})) });
  });
  await page.route("**/api/v1/identity/impersonation/start", async (route) => {
    started = true;
    await route.abort();
  });

  await page.getByRole("button", { name: "Request access" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Alice Smith/ }).click();
  await dialog.getByLabel("Reason").fill("Customer ticket 4821");
  await dialog.getByRole("button", { name: "Request read-only access" }).click();

  await expect(page.getByText("Access requested", { exact: true })).toBeVisible();
  expect(posted).toEqual([{ targetUserId: ALICE.id, targetTenantId: TENANT_ID, reason: "Customer ticket 4821" }]);
  expect(started).toBe(false);
  // The dialog no longer offers a session length: that is chosen when an approved request starts.
  await expect(dialog).toBeHidden();
});


// this page: starting waits for the framework (D-46, no token in the browser).
test("a pending request waits; an approved one starts through the BFF and is handed to the dashboard", async ({ page }) => {
  const calls: string[] = [];
  let startBody: unknown;
  await page.route("**/api/v1/identity/impersonation/start", async (route) => {
    calls.push("start");
    startBody = JSON.parse(route.request().postData() ?? "{}");
    // The BFF keeps the token: the page gets no token, only that it started.
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await page.route("**/bff/impersonation/handoff", async (route) => {
    calls.push("handoff");
    expect(JSON.parse(route.request().postData() ?? "{}")).toEqual({ target: "dashboard" });
    // Fail the handoff, so the page stays and shows the error instead of posting a form to another origin.
    await route.fulfill({ status: 502, contentType: "application/problem+json", body: JSON.stringify({ title: "Handoff failed" }) });
  });
  await openTenantPage(page, ADMIN_PERMS, [
    request({ id: "req-approved", status: "Approved", targetUserName: "alice@acme.com" }),
    request({ id: "req-pending", status: "Pending", targetUserName: "bob@acme.com" }),
    request({ id: "req-other", status: "Approved", targetTenantId: "globex", targetUserName: "carol@globex.com" }),
  ]);

  const card = page.locator("section").filter({ hasText: "Access requests" });
  await expect(card.getByText("Waiting for answer")).toBeVisible();
  await expect(card.getByText("Approved", { exact: true })).toBeVisible();
  // Another tenant's request isn't on this tenant's page.
  await expect(card.getByText("carol@globex.com")).toHaveCount(0);
  const start = card.getByRole("button", { name: "Start read-only" });
  await expect(start).toHaveCount(1);
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.getByText("Could not start the impersonation")).toBeVisible();
  // Start first, then the handoff of the BFF; no token is ever in the page.
  expect(calls).toEqual(["start", "handoff"]);
  expect(startBody).toEqual({ requestId: "req-approved", durationMinutes: null });
});

test("without Users.Impersonate there is no request button and no requests card", async ({ page }) => {
  const perms = ADMIN_PERMS.filter((p) => p !== "Permissions.Users.Impersonate");
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/impersonation/requests")) asked.push(r.url());
  });
  await openTenantPage(page, perms, [request({ status: "Approved" })]);

  await expect(page.getByRole("button", { name: "Request access" })).toHaveCount(0);
  await expect(page.getByText("Access requests")).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("the handoff posts the one-time code to the dashboard's BFF in a form, never a token", async ({ page }) => {
  await page.route("**/api/v1/identity/impersonation/start", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route("**/bff/impersonation/handoff", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ url: "http://dashboard.test/bff/impersonation/redeem", code: "one-time-code" }),
    }));
  let redeemBody = "";
  await page.route("http://dashboard.test/bff/impersonation/redeem", async (route) => {
    redeemBody = route.request().postData() ?? "";
    await route.fulfill({ status: 200, contentType: "text/html", body: "<title>dashboard</title>" });
  });
  await openTenantPage(page, ADMIN_PERMS, [request({ id: "req-approved", status: "Approved", targetUserName: "alice@acme.com" })]);

  await page.getByRole("button", { name: "Start read-only" }).click();

  await expect.poll(() => redeemBody).toBe("code=one-time-code");
  expect(redeemBody).not.toMatch(/token/i);
});
