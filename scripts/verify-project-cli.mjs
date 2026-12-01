import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { projectCLI, browserLogin } from "../packages/shared/project-cli.js";

// Explicit opt-in, disposable container only. Does not use production credentials.
const container = process.argv[2];
if (!/^extension-cli-acceptance-[a-z0-9-]+$/.test(container || "")) throw new Error("Pass a disposable extension-cli-acceptance-* container");
const exec = promisify(execFile);
function host(extension) {
  return {
    project: "synthetic", packageSha256: "acceptance-v1",
    readPackageFile: async (path) => (await readFile(new URL(`../packages/${extension}/source/${path}`, import.meta.url))).toString("base64"),
    projectRuntime: async () => ({
      identity: container,
      execute: async (argv) => {
        try { return { exitCode: 0, ...await exec("docker", ["exec", container, ...argv], { maxBuffer: 1024*1024 }) }; }
        catch (error) { return { exitCode: error.code, stdout: error.stdout, stderr: error.stderr }; }
      },
    }),
  };
}
const azure = await projectCLI(host("azure-devops-platform"), "azure-devops-platform", { AZURE_CONFIG_DIR: "/state/extension-runtime/azure-devops-platform/config" });
await azure.install(["install-azure-cli-runtime.sh", "azure-cli-versions.env", "patch-entra-auth.py", "azure-project-selector.mjs", "az-wrapper.sh"], "install-azure-cli-runtime.sh", ["test", "-x", "/usr/local/bin/az"]);
console.log("Azure installed inside Project container");
const google = await projectCLI(host("google-cloud-platform"), "google-cloud-platform", { CLOUDSDK_CONFIG: "/state/extension-runtime/google-cloud-platform/config" });
await google.install(["install-gcloud.sh", "gcloud-project-selector.mjs", "gcloud-wrapper.sh"], "install-gcloud.sh", ["test", "-x", "/usr/local/bin/gcloud"]);
console.log("gcloud installed inside Project container");
assert.match((await azure.run(["az", "--version"])).output, /2\.93\.0/);
assert.match((await google.run(["gcloud", "version"])).output, /558\.0\.0/);
await azure.run(["az", "devops", "configure", "--defaults", "organization=https://dev.azure.com/synthetic"]);
await google.run(["gcloud", "config", "set", "project", "synthetic-project"]);
// Shell invocations deliberately omit provider environment overrides.
const azShell = await exec("docker", ["exec", container, "az", "devops", "configure", "--list"]);
const gcShell = await exec("docker", ["exec", container, "gcloud", "config", "get-value", "project"]);
assert.match(azShell.stdout, /https:\/\/dev.azure.com\/synthetic/);
assert.equal(gcShell.stdout.trim(), "synthetic-project");
assert.equal((await azure.run(["az", "account", "show"], { allowFailure: true })).exitCode !== 0, true);
assert.equal(JSON.parse((await google.run(["gcloud", "auth", "list", "--format=json"])).output).length, 0);
console.log("PASS: actual az/gcloud installed, separate persistent configs, backend settings and Agent shell agree; no real login used");
for (const [provider, authority, cli] of [["azure", "login.microsoftonline.com", azure], ["google", "accounts.google.com", google]]) {
  let callback;
  const service = browserLogin(async (method, path, body) => {
    if (path.endsWith("/api/tabs")) {
      assert.equal(new URL(body.url).hostname, authority);
      return { id: "synthetic-browser-tab" };
    }
    return {};
  }, provider);
  const loginHost = { project: "synthetic",
    registerBrowserOAuthSession: async (_id, _expires, handler) => { callback = handler; },
    cancelBrowserOAuthSession: async () => {},
  };
  const server = `
    const http=require('http'),fs=require('fs');
    const server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{fs.writeFileSync('${cli.root}/synthetic-callback.json',JSON.stringify({method:req.method,url:req.url,body}));res.end('ok');server.close()})});
    server.listen(18400,'127.0.0.1',()=>console.log('AGENT_SYSTEM_OAUTH_URL='+Buffer.from('https://${authority}/authorize?state=synthetic-${provider}&redirect_uri=http%3A%2F%2Flocalhost%3A18400%2Fcallback').toString('base64')));
  `;
  const pending = await service.start(loginHost, cli, ["node", "-e", server], authority);
  assert.equal(pending.login, "pending");
  assert.equal((await callback({ query: "", method: "POST", form: "code=synthetic", callbackPort: 18400, callbackPath: "/callback" })).status, 200);
  const received = JSON.parse(await cli.node("console.log(require('fs').readFileSync(process.argv[1],'utf8'))", [`${cli.root}/synthetic-callback.json`]));
  assert.deepEqual(received, { method: "POST", url: "/callback", body: "code=synthetic" });
  await service.cancel(loginHost, cli);
}
console.log("PASS: synthetic Azure/Google OAuth URLs use Browser Remote control; real HTTP POST callback reaches the Project container listener");
