import assert from "node:assert/strict";
import test from "node:test";
import { browserLogin, projectCLI, browserURLLauncher, authorizationURL } from "../packages/shared/project-cli.js";
import { execFileSync } from "node:child_process";

test("browser launcher preserves percent-encoded OAuth URL and waits for a complete frame", () => {
  const url = "https://login.microsoftonline.com/tenant/authorize?state=fixture%2Bstate&redirect_uri=http%3A%2F%2Flocalhost%3A8400%2F&scope=openid%20profile";
  // -e has a different argv layout from a script file, so supply a script-name placeholder.
  const output = execFileSync(process.execPath, ["-e", browserURLLauncher, "browser-url.cjs", url], { encoding: "utf8" });
  assert.equal(authorizationURL(output.slice(0, -1), "login.microsoftonline.com"), undefined);
  assert.equal(authorizationURL(output, "accounts.google.com"), undefined);
  const parsed = authorizationURL(output, "login.microsoftonline.com");
  assert.equal(parsed, url);
  assert.equal(new URL(parsed).searchParams.get("redirect_uri"), "http://localhost:8400/");
});

test("remote CLI is mandatory: never falls back to backend Docker", async () => {
  await assert.rejects(projectCLI({ project: "test" }, "azure-devops-platform"), /遠端 Project CLI/);
});

test("browser-remote forwards OAuth to the captured Project CLI, and each provider has separate sessions", async () => {
  const seen = [];
  const callbacks = new Map();
  let sequence = 0;
  const host = {
    project: "test",
    registerBrowserOAuthSession: async (id, expires, callback) => callbacks.set(id, callback),
    cancelBrowserOAuthSession: async (id) => callbacks.delete(id),
  };
  function fixture(provider, authority) {
    let saved;
    const cli = {
      identity: "remote-project:generation1",
      prepareBrowser: async () => "node /state/browser-url.cjs %s",
      readLogin: async () => saved,
      saveLogin: async (value) => { saved = value; },
      start: async () => `${++sequence}`,
      inspect: async () => ({ exitCode: null, output: `AGENT_SYSTEM_OAUTH_URL=${Buffer.from(`https://${authority}/authorize?state=state-${provider}&redirect_uri=http%3A%2F%2Flocalhost%3A8400%2Fcallback`).toString("base64")}\n` }),
      cancel: async () => {},
      callback: async (input) => { seen.push({ provider, identity: cli.identity, input }); return { status: 200 }; },
    };
    const browser = async (method, path, body) => {
      if (path.endsWith("/api/tabs")) {
        assert.equal(new URL(body.url).hostname, authority);
        return { id: "browser-tab" };
      }
      return {};
    };
    return { cli, service: browserLogin(browser, provider) };
  }
  const azure = fixture("azure", "login.microsoftonline.com");
  const google = fixture("google", "accounts.google.com");
  await azure.service.start(host, azure.cli, ["az", "login"], "login.microsoftonline.com");
  await google.service.start(host, google.cli, ["gcloud", "auth", "login"], "accounts.google.com");
  assert.equal(callbacks.size, 2);
  for (const callback of callbacks.values()) await callback({ query: "?code=synthetic", callbackPort: 8400, callbackPath: "/callback" });
  assert.deepEqual(seen.map((entry) => entry.provider), ["azure", "google"]);
  await azure.service.cancel(host, azure.cli);
  assert.equal(callbacks.size, 1);
  assert.equal((await google.service.current(host, google.cli)).login, "pending");
});
