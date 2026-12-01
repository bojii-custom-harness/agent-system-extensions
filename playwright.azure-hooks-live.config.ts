import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./packages/azure-devops-platform/tests", testMatch: "hooks-live.spec.ts",
  workers: 1, fullyParallel: false, timeout: 240_000,
  outputDir: `test-results/azure-hooks-live-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  use: { headless: true, video: "on", baseURL: process.env.HOOK_LIVE_WEB || "http://127.0.0.1:3000" },
});
