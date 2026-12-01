import { defineConfig } from "@playwright/test";

export default defineConfig({
  expect: { timeout: 5_000 },
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: false,
  reporter: [["list"]],
  testDir: "./packages/google-cloud-platform/tests",
  testMatch: "google-cloud-platform-login.spec.ts",
  timeout: 30_000,
  use: {
    video: process.env.PLAYWRIGHT_RECORD_VIDEO === "1" ? "on" : "retain-on-failure",
    baseURL: "http://127.0.0.1:5174",
    headless: true,
  },
  workers: 1,
});
