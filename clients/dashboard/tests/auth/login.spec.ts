import { expect, test } from "@playwright/test";
import { mockJsonResponse, mockProblemDetails } from "../helpers/api-mocks";
import { mockBffSession } from "../helpers/auth-seed";

// The dashboard login page (rebuilt to the dentalOS card layout): Trislab logo
// lockup + "Multi-tenant SaaS starter" caption, email/password card (users are
// global: the server opens the account's tenant, or asks for a choice), and a
// demoMode-gated "Step into any role" picker that signs in instantly.

/** A sign-in through the BFF: it keeps the tokens in its session and answers the rest. */
const TOKEN_RESPONSE = {
  tenant: "acme",
  tenantSelectionRequired: false,
};

/** An account in two tenants with no default: the sign-in answers a choice instead of tokens. */
const CHOICE_RESPONSE = {
  tenantSelectionRequired: true,
  selectionToken: "selection-token",
  tenants: [
    { id: "acme", name: "Acme Corp", isDefault: false },
    { id: "globex", name: "Globex", isDefault: false },
  ],
};

/** Force the runtime config so demoMode is deterministic per test, and start signed out. */
async function setConfig(page: import("@playwright/test").Page, demoMode: boolean) {
  await mockBffSession(page, false);
  await page.route("**/config.json", (route) =>
    route.fulfill({
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ PUBLIC_DEFAULT_TENANT: "root", PUBLIC_DEMO_MODE: String(demoMode) }),
    }),
  );
}

test.describe("login — page chrome", () => {
  test.beforeEach(async ({ page }) => {
    await setConfig(page, true);
  });

  test("renders the Trislab logo lockup with the multi-tenant starter caption", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText("Trislab").first()).toBeVisible();
    await expect(page.getByText(/Multi-tenant SaaS starter/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
    await expect(page.getByText(/sign in to your account/i)).toBeVisible();
  });

  test("renders the email + password fields and no tenant field", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("Tenant")).toHaveCount(0);
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /forgot/i })).toHaveAttribute("href", "/forgot-password");
  });

  test("password visibility toggle flips the input type", async ({ page }) => {
    await page.goto("/login");
    const pwd = page.getByLabel("Password", { exact: true });
    await expect(pwd).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: /show password/i }).click();
    await expect(pwd).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: /hide password/i }).click();
    await expect(pwd).toHaveAttribute("type", "password");
  });

  test("submit is disabled until email + password are filled", async ({ page }) => {
    await page.goto("/login");
    const submit = page.getByRole("button", { name: /^sign in$/i });
    await expect(submit).toBeDisabled();
    await page.getByLabel("Email").fill("alice@acme.com");
    await page.getByLabel("Password", { exact: true }).fill("secret123");
    await expect(submit).toBeEnabled();
  });
});

test.describe("login — manual sign in", () => {
  test.beforeEach(async ({ page }) => {
    await setConfig(page, true);
    await mockJsonResponse(page, "**/api/v1/identity/token/issue", TOKEN_RESPONSE);
  });

  test("POSTs the credentials with no tenant header", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("alice@acme.com");
    await page.getByLabel("Password", { exact: true }).fill("Password123!");

    const reqPromise = page.waitForRequest(
      (r) => r.url().includes("/api/v1/identity/token/issue") && r.method() === "POST",
    );
    const reread = page.waitForRequest((r) => r.url().endsWith("/api/v1/identity/me"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const req = await reqPromise;

    expect(req.headers().tenant).toBeUndefined();
    // The BFF names the app and adds the CSRF check's header; the page sends no app and no token.
    expect(req.headers()["x-trislab-app"]).toBeUndefined();
    expect(req.headers()["x-csrf"]).toBe("1");
    expect(JSON.parse(req.postData() ?? "{}")).toMatchObject({
      email: "alice@acme.com",
      password: "Password123!",
    });
    // The BFF keeps the session; the app asks who signed in.
    await reread;
  });

  test("surfaces a server error without leaving the page", async ({ page }) => {
    await mockProblemDetails(page, "**/api/v1/identity/token/issue", 401, {
      title: "Unauthorized",
      detail: "Invalid credentials.",
    });
    await page.goto("/login");
    await page.getByLabel("Email").fill("alice@acme.com");
    await page.getByLabel("Password", { exact: true }).fill("wrongpw");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page.getByRole("alert")).toContainText(/invalid credentials/i);
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });
});

test.describe("login — an account in several tenants", () => {
  test.beforeEach(async ({ page }) => {
    await setConfig(page, false);
    await mockJsonResponse(page, "**/api/v1/identity/token/issue", CHOICE_RESPONSE);
  });

  test("asks which tenant to open, then sends the choice with the selection token", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/identity/token/select", { ...TOKEN_RESPONSE, tenant: "globex" });
    await page.goto("/login");
    await page.getByLabel("Email").fill("sam@example.com");
    await page.getByLabel("Password", { exact: true }).fill("Password123!");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page.getByRole("heading", { name: /choose an organisation/i })).toBeVisible();
    await expect(page.getByText("sam@example.com")).toBeVisible();
    await page.getByRole("radio", { name: /globex/i }).check();
    await page.getByRole("checkbox", { name: /open this one directly next time/i }).check();

    const reqPromise = page.waitForRequest(
      (r) => r.url().includes("/api/v1/identity/token/select") && r.method() === "POST",
    );
    const reread = page.waitForRequest((r) => r.url().endsWith("/api/v1/identity/me"));
    await page.getByRole("button", { name: /^continue$/i }).click();
    const req = await reqPromise;

    expect(JSON.parse(req.postData() ?? "{}")).toEqual({
      selectionToken: "selection-token",
      tenant: "globex",
      setDefault: true,
    });
    await reread;
  });

  test("back returns to the password form", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("sam@example.com");
    await page.getByLabel("Password", { exact: true }).fill("Password123!");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await page.getByRole("button", { name: /back to sign in/i }).click();
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });
});

test.describe("login — demo account picker", () => {
  test("the demo button is hidden when demoMode is off", async ({ page }) => {
    await setConfig(page, false);
    await page.goto("/login");
    await expect(page.getByRole("button", { name: /sign in with a demo account/i })).toHaveCount(0);
  });

  test("opens the 'Step into any role' dialog and lists demo tenants", async ({ page }) => {
    await setConfig(page, true);
    await page.goto("/login");
    await page.getByRole("button", { name: /sign in with a demo account/i }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: /step into any role/i })).toBeVisible();
    await expect(dialog.getByText(/live demo/i)).toBeVisible();
    // Tenant rail — scope to the nav so we don't collide with user rows.
    const rail = dialog.getByRole("navigation", { name: /demo tenants/i });
    await expect(rail.getByRole("button", { name: /trislab/i })).toBeVisible();
    await expect(rail.getByRole("button", { name: /example/i })).toBeVisible();
    // The product admin signs in to the admin console only, so the root tenant is not offered here.
    await expect(rail.getByRole("button", { name: /root/i })).toHaveCount(0);
  });

  test("switching tenant swaps the user list", async ({ page }) => {
    await setConfig(page, true);
    await page.goto("/login");
    await page.getByRole("button", { name: /sign in with a demo account/i }).click();
    const dialog = page.getByRole("dialog");
    const rail = dialog.getByRole("navigation", { name: /demo tenants/i });

    // Trislab is active first → its default member shows.
    await expect(dialog.getByText("user@trislab.com")).toBeVisible();
    await rail.getByRole("button", { name: /example/i }).click();
    await expect(dialog.getByText("admin@example.com")).toBeVisible();
  });

  test("tapping a demo user signs in instantly with that account's tenant", async ({ page }) => {
    await setConfig(page, true);
    await mockJsonResponse(page, "**/api/v1/identity/token/issue", TOKEN_RESPONSE);
    await page.goto("/login");
    await page.getByRole("button", { name: /sign in with a demo account/i }).click();
    const dialog = page.getByRole("dialog");
    const rail = dialog.getByRole("navigation", { name: /demo tenants/i });

    await rail.getByRole("button", { name: /trislab/i }).click();

    const reqPromise = page.waitForRequest(
      (r) => r.url().includes("/api/v1/identity/token/issue") && r.method() === "POST",
    );
    await dialog.getByRole("button", { name: /admin@trislab\.com/i }).click();
    const req = await reqPromise;

    expect(req.headers().tenant).toBe("trislab");
    expect(JSON.parse(req.postData() ?? "{}")).toMatchObject({ email: "admin@trislab.com" });
  });
});
