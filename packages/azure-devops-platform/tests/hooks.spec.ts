import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activate, prepareRequest } from "../source/backend/cli-entry.js";

test("Project Hook UI receives a real HTTP event and shows it after refresh", async ({ page, request }) => {
  const root = await mkdtemp(join(tmpdir(), "ado-hook-ui-"));
  const runtime = await activate({}, { hooks: { root } });
  const dispatched: any[] = [];
  let baseURL = "";
  // Only Cloudflare discovery is simulated; backend persistence and HTTP delivery are real.
  const server = createServer(async (req, res) => {
    try {
      if (req.url === "/") {
        res.setHeader("content-type", "text/html");
        res.end(`<style>html,body{margin:0;height:100%;overflow:hidden}#app{height:100%;min-height:0}</style><div id="app"></div><script type="module">
          import { mount } from '/frontend.js';
          await mount(document.querySelector('#app'), { api: {
            readExtensionSettings: async () => ({}),
            callExtensionBackend: async (path, options) => {
              const r = await fetch('/api/' + path, { method: 'POST', headers: {'content-type':'application/json'}, body:JSON.stringify(options.body) });
              const value = await r.json(); if (!r.ok) throw new Error(value.message); return value;
            }
          } }, { projectName: 'hook-fixture' });
        </script>`);
        return;
      }
      if (req.url === "/frontend.js") {
        res.setHeader("content-type", "text/javascript");
        res.end(await readFile(new URL("../source/frontend/cli-entry.js", import.meta.url)));
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const publicHook = /^\/hooks\/azure-devops-platform\/([a-f0-9]{64})$/.exec(req.url || "");
      const path = publicHook ? "hooks" : req.url?.replace(/^\/api\//, "");
      const result = await runtime.handle({
        host: { hookIngress: async () => ({ port: 4099, connector: "connected", url: baseURL }),
          hookTargets: async () => [
            { key: "workspace:main", label: "Workspace Main", target: { kind: "workspace" } },
            { key: "profile:pr", label: "個人 Agent · PR", target: { kind: "profile", profileID: "pr" } },
            { key: "group:team", label: "群組 · Team", target: { kind: "group", groupID: "team" } },
          ],
          dispatchHook: async (input: unknown) => { dispatched.push(input); return { id: "test-dispatch" }; },
        },
        request: prepareRequest({ path, method: req.method, headers: { authorization: publicHook ? `Bearer ${publicHook[1]}` : undefined }, body: JSON.parse(Buffer.concat(chunks).toString() || "{}") }, { project: "hook-fixture", settings: {} }),
      });
      res.writeHead(result.status, { "content-type": "application/json" }).end(JSON.stringify(result.body));
    } catch (error: any) { res.writeHead(error.statusCode || 500, { "content-type": "application/json" }).end(JSON.stringify({ message: error.message })); }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseURL = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
  try {
    await page.setViewportSize({ width: 390, height: 720 });
    await page.goto(baseURL);
    await expect(page.getByLabel("派送目標", { exact: true }).locator("option")).toHaveCount(4);
    const panel = page.locator(".ado-cli");
    await panel.hover();
    await page.mouse.wheel(0, 2000);
    await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByRole("button", { name: "新增派送規則" })).toBeInViewport();
    expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.getByText("Tunnel 狀態與舊版入口", { exact: true }).click();
    await expect(page.getByLabel("Webhook URL", { exact: true })).toHaveValue(/\/hooks\/azure-devops-platform\/[a-f0-9]{64}$/);
    const sharedURL = await page.getByLabel("Webhook URL", { exact: true }).inputValue();
    await page.getByRole("checkbox", { name: /^Pull request created / }).check();
    await page.getByRole("checkbox", { name: /^Work item created / }).check();
    await expect(page.getByText("已選擇 2 種事件", { exact: true })).toBeVisible();
    await page.getByLabel("派送目標", { exact: true }).selectOption("workspace:main");
    await page.getByLabel("處理指示", { exact: true }).fill("整理工作項目變更");
    await page.getByRole("button", { name: "新增派送規則" }).click();
    await expect(page.getByRole("list", { name: "Hook 派送規則", exact: true }).getByRole("listitem")).toHaveCount(1);
    await page.getByLabel("派送目標", { exact: true }).selectOption("profile:pr");
    await page.getByRole("checkbox", { name: /所有事件（包含未來新增）/ }).check();
    await page.getByLabel("處理指示", { exact: true }).fill("檢查 PR 相關工作");
    await page.getByRole("button", { name: "新增派送規則" }).click();
    await expect(page.getByRole("list", { name: "Hook 派送規則", exact: true }).getByRole("listitem")).toHaveCount(2);
    const urls = page.locator("[data-hook-target-url]");
    await expect(urls.nth(1)).toHaveValue(/\/hooks\/azure-devops-platform\/[a-f0-9]{64}$/);
    const url = await urls.nth(0).inputValue();
    const botURL = await urls.nth(1).inputValue();
    expect(new URL(url).origin).toBe(new URL(botURL).origin);
    expect(url).not.toBe(botURL);
    const event = { id: "synthetic-delivery-1", eventType: "git.pullrequest.created", resource: { id: 123, fields: { "System.Title": "Webhook acceptance" } } };
    expect((await request.post(url, { data: event })).status()).toBe(202);
    expect((await (await request.post(url, { data: event })).json()).duplicate).toBe(true);
    expect(dispatched.map((input) => input.target.kind)).toEqual(["workspace"]);
    expect((await request.post(botURL, { data: event })).status()).toBe(202);
    expect(dispatched.map((input) => input.target.kind)).toEqual(["workspace", "profile"]);
    expect((await request.post(sharedURL, { data: event })).status()).toBe(202);
    expect(dispatched).toHaveLength(2);
    await page.getByRole("button", { name: "更新 Hook 狀態" }).click();
    await page.getByText("最近收到的事件", { exact: true }).click();
    await expect(page.getByRole("list", { name: "最近收到的 Hook 事件" }).getByRole("listitem")).toHaveCount(3);
    expect((await request.post(url, { data: { ...event, id: "synthetic-build", eventType: "build.complete" } })).status()).toBe(202);
    expect(dispatched.map((input) => input.target.kind)).toEqual(["workspace", "profile"]);
    expect((await request.post(url, { data: { ...event, id: "synthetic-workitem", eventType: "workitem.created" } })).status()).toBe(202);
    expect(dispatched.map((input) => input.target.kind)).toEqual(["workspace", "profile", "workspace"]);
    const botCard = page.getByRole("list", { name: "Hook 派送規則", exact: true }).getByRole("listitem").nth(1);
    await botCard.getByRole("button", { name: "編輯 Hook" }).click();
    await expect(page.getByLabel("派送目標", { exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "清除選取", exact: true }).click();
    await page.getByRole("checkbox", { name: /^Build completed / }).check();
    await page.getByLabel("處理指示", { exact: true }).fill("只處理建置結果");
    await page.getByRole("button", { name: "儲存 Hook 配置" }).click();
    await expect(botCard).toContainText("只處理建置結果");
    expect(await urls.nth(1).inputValue()).toBe(botURL);
    expect((await request.post(botURL, { data: { ...event, id: "bot-ignored" } })).status()).toBe(202);
    expect(dispatched).toHaveLength(3);
    expect((await request.post(botURL, { data: { ...event, id: "bot-build", eventType: "build.complete" } })).status()).toBe(202);
    expect(dispatched.at(-1).target.kind).toBe("profile");
    expect(dispatched.at(-1).text).toContain("只處理建置結果");
    await botCard.getByRole("button", { name: "停用規則" }).click();
    await expect(botCard.getByRole("button", { name: "啟用規則" })).toBeVisible();
    expect((await request.post(botURL, { data: { ...event, id: "disabled" } })).status()).toBe(410);
    expect(dispatched).toHaveLength(4);
    await page.getByLabel("派送目標", { exact: true }).selectOption("group:team");
    await page.getByRole("checkbox", { name: /^Work item created / }).check();
    await page.getByLabel("處理指示", { exact: true }).fill("請群組共同處理需求");
    await page.getByRole("button", { name: "新增派送規則" }).click();
    await expect(urls.nth(2)).toHaveValue(/\/hooks\/azure-devops-platform\/[a-f0-9]{64}$/);
    expect((await request.post(await urls.nth(2).inputValue(), { data: { ...event, id: "group-event", eventType: "workitem.created" } })).status()).toBe(202);
    expect(dispatched.at(-1).target).toEqual({ kind: "group", groupID: "team" });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
});
