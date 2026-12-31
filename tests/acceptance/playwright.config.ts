import { defineConfig } from "@playwright/test";

// The acceptance tests of the starter's own tasks. A product made from it does not get them.
export default defineConfig({
  testDir: ".",
  forbidOnly: !!process.env.CI,
});
