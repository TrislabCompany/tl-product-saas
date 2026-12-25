import { defineConfig } from "@playwright/test";

// The acceptance tests of the starter's own steps (docs/plan/). A product made from it does not get them.
export default defineConfig({
  testDir: ".",
  forbidOnly: !!process.env.CI,
});
