import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const directory = "test-results/project-cli-live-20261201";
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, recordVideo: { dir: directory } });
const page = await context.newPage();
try {
  await page.goto("http://127.0.0.1:3000/extensions/azure-devops-platform?project=test");
  await expect(page.getByRole("heading", { name: "Azure DevOps", exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText("Azure CLI 安裝並執行於此 Project 的遠端 runtime 容器。", { exact: false })).toBeVisible();
  await page.getByText("Azure DevOps 登入與預設設定（選用）", { exact: true }).click();
  await expect(page.locator("[data-organization]")).toHaveValue("doublecash");
  await page.getByRole("button", { name: "重新檢查", exact: true }).click();
  await expect(page.getByText(/尚未登入/)).toBeVisible({ timeout: 30000 });
  await page.goto("http://127.0.0.1:3000/extensions/google-cloud-platform?project=test");
  await expect(page.getByRole("heading", { name: "Google Cloud Platform", exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText("gcloud 安裝並執行於此 Project 的遠端 runtime 容器。", { exact: false })).toBeVisible();
  await expect(page.locator("[data-status]")).toContainText("尚未登入", { timeout: 30000 });
  await expect(page.getByRole("button", { name: "使用 Google 帳戶登入", exact: true })).toBeEnabled();
  console.log("PASS: real installed Azure/GCP settings pages use remote Project status, preserve Azure Organization, and offer Browser Remote login");
} finally {
  await context.close();
  await browser.close();
  console.log("Video:", await page.video()?.path());
}
