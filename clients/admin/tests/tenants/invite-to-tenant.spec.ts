import { expect, test, type Page } from "@playwright/test";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { installAdminShellMocks, ADMIN_PERMS } from "../helpers/shell-mocks";
import { mockJsonResponse, mockProblemDetails } from "../helpers/api-mocks";

// A product admin invites an address into a customer tenant in the tenant's name (step 38b): POST
// /identity/tenants/{id}/invitations with a reason. The member joins without roles; the tenant's audit trail records it.

const TENANT_ID = "acme";
const INVITE_URL = `**/api/v1/identity/tenants/${TENANT_ID}/invitations`;

const TENANT = {
  id: TENANT_ID,
  name: "Acme Corp",
  adminEmail: "admin@acme.com",
  isActive: true,
  validUpto: "2027-01-01T00:00:00Z",
  issuer: "tl.demo.acme",
};

async function openTenantPage(page: Page, perms: readonly string[] = ADMIN_PERMS, tenant = TENANT) {
  await seedAuthedSession(page, { ...TEST_USER, permissions: [...perms] });
  await installAdminShellMocks(page, perms);
  await mockJsonResponse(page, "**/api/v1/tenants/theme", { lightPalette: {}, darkPalette: {}, brandAssets: {}, isDefault: true });
  await mockJsonResponse(page, "**/api/v1/identity/impersonation/grants**", []);
  await mockJsonResponse(page, "**/api/v1/identity/impersonation/requests?**", []);
  await mockJsonResponse(page, "**/api/v1/identity/users/search**", { items: [], pageNumber: 1, pageSize: 10, totalCount: 0, totalPages: 0, hasNext: false, hasPrevious: false });
  await mockJsonResponse(page, `**/api/v1/tenants/${TENANT_ID}/status`, tenant);
  await mockJsonResponse(page, `**/api/v1/tenants/${TENANT_ID}/provisioning`, null);
  await page.goto(`/tenants/${TENANT_ID}`);
  await expect(page.getByRole("heading", { name: "Acme Corp" }).first()).toBeVisible({ timeout: 10_000 });
}

async function fillAndSubmit(page: Page, email: string, reason: string) {
  await page.getByRole("button", { name: "Invite a member" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/E-mail address/).fill(email);
  await dialog.getByLabel(/Reason/).fill(reason);
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  return dialog;
}

test("posts the address and reason to the tenant's invitations", async ({ page }) => {
  await openTenantPage(page);
  const bodies: Record<string, unknown>[] = [];
  await page.route(INVITE_URL, async (route) => {
    bodies.push(JSON.parse(route.request().postData() ?? "{}"));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ id: "inv-1", email: "new@acme.com", expiresOnUtc: "2026-12-11T00:00:00Z" }),
    });
  });

  const dialog = await fillAndSubmit(page, "new@acme.com", "Customer asked by ticket 4822");

  await expect(page.getByText("Invitation sent")).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(bodies).toEqual([
    { email: "new@acme.com", reason: "Customer asked by ticket 4822", firstName: null, lastName: null },
  ]);
});

test("a wrong address or a short reason never reaches the server", async ({ page }) => {
  await openTenantPage(page);
  let called = false;
  await page.route(INVITE_URL, async (route) => {
    called = true;
    await route.abort();
  });

  const dialog = await fillAndSubmit(page, "not-an-address", "x");

  await expect(dialog.getByText("Enter a valid e-mail address")).toBeVisible();
  await expect(dialog.getByText("Give a reason of at least 4 characters")).toBeVisible();
  expect(called).toBe(false);
});

test("the server's refusal is shown", async ({ page }) => {
  await openTenantPage(page);
  await mockProblemDetails(page, INVITE_URL, 400, { title: "Bad Request", detail: "The address is already a member." });

  await fillAndSubmit(page, "member@acme.com", "Customer asked again");

  await expect(page.getByText("Could not send the invitation")).toBeVisible();
  await expect(page.getByText("The address is already a member.")).toBeVisible();
});

test("without Users.InviteToTenant there is no button", async ({ page }) => {
  await openTenantPage(page, ADMIN_PERMS.filter((p) => p !== "Permissions.Users.InviteToTenant"));

  await expect(page.getByRole("button", { name: "Invite a member" })).toHaveCount(0);
});

test("an inactive tenant offers no invitation", async ({ page }) => {
  await openTenantPage(page, ADMIN_PERMS, { ...TENANT, isActive: false });

  await expect(page.getByRole("button", { name: "Invite a member" })).toHaveCount(0);
});
