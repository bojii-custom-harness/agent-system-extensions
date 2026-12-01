import { test, expect } from "@playwright/test";

test("backend SSO opens Microsoft in the common browser and cancels cleanly", async ({ page, context, request }) => {
  test.skip(process.env.ADO_SSO_LIVE !== "1", "Requires deployed backend OAuth capability and CLI image");
  const project = process.env.ADO_SSO_PROJECT || "test";
  const base = `${process.env.ADO_SSO_BFF || "http://127.0.0.1:8001"}/bff/extensions/azure-devops-platform/backend/`;
  const call = async (path: string) => {
    const response = await request.post(`${base}${path}?scope=project&project=${encodeURIComponent(project)}`, { data: {}, timeout: 120_000 });
    expect(response.status(), path).toBe(200); return response.json();
  };
  const previous = await call("status");
  test.skip(previous.authenticated || previous.login === "pending", "Preserve the user's existing login/session");
  await context.addInitScript(() => {
    const install = () => {
      if (!document.documentElement) return false;
      const style = document.createElement("style");
      style.textContent = "input{-webkit-text-security:disc!important;color:transparent!important}";
      document.documentElement.append(style); return true;
    };
    if (!install()) { const observer = new MutationObserver(() => { if (install()) observer.disconnect(); }); observer.observe(document, { childList: true, subtree: true }); }
  });
  let started = false;
  try {
    await page.goto(`/workspace/${project}/extensions/azure-devops-platform`);
    await page.getByText("Azure DevOps 登入與預設設定（選用）", { exact: true }).click();
    await expect(page.getByText("尚未登入 Microsoft Entra。", { exact: true })).toBeVisible({ timeout: 120_000 });
    const popupPromise = page.waitForEvent("popup");
    started = true;
    await page.getByRole("button", { name: "使用 Microsoft 帳號登入", exact: true }).click();
    const popup = await popupPromise;
    await expect.poll(() => /\/browser-remote\/session\/[A-Za-z0-9_-]+\//.test(popup.url()), { timeout: 120_000 }).toBe(true);
    await expect.poll(async () => {
      const response = await request.get(`${popup.url().replace(/\/$/, "")}/api/tabs`);
      if (!response.ok()) return false;
      const value = await response.json();
      return value.tabs?.some((tab: { url: string }) => { try { return ["login.microsoftonline.com", "login.live.com", "login.microsoft.com"].includes(new URL(tab.url).hostname); } catch { return false; } }) === true;
    }, { timeout: 60_000, intervals: [1000] }).toBe(true);
    await expect(page.getByRole("button", { name: "取消登入", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "取消登入", exact: true }).click();
    await expect(page.getByText("登入已取消。", { exact: true })).toBeVisible({ timeout: 30_000 });
    expect((await call("status")).login).toBe("idle");
    started = false;
  } finally { if (started) await call("cancel"); }
});
