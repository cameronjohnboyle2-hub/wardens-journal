import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir:"./tests-live", workers:1, timeout:180000, expect:{timeout:15000},
  use:{actionTimeout:15000,navigationTimeout:30000,baseURL:process.env.JOURNAL_ORIGIN??"http://127.0.0.1:3000",browserName:"chromium",
    launchOptions:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:undefined},
});
