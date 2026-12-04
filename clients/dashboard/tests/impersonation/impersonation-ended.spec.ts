// E2E coverage for the impersonation-revoked terminal flow.
//
// When the impersonated user takes the approval back, or the impersonation
// ends, mid-session, the API answers the BFF's calls with a 401. A global
// query/mutation error hook (query-client.ts → isImpersonationRevokedError)
// routes to the dedicated /impersonation-ended page instead of leaving a dead
// error banner under a half-loaded dashboard.
//
// Browser: chromium only, run against the built app (playwright.config.ts).

import { expect, test } from "@playwright/test";
import { mockProblemDetails } from "../helpers/api-mocks";
import {
  IMPERSONATED_USER,
  OPERATOR_ACTOR,
  seedImpersonationSession,
} from "../helpers/auth-seed";
import { installShellMocks, grantPermissions } from "../helpers/shell-mocks";

test.beforeEach(async ({ page }) => {
  await seedImpersonationSession(page, IMPERSONATED_USER, OPERATOR_ACTOR);
  await installShellMocks(page);
  await grantPermissions(page, ["Permissions.Catalog.Products.View"]);
});

test.describe("impersonation revoked mid-session", () => {
  test("a 401 on an impersonation session routes to the terminal page", async ({ page }) => {
    // The products list 401s the moment the grant is revoked. Only a dev build
    // would show the JwtBearer rejection reason; the tests run the production build.
    await mockProblemDetails(page, "**/api/v1/catalog/products**", 401, {
      title: "Unauthorized",
      detail: "Authentication is required to access this resource.",
    });

    await page.goto("/catalog/products");

    // Lands on the dedicated terminal page rather than showing an inline
    // error band under the half-loaded catalog.
    await expect(page).toHaveURL(/\/impersonation-ended$/);
    await expect(
      page.getByRole("heading", { name: /impersonation ended/i }),
    ).toBeVisible();
    await expect(
      page.getByText(/revoked or has expired/i),
    ).toBeVisible();
  });

  test("'Back to sign in' ends the session in the BFF and routes to /login", async ({ page }) => {
    await mockProblemDetails(page, "**/api/v1/catalog/products**", 401, {
      title: "Unauthorized",
      detail: "Authentication is required to access this resource.",
    });

    await page.goto("/catalog/products");
    await expect(page).toHaveURL(/\/impersonation-ended$/);

    const signedOut = page.waitForRequest((r) => r.url().endsWith("/bff/logout") && r.method() === "POST");
    await page.getByRole("button", { name: /back to sign in/i }).click();

    await expect(page).toHaveURL(/\/login$/);
    // The BFF drops its session, so a stale one can't bounce the user straight back into a 401 loop.
    expect((await signedOut).headers()["x-csrf"]).toBe("1");
  });
});
