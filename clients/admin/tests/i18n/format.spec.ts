import { expect, test } from "@playwright/test";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { installAdminShellMocks, ADMIN_PERMS, paged } from "../helpers/shell-mocks";
import { mockJsonResponse } from "../helpers/api-mocks";
import * as intl from "../../src/lib/intl-format";
import { openApp } from "../helpers/app-ready";

// Task 11 — locale-aware Intl formatters (src/lib/format.ts). The formatting itself is in src/lib/intl-format.ts,
// which imports nothing, so the first test calls it here in Node with explicit locales and checks the fallbacks.
// The tests run the built app, which has no source modules to import in the page, so the active-locale path
// (format.ts filling in i18n's language) is checked on rendered pages below.

test.beforeEach(async ({ page }) => {
  await seedAuthedSession(page, { ...TEST_USER, permissions: [...ADMIN_PERMS] });
  await installAdminShellMocks(page);
  await mockJsonResponse(page, "**/api/v1/tenants**", paged([], { totalCount: 0 }));
  await mockJsonResponse(page, "**/api/v1/billing/plans**", []);
  await mockJsonResponse(page, "**/api/v1/billing/invoices**", paged([], { totalCount: 0 }));
});

test.describe("format.ts", () => {
  test("formatters render per explicit locale and fall back safely", () => {
    const out = {
      curPt: intl.formatCurrency(12345.5, "EUR", "sl-SI"),
      curEn: intl.formatCurrency(12345.5, "EUR", "en-US"),
      numPt: intl.formatNumber(1234567.89, "sl-SI"),
      numEn: intl.formatNumber(1234567.89, "en-US"),
      datePt: intl.formatDate("2026-01-15T12:00:00Z", "sl-SI"),
      dateEn: intl.formatDate("2026-01-15T12:00:00Z", "en-US"),
      dateNull: intl.formatDate(null, "en-US"),
      dateBad: intl.formatDate("not-a-date", "en-US"),
      curBad: intl.formatCurrency(10, "NOTACUR", "en-US"),
    };

    // Currency: EUR symbol + locale-specific grouping/decimal separators. The amount has five
    // integer digits because Slovenian does not group four-digit numbers (CLDR minimum grouping).
    expect(out.curPt).toContain("€");
    expect(out.curPt).toContain("12.345,50");
    expect(out.curEn).toContain("12,345.50");

    // Number grouping differs by locale.
    expect(out.numPt).toBe("1.234.567,89");
    expect(out.numEn).toBe("1,234,567.89");

    // Date renders per locale and carries the year; the two locales differ.
    expect(out.datePt).toContain("2026");
    expect(out.dateEn).toContain("2026");
    expect(out.datePt).not.toBe(out.dateEn);

    // Documented fallbacks: nullish -> em dash, unparseable -> echo, bad currency -> amount + code.
    expect(out.dateNull).toBe("—");
    expect(out.dateBad).toBe("not-a-date");
    expect(out.curBad).toBe("10.00 NOTACUR");
  });

  // Every assertion above passes an explicit locale, so `resolveLocale` — the branch every
  // production call site actually takes — was never exercised: replacing it with `() => "en-US"`
  // kept the spec green while sl-SI users saw 1,234,567.89.
  test("formatters follow the active locale with no locale argument", async ({ page }) => {
    // The invoices list formats the amount and the date without a locale argument, so a sl-SI page shows them only
    // if format.ts reads the active language.
    await mockJsonResponse(
      page,
      "**/api/v1/billing/invoices?*",
      paged([
        {
          id: "inv-1",
          tenantId: "acme",
          invoiceNumber: "INV-2026-0001",
          periodYear: 2026,
          periodMonth: 1,
          currency: "EUR",
          subtotalAmount: 1234567.89,
          status: "Draft",
          createdAtUtc: "2026-01-15T12:00:00Z",
          issuedAtUtc: null,
          dueAtUtc: null,
          paidAtUtc: null,
          voidedAtUtc: null,
          notes: null,
          lineItems: [],
        },
      ]),
    );

    // The profile-menu label is itself translated, so wait on something language-neutral.
    await openApp(page, "/billing/invoices?culture=sl-SI", page.locator('html[lang="sl-SI"]'));

    await expect(page.getByText("INV-2026-0001")).toBeVisible();
    await expect(page.getByText(/1\.234\.567,89/).first()).toBeVisible();
    // The date carries its year and no English month name.
    await expect(page.getByText(/2026/).first()).toBeVisible();
    await expect(page.getByText(/\bJan\b/)).toHaveCount(0);
  });

  test("a list count is grouped and pluralized by the locale, not by English rules", async ({ page }) => {
    // Two separate defects met in this one chip. The count reached i18next as a raw number, so a
    // Slovenian UI read "12345" beside currency and dates that were correctly grouped. And the
    // header pluralized by appending "s" to the unit, which is an English rule: "najemnik" + "s"
    // is not a word. Both are the catalog's job now, so both are asserted on the rendered chip.
    await mockJsonResponse(page, "**/api/v1/tenants**", paged([], { totalCount: 12345, pageSize: 20 }));

    await openApp(page, "/tenants?culture=sl-SI", page.locator('html[lang="sl-SI"]'));

    await expect(page.getByText("12.345 najemnikov", { exact: true })).toBeVisible();
    await expect(page.getByText("12.345 najemnikov, registriranih na tej instanci.")).toBeVisible();
  });

  // `resolveLocale` reads `i18n.language` at call time, so a date formatted on a previous render
  // keeps the old locale until something re-renders the component. Nothing in format.ts subscribes
  // to `languageChanged`; what makes the switch reach a mounted list is that every component that
  // formats also calls useTranslation, and that subscription is easy to drop in a refactor with no
  // test noticing. Driving the real switcher against an already-rendered date is what notices.
  test("reformats a date already on screen when the language changes under it", async ({ page }) => {
    let invoiceReads = 0;
    await page.route("**/api/v1/billing/invoices?*", async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      invoiceReads += 1;
      await route.fulfill({
        status: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          paged([
            {
              id: "inv-1",
              tenantId: "acme",
              invoiceNumber: "INV-2026-0001",
              periodYear: 2026,
              periodMonth: 5,
              currency: "USD",
              subtotalAmount: 129.5,
              status: "Draft",
              // Midday UTC so the rendered day is May 1 whatever timezone the runner sits in.
              createdAtUtc: "2026-05-01T12:00:00Z",
              issuedAtUtc: null,
              dueAtUtc: null,
              paidAtUtc: null,
              voidedAtUtc: null,
              notes: null,
              lineItems: [],
            },
          ]),
        ),
      });
    });

    await page.route("**/api/v1/identity/profile", async (route) => {
      if (route.request().method() === "PUT") {
        await route.fulfill({ status: 200 });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "u-test-1",
          firstName: "Root",
          lastName: "Admin",
          phoneNumber: "",
          isActive: true,
          emailConfirmed: true,
          locale: "en-US",
        }),
      });
    });

    await openApp(page, "/billing/invoices");

    const main = page.getByRole("main");
    await expect(main.getByText("INV-2026-0001", { exact: true })).toBeVisible({ timeout: 10_000 });
    // "May 01, 2026" under en-US. The invoice date is the only date this list renders.
    await expect(main).toContainText("May");

    await page.getByRole("button", { name: /open profile menu/i }).click();
    await page.getByRole("menuitem", { name: "Slovenščina" }).click();
    await expect(page.getByText("Jezik", { exact: true })).toBeVisible();

    // "1. maj 2026". Not a remount: the route never changed and the list was read once.
    await expect(main).toContainText("maj");
    await expect(main).not.toContainText("May");
    expect(invoiceReads).toBe(1);
  });
});
