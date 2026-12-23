import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests-e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: "http://127.0.0.1:3210",
    browserName: "chromium",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {},
  },
  webServer: {
    command: "npm run dev -- --port 3210",
    url: "http://127.0.0.1:3210",
    env: { JOURNAL_DEMO: "1" },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
