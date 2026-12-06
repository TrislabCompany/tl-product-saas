import { expect, test } from "@playwright/test";
import { mockJsonResponse, mockProblemDetails } from "../helpers/api-mocks";
import { installShellMocks, paged } from "../helpers/shell-mocks";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";

// ── Fixtures: UsageLimitStatusDto ────────────────────────────────────

/** A hard-limited gauge that has reached its limit. */
const PRODUCTS_AT_LIMIT = {
  meterKey: "catalog-products",
  name: "Catalog products",
  mode: "HardLimit",
  used: 12,
  limit: 12,
  allowed: true,
  extraUnitPrice: null,
  currency: null,
};

/** An extra-usage counter past its limit, at a unit price. */
const PAGES_OVER_LIMIT = {
  meterKey: "ai-pages",
  name: "AI pages",
  mode: "ExtraUsage",
  used: 14,
  limit: 10,
  allowed: true,
  extraUnitPrice: 0.5,
  currency: "EUR",
};

/** A meter the plan does not limit. */
const SEATS_UNLIMITED = {
  meterKey: "seats",
  name: "Seats",
  mode: "HardLimit",
  used: 3,
  limit: null,
  allowed: true,
  extraUnitPrice: null,
  currency: null,
};

const SUBSCRIPTION = {
  id: "sub-1",
  tenantId: "acme",
  planId: "plan-free",
  planKey: "free",
  startUtc: new Date(Date.UTC(2026, 0, 1)).toISOString(),
  endUtc: null,
  status: "Active",
};

const STATUS = {
  id: "acme",
  name: "Acme Corp",
  isActive: true,
  validUpto: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
  hasConnectionString: false,
  adminEmail: "admin@acme.com",
  issuer: null,
  plan: "free",
  expiryState: "Active",
  graceEndsUtc: new Date(Date.now() + 97 * 24 * 60 * 60 * 1000).toISOString(),
};

test.beforeEach(async ({ page }) => {
  await seedAuthedSession(page, TEST_USER);
  await installShellMocks(page);
  await mockJsonResponse(page, "**/api/v1/tenants/me/status**", STATUS);
  await mockJsonResponse(page, "**/api/v1/billing/subscriptions/me**", SUBSCRIPTION);
  await mockJsonResponse(page, "**/api/v1/billing/usage**", []);
  await mockJsonResponse(page, "**/api/v1/billing/invoices/me**", paged([]));
});

test.describe("plan limits on the subscription page", () => {
  test("shows each meter's usage against its limit", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/billing/limits/me", [
      PRODUCTS_AT_LIMIT,
      PAGES_OVER_LIMIT,
      SEATS_UNLIMITED,
    ]);

    await page.goto("/subscription");

    await expect(page.getByText("Plan limits", { exact: true })).toBeVisible();

    const products = page.getByTestId("usage-limit-catalog-products");
    await expect(products.getByText("Catalog products")).toBeVisible();
    await expect(products.getByText("12", { exact: true })).toBeVisible();
    await expect(products.getByText("/ 12")).toBeVisible();
    await expect(products.getByText("Limit reached")).toBeVisible();
    await expect(products.getByText("Stops at the limit.")).toBeVisible();

    const pages = page.getByTestId("usage-limit-ai-pages");
    await expect(pages.getByText("+4 extra")).toBeVisible();
    await expect(pages.getByText(/costs .*0\.50.* per extra unit/)).toBeVisible();

    const seats = page.getByTestId("usage-limit-seats");
    await expect(seats.getByText("/ unlimited")).toBeVisible();
    await expect(seats.getByRole("progressbar")).toHaveCount(0);
  });

  test("shows the empty state when the product counts nothing", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/billing/limits/me", []);

    await page.goto("/subscription");

    await expect(page.getByText("No limits to show")).toBeVisible();
  });

  test("shows a load error without breaking the page", async ({ page }) => {
    await mockProblemDetails(page, "**/api/v1/billing/limits/me", 500, { title: "Server error" });

    await page.goto("/subscription");

    await expect(page.getByText(/couldn't load your limits/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /subscription/i })).toBeVisible();
  });

  test("is in Slovenian", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/billing/limits/me", [PRODUCTS_AT_LIMIT, SEATS_UNLIMITED]);

    await page.goto("/subscription?culture=sl-SI");

    await expect(page.getByText("Omejitve paketa", { exact: true })).toBeVisible();
    await expect(page.getByText("Omejitev dosežena")).toBeVisible();
    await expect(page.getByText("/ neomejeno")).toBeVisible();
  });
});
