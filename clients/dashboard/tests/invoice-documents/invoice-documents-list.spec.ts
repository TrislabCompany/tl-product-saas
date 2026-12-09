import { expect, test } from "@playwright/test";
import { mockJsonResponse } from "../helpers/api-mocks";
import { seedAuthedSession, TEST_USER } from "../helpers/auth-seed";
import { installShellMocks, paged, grantPermissions } from "../helpers/shell-mocks";

const DOCUMENTS = [
  {
    id: "00000000-0000-0000-0000-0000000000b1",
    type: "Invoice",
    status: "Issued",
    number: "RAC-2026-00001",
    customerId: "00000000-0000-0000-0000-0000000000c1",
    customerName: "Example Builders Ltd",
    currency: "EUR",
    issueDate: "2026-11-01",
    dueDate: "2026-11-16",
    paidAtUtc: null,
    totalGross: 366,
    isOverdue: true,
  },
  {
    id: "00000000-0000-0000-0000-0000000000b2",
    type: "Invoice",
    status: "Draft",
    number: null,
    customerId: "00000000-0000-0000-0000-0000000000c2",
    customerName: "Marko Sample",
    currency: "EUR",
    issueDate: null,
    dueDate: null,
    paidAtUtc: null,
    totalGross: 146.4,
    isOverdue: false,
  },
];

test.beforeEach(async ({ page }) => {
  await seedAuthedSession(page, TEST_USER);
  await installShellMocks(page);
  await grantPermissions(page, [
    "Permissions.InvoiceDocuments.Documents.View",
    "Permissions.InvoiceDocuments.Documents.Issue",
    "Permissions.InvoiceDocuments.Documents.MarkPaid",
  ]);
  await mockJsonResponse(page, "**/api/v1/invoice-documents/documents**", paged(DOCUMENTS));
});

test.describe("invoice documents — list page", () => {
  test("shows each document with its number, customer and status, and the actions its state allows", async ({ page }) => {
    await page.goto("/invoicing");

    await expect(page.getByRole("heading", { name: /invoices and quotes/i })).toBeVisible();
    await expect(page.getByText("RAC-2026-00001")).toBeVisible();
    await expect(page.getByText("Example Builders Ltd")).toBeVisible();
    await expect(page.getByText("Overdue", { exact: true })).toBeVisible();
    // The issued invoice can be marked paid and printed; the draft can only be issued.
    await expect(page.getByRole("button", { name: "Mark paid" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Print" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Issue", exact: true })).toHaveCount(1);
    // Without the Create permission there is no "New document" button.
    await expect(page.getByRole("button", { name: /new document/i })).toHaveCount(0);
  });

  test("shows the empty state when there are no documents", async ({ page }) => {
    await mockJsonResponse(page, "**/api/v1/invoice-documents/documents**", paged([]));

    await page.goto("/invoicing");

    await expect(page.getByRole("heading", { name: /no documents yet/i })).toBeVisible();
  });

  test("a user without the view permission sees the forbidden view, not the list", async ({ page }) => {
    await grantPermissions(page, []);

    await page.goto("/invoicing");

    await expect(page.getByTestId("forbidden")).toBeVisible();
    await expect(page.getByRole("heading", { name: "You can't open this page" })).toBeVisible();
    await expect(page.getByText("RAC-2026-00001")).toHaveCount(0);
  });

  test("creating a draft posts one line with the chosen item and quantity, then confirms with a toast", async ({ page }) => {
    await grantPermissions(page, [
      "Permissions.InvoiceDocuments.Documents.View",
      "Permissions.InvoiceDocuments.Documents.Create",
    ]);
    const customerId = "00000000-0000-0000-0000-0000000000c1";
    const itemId = "00000000-0000-0000-0000-0000000000d1";
    await mockJsonResponse(page, "**/api/v1/invoice-documents/customers**", paged([{ id: customerId, name: "Example Builders Ltd" }]));
    await mockJsonResponse(page, "**/api/v1/invoice-documents/items**", paged([{ id: itemId, name: "Consulting" }]));
    let posted: unknown = null;
    await page.route("**/api/v1/invoice-documents/documents", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      posted = JSON.parse(route.request().postData() ?? "null");
      return route.fulfill({ status: 200, contentType: "application/json", body: '"00000000-0000-0000-0000-0000000000b9"' });
    });

    await page.goto("/invoicing");
    await page.getByRole("button", { name: /new document/i }).click();
    await page.getByLabel("Customer").selectOption(customerId);
    await page.getByLabel("Item").selectOption(itemId);
    await page.getByLabel("Quantity").fill("3");
    await page.getByRole("button", { name: "Create draft" }).click();

    await expect.poll(() => posted).toEqual({
      type: "Invoice",
      customerId,
      lines: [{ itemId, quantity: 3 }],
    });
    await expect(page.getByText("Draft created")).toBeVisible();
  });
});
