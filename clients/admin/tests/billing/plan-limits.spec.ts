import { expect, test } from "@playwright/test";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { installAdminShellMocks, ADMIN_PERMS } from "../helpers/shell-mocks";
import { mockJsonResponse, mockProblemDetails } from "../helpers/api-mocks";

// A BillingPlanDto with its limits (src/api/billing.ts): "catalog-products" has a limit of 12,
// "ai-pages" has none of its own, "seats" is unlimited.
const PLAN_FREE = {
  id: "plan-free",
  key: "free",
  name: "Free",
  currency: "EUR",
  monthlyBasePrice: 0,
  overageRates: {},
  isActive: true,
  interval: "Monthly",
  annualPrice: null,
  limits: [
    { meterKey: "catalog-products", limit: 12, extraUnitPrice: null },
    { meterKey: "seats", limit: null, extraUnitPrice: null },
  ],
};

// UsageMeterDto: a gauge with a hard limit, an extra-usage counter, and a second hard meter.
const METERS = [
  { key: "catalog-products", name: "Catalog products", mode: "HardLimit", defaultLimit: 100, isGauge: true },
  { key: "ai-pages", name: "AI pages", mode: "ExtraUsage", defaultLimit: 50, isGauge: false },
  { key: "seats", name: "Seats", mode: "HardLimit", defaultLimit: null, isGauge: true },
];

test.beforeEach(async ({ page }) => {
  await seedAuthedSession(page, { ...TEST_USER, permissions: [...ADMIN_PERMS] });
  await installAdminShellMocks(page);
  await mockJsonResponse(page, "**/api/v1/billing/plans?*", [PLAN_FREE]);
  await mockJsonResponse(page, "**/api/v1/billing/meters", METERS);
});

test.describe("plan usage limits", () => {
  test("lists every meter with the plan's current limit", async ({ page }) => {
    await page.goto("/billing/plans");
    await page.getByRole("button", { name: /usage limits of free/i }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: /usage limits: free/i })).toBeVisible();
    await expect(dialog.getByText("Catalog products")).toBeVisible();
    await expect(dialog.getByText("AI pages")).toBeVisible();
    await expect(dialog.getByText("Seats")).toBeVisible();

    // The plan's own limit is shown as "Limited to…" with its amount; a meter it lacks is on Default.
    await expect(dialog.getByLabel("Limit amount")).toHaveValue("12");
    await expect(dialog.locator("#pl-choice-ai-pages")).toContainText("Default");
    await expect(dialog.locator("#pl-choice-seats")).toContainText("Unlimited");
  });

  test("saves the edited limits with PUT, leaving a Default meter out", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/billing/plans/plan-free/limits", '"plan-free"');
    await page.goto("/billing/plans");
    await page.getByRole("button", { name: /usage limits of free/i }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Limit amount").fill("20");
    // The extra-usage meter: a limit of 5 with a price per extra unit.
    await dialog.locator("#pl-choice-ai-pages").click();
    await page.getByRole("menuitem", { name: "Limited to…" }).click();
    await dialog.locator("#pl-limit-ai-pages").fill("5");
    await dialog.locator("#pl-price-ai-pages").fill("0.5");

    const request = page.waitForRequest(
      (r) => r.url().includes("/billing/plans/plan-free/limits") && r.method() === "PUT",
    );
    await dialog.getByRole("button", { name: /save limits/i }).click();

    expect((await request).postDataJSON()).toEqual({
      planId: "plan-free",
      limits: [
        { meterKey: "catalog-products", limit: 20, extraUnitPrice: null },
        { meterKey: "ai-pages", limit: 5, extraUnitPrice: 0.5 },
        { meterKey: "seats", limit: null, extraUnitPrice: null },
      ],
    });
    await expect(page.getByText(/limits of "free" saved/i)).toBeVisible();
  });

  test("hides the extra-unit price on Unlimited and sends it as null", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/billing/plans/plan-free/limits", '"plan-free"');
    await page.goto("/billing/plans");
    await page.getByRole("button", { name: /usage limits of free/i }).click();

    const dialog = page.getByRole("dialog");
    await dialog.locator("#pl-choice-ai-pages").click();
    await page.getByRole("menuitem", { name: "Limited to…" }).click();
    await dialog.locator("#pl-price-ai-pages").fill("0.5");
    await dialog.locator("#pl-choice-ai-pages").click();
    await page.getByRole("menuitem", { name: "Unlimited" }).click();

    await expect(dialog.locator("#pl-price-ai-pages")).toHaveCount(0);

    const request = page.waitForRequest(
      (r) => r.url().includes("/billing/plans/plan-free/limits") && r.method() === "PUT",
    );
    await dialog.getByRole("button", { name: /save limits/i }).click();

    expect((await request).postDataJSON().limits).toContainEqual({
      meterKey: "ai-pages",
      limit: null,
      extraUnitPrice: null,
    });
  });

  test("blocks saving a limit that is not a whole number", async ({ page }) => {
    await page.goto("/billing/plans");
    await page.getByRole("button", { name: /usage limits of free/i }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Limit amount").fill("1.5");

    await expect(dialog.getByText("Enter a whole number, 0 or more.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: /save limits/i })).toBeDisabled();
  });

  test("shows the server's message when saving fails", async ({ page }) => {
    await mockProblemDetails(page, "**/api/v1/billing/plans/plan-free/limits", 400, {
      title: "Bad request",
      detail: "Meter 'no-such-meter' is not declared.",
    });
    await page.goto("/billing/plans");
    await page.getByRole("button", { name: /usage limits of free/i }).click();

    await page.getByRole("dialog").getByRole("button", { name: /save limits/i }).click();

    await expect(page.getByText("Saving the limits failed")).toBeVisible();
    await expect(page.getByText("Meter 'no-such-meter' is not declared.")).toBeVisible();
  });

  test("hides the limits button for a user without Billing.Manage", async ({ page }) => {
    const viewOnly = ADMIN_PERMS.filter((p) => p !== "Permissions.Billing.Manage");
    await seedAuthedSession(page, { ...TEST_USER, permissions: viewOnly });
    await installAdminShellMocks(page, viewOnly);
    await mockJsonResponse(page, "**/api/v1/billing/plans?*", [PLAN_FREE]);

    await page.goto("/billing/plans");

    await expect(page.getByRole("main").getByText("Free", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /usage limits of free/i })).toHaveCount(0);
  });

  test("is in Slovenian", async ({ page }) => {
    await page.goto("/billing/plans?culture=sl-SI");
    await page.getByRole("button", { name: /omejitve porabe: free/i }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: /omejitve porabe: free/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Shrani omejitve" })).toBeVisible();
  });
});
