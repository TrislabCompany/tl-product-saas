import { expect, test } from "@playwright/test";

// D-48: the app installs framework-ui's reporter at start-up, so an error the browser hits reaches the BFF's
// /bff/client-errors (CSRF header, small JSON body) and, from there, the logs. Nothing else is sent.

test.describe("front-end error reporting", () => {
  test("an uncaught error is posted to /bff/client-errors", async ({ page }) => {
    await page.route("**/bff/client-errors", (route) => route.fulfill({ status: 204 }));

    await page.goto("/login");
    await expect(page.locator("input").first()).toBeVisible({ timeout: 20_000 });

    const posted = page.waitForRequest((req) => new URL(req.url()).pathname === "/bff/client-errors");
    await page.evaluate(() => {
      setTimeout(() => {
        throw new Error("reporter-installed-check");
      }, 0);
    });

    const request = await posted;
    expect(request.method()).toBe("POST");
    expect(request.headers()["x-csrf"]).toBe("1");
    expect(request.postDataJSON()).toMatchObject({
      message: "reporter-installed-check",
      source: "window-error",
      route: "/login",
    });
  });
});
