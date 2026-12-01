import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./packages/azure-devops-platform/tests",
  testMatch: "hooks.spec.ts",
  workers: 1,
  fullyParallel: false,
  timeout: 30_000,
  outputDir: `test-results/azure-hooks-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  use: { headless: true, video: "on" },
});
