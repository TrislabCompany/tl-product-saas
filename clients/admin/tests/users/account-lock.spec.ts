import { expect, test, type Page } from "@playwright/test";
import { mockJsonResponse, mockProblemDetails } from "../helpers/api-mocks";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { installAdminShellMocks, ADMIN_PERMS } from "../helpers/shell-mocks";

// A product admin locks or unlocks an account in every tenant, with a reason (step 38b): POST
// /identity/accounts/{id}/lock or /unlock, audited in every tenant of the account.

const USER = {
  id: "u-bob",
  userName: "bob.patel",
  firstName: "Bob",
  lastName: "Patel",
  email: "bob.patel@root.com",
  isActive: true,
  emailConfirmed: true,
  isLocked: false,
};
const LOCK_URL = `**/api/v1/identity/accounts/${USER.id}/lock`;
const UNLOCK_URL = `**/api/v1/identity/accounts/${USER.id}/unlock`;

async function openUser(page: Page, user = USER, perms: readonly string[] = ADMIN_PERMS) {
  await seedAuthedSession(page, { ...TEST_USER, permissions: [...perms] });
  await installAdminShellMocks(page, perms);
  await mockJsonResponse(page, `**/api/v1/identity/users/${user.id}`, user);
  await mockJsonResponse(page, `**/api/v1/identity/users/${user.id}/roles`, []);
  await mockJsonResponse(page, `**/api/v1/identity/users/${user.id}/sessions`, []);
  await page.goto(`/users/${user.id}`);
  await expect(page.getByRole("main").getByRole("heading", { name: "Bob Patel" }).first()).toBeVisible({
    timeout: 10_000,
  });
}

function capture(page: Page, url: string) {
  const bodies: Record<string, unknown>[] = [];
  return page
    .route(url, async (route) => {
      bodies.push(JSON.parse(route.request().postData() ?? "{}"));
      await route.fulfill({ status: 204 });
    })
    .then(() => bodies);
}

test("locking posts the reason and closes the dialog", async ({ page }) => {
  await openUser(page);
  const bodies = await capture(page, LOCK_URL);

  await page.getByRole("button", { name: "Lock account" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Lock this account" })).toBeVisible();
  await dialog.getByLabel(/Reason/).fill("Credentials leaked, ticket 4821");
  await dialog.getByRole("button", { name: "Lock account" }).click();

  await expect(page.getByText("Account locked")).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(bodies).toEqual([{ reason: "Credentials leaked, ticket 4821" }]);
});

test("a locked account shows the badge and is unlocked with a reason", async ({ page }) => {
  await openUser(page, { ...USER, isLocked: true });
  const bodies = await capture(page, UNLOCK_URL);

  await expect(page.getByRole("main").getByText("Locked", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Unlock account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Reason/).fill("Owner confirmed by phone");
  await dialog.getByRole("button", { name: "Unlock account" }).click();

  await expect(page.getByText("Account unlocked")).toBeVisible();
  expect(bodies).toEqual([{ reason: "Owner confirmed by phone" }]);
});

test("a short reason never reaches the server", async ({ page }) => {
  await openUser(page);
  let called = false;
  await page.route(LOCK_URL, async (route) => {
    called = true;
    await route.abort();
  });

  await page.getByRole("button", { name: "Lock account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Reason/).fill("x");
  await dialog.getByRole("button", { name: "Lock account" }).click();

  await expect(dialog.getByText("Give a reason of at least 4 characters")).toBeVisible();
  expect(called).toBe(false);
});

test("the server's refusal is shown", async ({ page }) => {
  await openUser(page);
  await mockProblemDetails(page, LOCK_URL, 404, { title: "Not Found", detail: "Account 'u-bob' wasn't found." });

  await page.getByRole("button", { name: "Lock account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Reason/).fill("Credentials leaked");
  await dialog.getByRole("button", { name: "Lock account" }).click();

  await expect(page.getByText("Could not change the lock")).toBeVisible();
  await expect(page.getByText("Account 'u-bob' wasn't found.")).toBeVisible();
});

test("without Users.Lock there is no lock button", async ({ page }) => {
  await openUser(page, USER, ADMIN_PERMS.filter((p) => p !== "Permissions.Users.Lock"));

  await expect(page.getByRole("button", { name: "Lock account" })).toHaveCount(0);
});
