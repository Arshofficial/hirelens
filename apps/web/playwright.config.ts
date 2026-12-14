import { defineConfig } from "@playwright/test";

// One smoke suite for the main flow. The API runs with embedded Postgres (PGlite), the mock
// LLM provider and dev auth, so the test needs no secrets and no network.
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    // Location-aware features read the device time zone; pin it so CI (UTC) behaves like a user in India.
    timezoneId: "Asia/Kolkata",
    trace: "retain-on-failure",
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  webServer: [
    {
      command:
        "rm -rf .data/e2e && npx tsx src/server.ts",
      cwd: "../api",
      env: {
        DATABASE_URL: "pglite://./.data/e2e",
        LOCAL_STORAGE_DIR: "./.data/e2e-uploads",
        LLM_PROVIDER: "mock",
        AUTH_MODE: "dev",
        LOG_LEVEL: "warn",
        PORT: "8787",
        WEB_ORIGINS: "http://localhost:3000",
        JOB_SOURCES: "sample",
        POOL_TICK_MS: "15000",
        LIVE_URL: "http://localhost:8790",
        PAYWALL: "true",
        FREE_KITS: "3",
        LIVE_SECRET: "test-live-secret-123456",
      },
      url: "http://localhost:8787/health",
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Live Apply's cloud browser; every session opens the local test form instead of a real employer site.
      command: "npx tsx src/server.ts",
      cwd: "../live",
      env: {
        PORT: "8790",
        LIVE_SECRET: "test-live-secret-123456",
        LIVE_PROVIDERS: "local",
        LIVE_CHROME_CHANNEL: process.env.PW_CHANNEL ?? "",
        LIVE_TEST_TARGET: "http://localhost:3000/e2e-test-form.html",
      },
      url: "http://localhost:8790/health",
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "node e2e/serve-static.mjs",
      url: "http://localhost:3000",
      timeout: 30_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
