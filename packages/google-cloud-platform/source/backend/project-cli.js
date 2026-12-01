import { projectCLI, browserLogin } from "../../../shared/project-cli.js";

export function createProjectGoogle(browser) {
  const login = browserLogin(browser, "Google Cloud");
  return async (host, request) => {
    const project = host.project;
    const reply = (body) => ({ headers: { "cache-control": "no-store" }, body });
    const cli = await projectCLI(host, "google-cloud-platform", {
      CLOUDSDK_CONFIG: "/state/extension-runtime/google-cloud-platform/config",
      CLOUDSDK_CORE_DISABLE_PROMPTS: "1",
      CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK: "1",
    });
    await cli.install(["install-gcloud.sh", "gcloud-project-selector.mjs", "gcloud-wrapper.sh"], "install-gcloud.sh", ["test", "-x", "/usr/local/bin/gcloud"]);
    const run = (args) => cli.run(["gcloud", ...args]);
    async function status() {
      const pending = await login.current(host, cli);
      if (pending) return pending;
      const accounts = JSON.parse((await run(["auth", "list", "--filter=status:ACTIVE", "--format=json"])).output);
      const authenticated = accounts.length > 0;
      const selected = authenticated ? (await run(["config", "get-value", "project"])).output.trim() : "";
      return { authenticated, project, gcpProject: selected === "(unset)" ? "" : selected, login: authenticated ? "succeeded" : "idle" };
    }
    if (request.path === "install") return reply({ project, state: "installed", runtime: "project" });
    if (request.path === "legacy-cleanup") return reply({ project, available: false, reason: "PROJECT_RUNTIME" });
    if (request.method === "GET" && request.path === "status") return reply(await status());
    if (request.method === "POST" && ["login", "sso/login"].includes(request.path)) {
      const current = await status();
      if (current.authenticated || current.login === "pending") return reply(current);
      return reply(await login.start(host, cli, ["gcloud", "auth", "login", "--brief"], "accounts.google.com"));
    }
    if (request.method === "POST" && ["cancel", "logout"].includes(request.path)) {
      await login.cancel(host, cli);
      if (request.path === "logout") await run(["auth", "revoke", "--all", "--quiet"]);
      return reply({ authenticated: false, project, cancelled: request.path === "cancel" });
    }
    if ((request.method === "GET" && request.path === "projects") || (request.method === "POST" && request.path === "configure")) {
      if (!(await status()).authenticated) throw Object.assign(new Error("請先登入 Google。"), { statusCode: 401 });
      if (request.path === "projects") return reply({ projects: JSON.parse((await run(["projects", "list", "--filter=lifecycleState:ACTIVE", "--format=json(projectId,name)"])).output) });
      const id = request.body?.gcpProject;
      if (typeof id !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id)) throw Object.assign(new Error("GCP Project ID 無效。"), { statusCode: 400 });
      await run(["projects", "describe", id, "--format=value(projectId)"]);
      await run(["config", "set", "project", id, "--quiet"]);
      return reply({ project, gcpProject: id });
    }
    throw Object.assign(new Error("Google Cloud operation not found"), { statusCode: 404 });
  };
}
