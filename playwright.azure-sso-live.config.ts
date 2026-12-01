import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./packages/azure-devops-platform/tests", testMatch: "sso-live.spec.ts",
  workers: 1, fullyParallel: false, timeout: 240_000,
  outputDir: `test-results/azure-sso-live-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  use: { headless: true, video: "on", baseURL: process.env.ADO_SSO_WEB || "http://127.0.0.1:3000" },
});
