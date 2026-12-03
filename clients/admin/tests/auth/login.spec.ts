import { expect, test } from "@playwright/test";
import { mockJsonResponse, mockProblemDetails } from "../helpers/api-mocks";
import { mockBffSession, mockMe, TEST_USER } from "../helpers/auth-seed";

// LoginPage is the PUBLIC root-operator sign-in. We deliberately do NOT seed
// an authed session here — a seeded session makes <LoginPage> redirect away
// (Navigate to "/") and the form never renders.
//
// The login form posts to /api/v1/identity/token/issue through the console's BFF,
// with `X-CSRF` and a body of { email, password }; the BFF names the app
// (`X-Trislab-App: admin`) and keeps the tokens. Users are global and a product
// admin always opens root, so there is no tenant field or header. See src/auth/api.ts.

/** A sign-in through the BFF: it keeps the tokens in its session and answers the rest. */
const TOKEN_RESPONSE = {
  tenant: "root",
  tenantSelectionRequired: false,
};

test.describe("admin login", () => {
  test.beforeEach(async ({ page }) => {
    await mockBffSession(page, false);
  });

  test("renders the Trislab brand lockup + the welcome form", async ({ page }) => {
    await page.goto("/login");

    // Brand lockup: the monogram, the Trislab wordmark, and the
    // "Platform Admin" divider label that marks this as the operator app.
    await expect(page.getByText("Trislab").first()).toBeVisible();
    await expect(page.getByText("Platform Admin").first()).toBeVisible();

    // Card heading.
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    // Form fields (plain labels). Password is exact — a "Show password"
    // toggle button shares the substring otherwise.
    await expect(page.getByLabel("Tenant")).toHaveCount(0);
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();

    // Submit (exact — the dev demo button also contains "Sign in") + forgot link.
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Forgot?" })).toBeVisible();
  });

  test("manual sign-in posts to token/issue with the admin app header and no tenant", async ({
    page,
  }) => {
    await mockJsonResponse(page, "**/api/v1/identity/token/issue", TOKEN_RESPONSE);

    await page.goto("/login");

    await page.getByLabel("Email").fill("operator@root.example");
    await page.getByLabel("Password", { exact: true }).fill("Sup3rSecret!");

    const reqPromise = page.waitForRequest(
      (r) =>
        r.url().includes("/api/v1/identity/token/issue") && r.method() === "POST",
      { timeout: 5_000 },
    );
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const req = await reqPromise;

    // The BFF names the app and the page sends no token; unsafe calls carry X-CSRF.
    expect(req.headers()["x-trislab-app"]).toBeUndefined();
    expect(req.headers()["authorization"]).toBeUndefined();
    expect(req.headers()["x-csrf"]).toBe("1");
    expect(req.headers().tenant).toBeUndefined();

    const body = JSON.parse(req.postData() ?? "{}");
    expect(body.email).toBe("operator@root.example");
    expect(body.password).toBe("Sup3rSecret!");
  });

  test("surfaces a 401 from token/issue and stays on /login", async ({ page }) => {
    await mockProblemDetails(page, "**/api/v1/identity/token/issue", 401, {
      title: "Unauthorized",
      detail: "Invalid credentials.",
    });

    await page.goto("/login");
    await page.getByLabel("Email").fill("operator@root.example");
    await page.getByLabel("Password", { exact: true }).fill("wrong-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect(page.getByText("Invalid credentials.")).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("refuses a session of another tenant than root, signs it out and stays on /login", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/identity/token/issue", { ...TOKEN_RESPONSE, tenant: "acme" });
    await mockMe(page, { ...TEST_USER, sub: "u1", email: "admin@acme.example", tenant: "acme" });
    await page.route("**/api/v1/identity/permissions", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
    );
    const signedOut = page.waitForRequest((r) => r.url().endsWith("/bff/logout") && r.method() === "POST");

    await page.goto("/login");
    await page.getByLabel("Email").fill("admin@acme.example");
    await page.getByLabel("Password", { exact: true }).fill("Sup3rSecret!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect(page.getByText("This console is for the operator only.", { exact: false })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await signedOut;
  });

  test("refuses an account that is asked to choose a tenant (a tenant account, never an operator)", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/identity/token/issue", {
      tenantSelectionRequired: true,
      selectionToken: "sel",
      tenants: [
        { id: "acme", name: "Acme", isDefault: false },
        { id: "globex", name: "Globex", isDefault: false },
      ],
    });

    await page.goto("/login");
    await page.getByLabel("Email").fill("sam@example.com");
    await page.getByLabel("Password", { exact: true }).fill("Sup3rSecret!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect(page.getByText("This console is for the operator only.", { exact: false })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("DEV demo dialog lists the superadmin account and signs in on pick", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/identity/token/issue", TOKEN_RESPONSE);
    await page.goto("/login");

    // The dev server runs in DEV, so the demo affordance is rendered. It now
    // opens a dialog account picker (the old inline "callout" was replaced).
    await page.getByRole("button", { name: "Sign in with a demo account" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("superadmin@root.com")).toBeVisible();

    // Picking the account fills the creds and signs in instantly — assert the
    // resulting token/issue POST carries the demo email.
    const reqPromise = page.waitForRequest(
      (r) =>
        r.url().includes("/api/v1/identity/token/issue") && r.method() === "POST",
      { timeout: 5_000 },
    );
    await dialog.getByRole("button", { name: /SuperAdmin/ }).click();
    const req = await reqPromise;

    const body = JSON.parse(req.postData() ?? "{}");
    expect(body.email).toBe("superadmin@root.com");
  });
});
