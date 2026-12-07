import { expect, test, type Page } from "@playwright/test";
import { mockJsonResponse } from "../helpers/api-mocks";
import { mockBffSession, seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { grantPermissions, installShellMocks, paged } from "../helpers/shell-mocks";

// The identity pages are module-identity's (D-46): the dashboard mounts them under /identity, behind its own layout
// and gates, on one session (framework-ui's SessionProvider) and one API client through the BFF. The package tests
// its pages itself; this checks the dashboard's side: the routes, the gates, the texts loading, and no token.

const ADMIN = [
  "Permissions.Users.View",
  "Permissions.Users.Update",
  "Permissions.Roles.Update",
  "Permissions.Groups.Update",
  "Permissions.Sessions.ViewAll",
  "Permissions.SignInPolicy.View",
];

async function signIn(page: Page, perms: string[]) {
  await seedAuthedSession(page, TEST_USER);
  await installShellMocks(page);
  await grantPermissions(page, perms);
  const withToken: string[] = [];
  page.on("request", (r) => {
    if (r.headers()["authorization"]) withToken.push(r.url());
  });
  return withToken;
}

test("the users page is module-identity's, under the dashboard's shell, with no token", async ({ page }) => {
  const withToken = await signIn(page, ADMIN);
  await mockJsonResponse(page, "**/api/v1/identity/users/search**", paged([]));
  // module-identity 0.18.0 still reads the list as an array; with the framework fix (tl-framework #85) it is paged([]).
  await mockJsonResponse(page, /\/api\/v1\/identity\/invitations(\?|$)/, []);
  await mockJsonResponse(page, /\/api\/v1\/identity\/roles(\?|$)/, paged([]));
  const searched = page.waitForRequest((r) => r.url().includes("/api/v1/identity/users/search"));

  await page.goto("/identity/users");

  await expect(page.getByRole("heading", { name: "Users", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Invite user" }).first()).toBeVisible();
  // The dashboard's sidebar is still there around it.
  await expect(page.getByRole("button", { name: /open profile menu/i })).toBeVisible();
  await searched;
  expect(withToken).toEqual([]);
});

test("the roles and groups pages are mounted", async ({ page }) => {
  await signIn(page, ADMIN);
  await mockJsonResponse(page, /\/api\/v1\/identity\/roles(\?|$)/, paged([]));
  await mockJsonResponse(page, "**/api/v1/identity/groups**", []);

  await page.goto("/identity/roles");
  await expect(page.getByRole("heading", { name: "Roles", level: 1 })).toBeVisible();

  await page.goto("/identity/groups");
  await expect(page.getByRole("heading", { name: "Groups", level: 1 })).toBeVisible();
});

test("the tenant's sessions moved under /identity, and an old link still lands there", async ({ page }) => {
  await signIn(page, ADMIN);
  await mockJsonResponse(page, "**/api/v1/identity/sessions?**", paged([]));

  await page.goto("/system/sessions");

  await expect(page).toHaveURL(/\/identity\/sessions$/);
  await expect(page.getByRole("heading", { name: "Active sessions", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sessions" })).toBeVisible();
});

test("the sign-in policy page is in the menu for who may see it", async ({ page }) => {
  await signIn(page, ADMIN);
  await mockJsonResponse(page, "**/api/v1/identity/sign-in-policy", { requiredSsoProvider: null, providers: ["entra"] });

  await page.goto("/identity/sign-in-policy");

  await expect(page.getByText("Required sign-in")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign-in policy" })).toHaveCount(1);
});

test("a Basic member sees none of the identity pages in the menu", async ({ page }) => {
  await signIn(page, []);

  await page.goto("/");

  await expect(page.getByRole("button", { name: /open profile menu/i })).toBeVisible();
  for (const name of ["Users", "Roles", "Groups", "Sessions", "Sign-in policy"]) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  }
});

test("the account's security is module-identity's, in the settings", async ({ page }) => {
  await signIn(page, []);
  await mockJsonResponse(page, "**/api/v1/identity/profile", {
    id: TEST_USER.sub,
    email: TEST_USER.email,
    isActive: true,
    emailConfirmed: true,
    twoFactorEnabled: false,
  });
  await mockJsonResponse(page, "**/api/v1/identity/sessions/me", []);
  await mockJsonResponse(page, "**/api/v1/identity/sso-links", []);

  await page.goto("/settings/security");

  await expect(page.getByText("Password", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Two-factor authentication").first()).toBeVisible();
});

test("the invitation link opens signed out, as module-identity's page", async ({ page }) => {
  await mockBffSession(page, false);

  await page.goto("/accept-invitation");

  await expect(page.getByText(/missing its token/i)).toBeVisible();
});
