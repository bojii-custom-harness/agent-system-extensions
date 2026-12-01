import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const install = () => {
      if (!document.documentElement) return false;
      const style = document.createElement("style");
      style.textContent = "[data-hook-url],[data-hook-target-url]{-webkit-text-security:disc!important;color:transparent!important;text-shadow:none!important}";
      document.documentElement.append(style); return true;
    };
    if (!install()) { const observer = new MutationObserver(() => { if (install()) observer.disconnect(); }); observer.observe(document, { childList: true, subtree: true }); }
  });
});

test("live editor scrolls with the mouse wheel and offers multiple event types", async ({ page }) => {
  test.skip(process.env.HOOK_LIVE !== "1", "Requires deployed Extension UI");
  await page.setViewportSize({ width: 1000, height: 720 });
  await page.goto(`/workspace/${process.env.HOOK_LIVE_PROJECT || "test"}/extensions/azure-devops-platform`);
  const panel = page.locator(".ado-cli");
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await panel.hover();
  await page.mouse.wheel(0, 2200);
  await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "新增派送規則" })).toBeInViewport();
  expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.getByLabel("搜尋 Hook 事件").fill("Pull request");
  await page.getByRole("button", { name: "全選目前結果" }).click();
  await expect(page.getByText("已選擇 4 種事件", { exact: true })).toBeVisible();
  await page.getByLabel("搜尋 Hook 事件").fill("Work item");
  await page.getByRole("checkbox", { name: /^Work item created / }).check();
  await expect(page.getByText("已選擇 5 種事件", { exact: true })).toBeVisible();
  await page.getByLabel("搜尋 Hook 事件").fill("");
  const list = page.getByRole("group", { name: "Hook 事件多選清單" });
  await list.hover(); await page.mouse.wheel(0, 900);
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "清除選取" }).click();
  await expect(page.getByText("已選擇 0 種事件", { exact: true })).toBeVisible();
});

// Live verification must never submit events, write rules or call Agent/session APIs.
test("live Hook connectivity and target configuration without Agent messages", async ({ request }) => {
  test.skip(process.env.HOOK_LIVE !== "1", "Requires an explicitly selected live Project");
  const project = process.env.HOOK_LIVE_PROJECT || "test";
  const base = process.env.HOOK_LIVE_BFF || "http://127.0.0.1:8001";
  const read = async (path: "hooks/status" | "hooks/targets") => {
    const response = await request.post(`${base}/bff/extensions/azure-devops-platform/backend/${path}?scope=project&project=${encodeURIComponent(project)}`, { data: {} });
    expect(response.status(), path).toBe(200);
    return response.json();
  };
  const status = await read("hooks/status");
  expect(status.connector).toBe("connected");
  expect(status.port).toBe(4099);
  expect(Boolean(status.url && /^https:\/\/[^/]+\.trycloudflare\.com\/hooks\/azure-devops-platform\/[a-f0-9]{64}$/.test(status.url))).toBe(true);
  const { targets } = await read("hooks/targets");
  expect(Array.isArray(targets)).toBe(true);
  for (const rule of status.rules.filter((rule: { enabled: boolean }) => rule.enabled)) {
    expect(targets.some((target: { key: string }) => target.key === rule.targetKey), `Hook ${rule.id} target exists`).toBe(true);
  }
  // The public listener rejects GET before dispatch, so this checks the actual
  // tunnel/ingress connection without an event payload or a session side effect.
  const probe = await request.get(status.url, { timeout: 120_000, maxRedirects: 0 });
  expect(probe.status(), "Hook ingress rejects non-POST probes").toBe(405);
});
