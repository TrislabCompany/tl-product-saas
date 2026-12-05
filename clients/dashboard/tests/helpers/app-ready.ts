import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The time a step that loads code may take: the app's boot after a navigation, or a lazy chunk such as a language
 * catalog. Measured with 4 workers on a developer machine running two other test suites
 * (tests/i18n/switcher.spec.ts, 90 runs against the built app): median 2.1 s, 90th percentile 6.4 s, max 12.7 s,
 * past the 10 s expect timeout. Only those steps use this; every other step keeps the default timeouts.
 * Keep it the same as the other app's tests/helpers/app-ready.ts.
 */
export const APP_LOAD_TIMEOUT = 20_000;

/**
 * Opens a page and waits until the app says it is ready, not for the browser's `load` event: `ready` is visible, by
 * default the topbar's profile menu, so the signed-in shell is mounted.
 */
export async function openApp(page: Page, path: string, ready?: Locator): Promise<void> {
  await page.goto(path, { waitUntil: "commit" });
  await expect(ready ?? page.getByRole("button", { name: /open profile menu/i })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
}

/**
 * Picks a language in the open profile menu and waits until its catalog has loaded and applied: the framework sets
 * `<html lang>` only then (framework-ui createI18n), and the topbar saves the locale only after that.
 */
export async function chooseLanguage(page: Page, name: string, tag: string): Promise<void> {
  await page.getByRole("menuitem", { name }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", tag, { timeout: APP_LOAD_TIMEOUT });
}
