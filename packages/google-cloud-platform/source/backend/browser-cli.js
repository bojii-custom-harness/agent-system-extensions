import { createHash, randomBytes } from "node:crypto";

const IMAGE = "gcr.io/google.com/cloudsdktool/google-cloud-cli:558.0.0-stable";
const PYTHON = "/usr/lib/google-cloud-sdk/platform/bundledpythonunix/bin/python3";
const ROOT = "/var/lib/agent-system/extensions";
const EXTENSION = "google-cloud-platform";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function fail(code, message, statusCode = 503) { return Object.assign(new Error(message), { code, statusCode }); }
function output(response) {
  if (response.truncated) throw fail("GCP_OUTPUT_TOO_LARGE", "Google Cloud 回應超過大小限制。");
  const bytes = response.bytes ?? Buffer.from(response.text || "");
  const chunks = [];
  let offset = 0;
  while (offset + 8 <= bytes.length && [1, 2].includes(bytes[offset]) && bytes[offset + 1] === 0) {
    const size = bytes.readUInt32BE(offset + 4);
    if (offset + 8 + size > bytes.length) throw fail("GCP_OUTPUT_INVALID", "Google Cloud 回應不完整。");
    chunks.push(bytes.subarray(offset + 8, offset + 8 + size));
    offset += 8 + size;
  }
  return offset ? Buffer.concat(chunks).toString("utf8") : bytes.toString("utf8");
}

/** Backend-owned CLI containers share only this deployment's Extension data volume. */
export function createBrowserCLI({ docker, browser }) {
  const operations = new Map();
  async function inspectHost() {
    const name = process.env.GCP_BACKEND_CONTAINER || process.env.HOSTNAME || "agent-system-backend";
    const result = await docker("GET", `/containers/${encodeURIComponent(name)}/json`);
    const host = result.body;
    if (!host?.State?.Running || host.Config?.Labels?.["com.docker.compose.service"] !== "backend") throw fail("GCP_RUNTIME_UNAVAILABLE", "Backend CLI 宿主尚未就緒。");
    const direct = host.Mounts?.find((m) => m.Type === "volume" && m.Destination === ROOT);
    const mount = direct || host.Mounts?.find((m) => m.Type === "volume" && m.Destination === "/var/lib/agent-system");
    if (!mount?.Name) throw fail("GCP_RUNTIME_PREFLIGHT_FAILED", "Backend 缺少 Extension 持久資料 volume。");
    return { name: host.Name.replace(/^\//, ""), volume: mount.Name,
      volumeOptions: direct ? host.HostConfig?.Mounts?.find((m) => m.Target === ROOT)?.VolumeOptions : { Subpath: "extensions" },
      network: process.env.GCP_CLI_DOCKER_NETWORK || Object.keys(host.NetworkSettings?.Networks || {})[0] };
  }
  async function remove(id) { await docker("DELETE", `/containers/${id}?force=1&v=1`); }
  async function create(runtime, project, command, login) {
    const result = await docker("POST", "/containers/create", {
      Image: process.env.GCP_CLI_RUNTIME_IMAGE || IMAGE,
      Entrypoint: login ? [PYTHON, "-u", "-c", "import subprocess,sys;sys.exit(subprocess.run(sys.argv[1:],timeout=300).returncode)"] : ["gcloud"],
      Cmd: login ? ["gcloud", ...command] : command,
      Env: [`CLOUDSDK_CONFIG=${ROOT}/${EXTENSION}/projects/${project}/gcloud`, "CLOUDSDK_CORE_DISABLE_PROMPTS=1", "CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK=1", "HOME=/tmp", "DISPLAY=:0", "BROWSER=/usr/bin/true",
        ...(login ? [`BROWSER_REMOTE_SESSION_TOKEN=${login.token}`] : [])],
      Labels: { "agent-system.extension": EXTENSION, "agent-system.project": project, "agent-system.runtime": runtime.name,
        "agent-system.operation": login ? "login" : "command", ...(login ? { "agent-system.login-expires-at": String(login.expiresAt) } : {}) },
      HostConfig: { NetworkMode: runtime.network, Init: true, CapDrop: ["ALL"], SecurityOpt: ["no-new-privileges:true"], ReadonlyRootfs: true,
        Memory: 1073741824, PidsLimit: 256, Tmpfs: { "/tmp": "rw,nosuid,size=128m" },
        LogConfig: { Type: "local", Config: { "max-size": "1m", "max-file": "1", compress: "false" } },
        Mounts: [{ Type: "volume", Source: runtime.volume, Target: ROOT, ...(runtime.volumeOptions ? { VolumeOptions: runtime.volumeOptions } : {}) }] },
    });
    if (result.status !== 201 || !/^[a-f0-9]{64}$/.test(result.body?.Id || "")) throw fail("GCP_RUNTIME_CREATE_FAILED", "無法建立 Google Cloud CLI；請確認宿主已安裝套件 README 指定的 CLI 映像。");
    return result.body.Id;
  }
  async function start(id) {
    const result = await docker("POST", `/containers/${id}/start`);
    if (result.status < 200 || result.status >= 300) throw fail("GCP_RUNTIME_START_FAILED", "Google Cloud CLI 無法啟動。");
  }
  async function run(runtime, project, args) {
    const id = await create(runtime, project, args);
    try {
      await start(id);
      const deadline = Date.now() + 45000;
      while (Date.now() < deadline) {
        const state = (await docker("GET", `/containers/${id}/json`)).body?.State;
        if (!state?.Running) {
          if (state?.ExitCode !== 0) throw fail("GCP_CLI_FAILED", "Google Cloud 操作失敗，請確認登入狀態與 GCP Project 權限。");
          return output(await docker("GET", `/containers/${id}/logs?stdout=1&stderr=0`));
        }
        await sleep(200);
      }
      throw fail("GCP_CLI_TIMEOUT", "Google Cloud 操作逾時。");
    } finally { await remove(id); }
  }
  async function find(runtime, project) {
    const filters = encodeURIComponent(JSON.stringify({ label: [`agent-system.extension=${EXTENSION}`, `agent-system.project=${project}`, `agent-system.runtime=${runtime.name}`, "agent-system.operation=login"] }));
    const list = await docker("GET", `/containers/json?all=1&filters=${filters}`);
    const id = list.body?.[0]?.Id;
    if (!id) return undefined;
    const inspected = (await docker("GET", `/containers/${id}/json`)).body;
    const token = inspected?.Config?.Env?.find((e) => e.startsWith("BROWSER_REMOTE_SESSION_TOKEN="))?.split("=")[1];
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token || "")) throw fail("GCP_LOGIN_IDENTITY_INVALID", "Google 登入程序識別無效。");
    return { id, token, expiresAt: Number(inspected.Config.Labels["agent-system.login-expires-at"]), running: inspected.State?.Running === true };
  }
  async function cleanup(host, login) {
    if (!login) return;
    await remove(login.id);
    await host.cancelBrowserOAuthSession(login.token);
    await browser("DELETE", `/sessions/${login.token}`).catch(() => {});
  }
  async function bind(host, project, login) {
    await host.registerBrowserOAuthSession(login.token, login.expiresAt, async ({ query, callbackPort, callbackPath }) => {
      const inspected = (await docker("GET", `/containers/${login.id}/json`)).body;
      const labels = inspected?.Config?.Labels;
      if (!inspected?.State?.Running || labels?.["agent-system.project"] !== project || labels?.["agent-system.extension"] !== EXTENSION || labels?.["agent-system.operation"] !== "login") throw fail("GCP_CALLBACK_EXPIRED", "Google 登入程序已失效。", 403);
      const url = new URL(`http://127.0.0.1:${callbackPort}${callbackPath}`);
      url.search = query;
      const script = "import urllib.request,sys; r=urllib.request.urlopen(sys.argv[1],timeout=15); print(r.status)";
      const exec = await docker("POST", `/containers/${login.id}/exec`, { AttachStdout: true, AttachStderr: true, Cmd: [PYTHON, "-c", script, url.toString()] });
      const id = exec.body?.Id;
      if (!/^[a-f0-9]{64}$/.test(id || "")) throw fail("GCP_CALLBACK_FAILED", "無法轉送 Google 登入結果。");
      await docker("POST", `/exec/${id}/start`, { Detach: false, Tty: false }, 20000);
      const state = await docker("GET", `/exec/${id}/json`);
      if (state.body?.ExitCode !== 0) throw fail("GCP_CALLBACK_FAILED", "Google 登入結果轉送失敗。");
      return { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }, body: "Google 授權已回傳，正在確認登入狀態。完成後登入視窗會自動關閉。" };
    });
  }
  async function status(host, runtime, project) {
    const login = await find(runtime, project);
    if (login?.running && login.expiresAt > Date.now()) {
      await bind(host, project, login);
      return { authenticated: false, project, login: "pending", browserUrl: `/browser-remote/session/${login.token}`, expiresAt: login.expiresAt };
    }
    if (login) await cleanup(host, login);
    const accounts = JSON.parse(await run(runtime, project, ["auth", "list", "--filter=status:ACTIVE", "--format=json"]));
    const authenticated = Array.isArray(accounts) && accounts.length > 0;
    const selected = authenticated ? (await run(runtime, project, ["config", "get-value", "project"])).trim() : "";
    return { authenticated, project, gcpProject: selected === "(unset)" ? "" : selected, login: authenticated ? "succeeded" : login ? "failed" : "idle" };
  }
  async function login(host, runtime, project) {
    const current = await status(host, runtime, project);
    if (current.authenticated || current.login === "pending") return current;
    const session = { token: randomBytes(32).toString("base64url"), expiresAt: Date.now() + 300000 };
    await browser("POST", "/sessions", { token: session.token, expiresAt: session.expiresAt });
    let id;
    try {
      id = await create(runtime, project, ["auth", "login", "--brief"], session);
      await bind(host, project, { ...session, id });
      await start(id);
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        const logs = output(await docker("GET", `/containers/${id}/logs?stdout=1&stderr=1`));
        const candidate = logs.match(/https:\/\/accounts\.google\.com\/[^\s<>"']+/)?.[0];
        if (candidate) {
          const url = new URL(candidate);
          const redirect = new URL(url.searchParams.get("redirect_uri"));
          if (redirect.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(redirect.hostname) || !redirect.port || !url.searchParams.get("state")) throw fail("GCP_CALLBACK_INVALID", "Google 登入回呼設定不支援。");
          const tab = await browser("POST", `/sessions/${session.token}/api/tabs`, { url: url.toString() });
          if (!tab?.id) throw fail("GCP_BROWSER_TAB_CREATE_FAILED", "無法開啟 Google 登入頁。");
          await browser("POST", `/sessions/${session.token}/api/tabs/${encodeURIComponent(tab.id)}/activate`);
          return { authenticated: false, project, login: "pending", browserUrl: `/browser-remote/session/${session.token}`, expiresAt: session.expiresAt };
        }
        if (!(await docker("GET", `/containers/${id}/json`)).body?.State?.Running) throw fail("GCP_LOGIN_PROCESS_FAILED", "Google CLI 登入程序提前結束，未取得授權網址。");
        await sleep(250);
      }
      throw fail("GCP_LOGIN_URL_TIMEOUT", "Google CLI 未能建立瀏覽器登入連結。");
    } catch (error) {
      if (id) await remove(id);
      await host.cancelBrowserOAuthSession(session.token);
      await browser("DELETE", `/sessions/${session.token}`).catch(() => {});
      throw error;
    }
  }
  return async (host, request) => {
    const project = host.project;
    const reply = (body) => ({ headers: { "cache-control": "no-store" }, body });
    if (request.path === "install") return reply({ project, state: "installed" });
    if (request.path === "legacy-cleanup") return reply({ project, available: false, reason: "BACKEND_RUNTIME" });
    const runtime = await inspectHost();
    if (request.method === "GET" && request.path === "status") return reply(await status(host, runtime, project));
    if (request.method === "POST" && request.path === "sso/login") {
      const key = createHash("sha256").update(project).digest("hex");
      if (!operations.has(key)) operations.set(key, login(host, runtime, project).finally(() => operations.delete(key)));
      return reply(await operations.get(key));
    }
    if (request.method === "POST" && ["cancel", "logout"].includes(request.path)) {
      const key = createHash("sha256").update(project).digest("hex");
      await operations.get(key)?.catch(() => {});
      await cleanup(host, await find(runtime, project));
      if (request.path === "logout") await run(runtime, project, ["auth", "revoke", "--all", "--quiet"]);
      return reply(request.path === "cancel" ? { ...await status(host, runtime, project), cancelled: true } : { authenticated: false, project });
    }
    if ((request.method === "GET" && request.path === "projects") || (request.method === "POST" && request.path === "configure")) {
      if (!(await status(host, runtime, project)).authenticated) throw fail("GCP_AUTH_REQUIRED", "請先登入 Google。", 401);
      if (request.path === "projects") return reply({ projects: JSON.parse(await run(runtime, project, ["projects", "list", "--filter=lifecycleState:ACTIVE", "--format=json(projectId,name)"])) });
      const id = request.body?.gcpProject;
      if (typeof id !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id)) throw fail("GCP_PROJECT_INVALID", "請輸入有效的 GCP Project ID（6–30 個小寫字母、數字或連字號）。", 400);
      await run(runtime, project, ["projects", "describe", id, "--format=value(projectId)"]);
      await run(runtime, project, ["config", "set", "project", id, "--quiet"]);
      return reply({ project, gcpProject: id });
    }
    throw fail("GCP_PATH_NOT_FOUND", "Google Cloud 操作不存在。", 404);
  };
}
