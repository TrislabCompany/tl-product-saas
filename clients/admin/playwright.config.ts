import { defineConfig, devices } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Playwright config for the admin app. Mirrors the dashboard's setup —
 * tests run against the built app (`vite preview` on `admin_preview` of
 * ports.json) with API calls intercepted via `page.route()`. See clients/admin/tests/ for specs.
 */
// The port `vite preview` serves the built app on (webServer below).
const { ports } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../ports.json"), "utf8"));
const port = Number(process.env.E2E_PORT ?? ports.admin_preview);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  // Assertions get the same budget as actions. Left at the 5s default they were
  // the tightest deadline in the suite — every test ends in a toBeVisible, and
  // under CPU contention the first paint of a lazy route lands past 5s while
  // staying well inside the action and navigation budgets.
  expect: { timeout: 10_000 },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // The tests run against the built app, served by `vite preview` (`npm run e2e:serve`), not the dev server: the
  // dev server sends every module unbundled, and with several workers booting the app at once a page took up to
  // 15 s to load and the specs flaked. The build goes to node_modules/.e2e-dist, so it never replaces your dist/.
  // It is built fresh for every run and never reused, so the tests always see the code in this worktree. The port is
  // `admin_preview` of ports.json, or E2E_PORT: give each worktree that runs the tests at the same time its own port. A server already on
  // the port fails the start instead of being tested by mistake.
  webServer: {
    command: `npm run e2e:serve -- --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
