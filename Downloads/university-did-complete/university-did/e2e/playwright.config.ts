import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end test of the complete flow across all three portals.
 * It needs the whole system running: PostgreSQL, then `npm run dev` from the project root.
 * If nothing is running, Playwright starts `npm run dev` itself (PostgreSQL must still be up).
 */
export default defineConfig({
  testDir: "./tests",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, trace: "retain-on-failure", screenshot: "only-on-failure", acceptDownloads: true },
  webServer: {
    command: "node scripts/dev.mjs",
    cwd: "..",
    url: "http://localhost:5175",
    reuseExistingServer: true,
    timeout: 240_000,
  },
});
