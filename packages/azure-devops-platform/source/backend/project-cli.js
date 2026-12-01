import { projectCLI, browserLogin } from "../../../shared/project-cli.js";

const files = ["install-azure-cli-runtime.sh", "azure-cli-versions.env", "patch-entra-auth.py", "azure-project-selector.mjs", "az-wrapper.sh"];
export function createProjectAzure({ browser, resolveTenant, hooks }) {
  const login = browserLogin(browser, "Azure");
  return async (host, request) => {
    const context = request.trustedContext;
    const project = host.project;
    if (!project || (request.path !== "install" && context?.agentSystemProject !== project)) throw Object.assign(new Error("Project context mismatch"), { statusCode: 400 });
    const reply = (body) => ({ headers: { "cache-control": "no-store" }, body });
    if (request.path.startsWith("hooks") && !(request.path === "hooks/catalog" && request.body?.refresh === true)) {
      return hooks(project, host, request);
    }
    const cli = await projectCLI(host, "azure-devops-platform", {
      AZURE_CONFIG_DIR: "/state/extension-runtime/azure-devops-platform/config",
      AZURE_EXTENSION_DIR: "/opt/agent-system/azure-cli/extensions",
      AZURE_LOGGING_ENABLE_LOG_FILE: "false",
      AZURE_CORE_LOGIN_EXPERIENCE_V2: "off",
    });
    await cli.install(files, files[0], ["sh", "-c", "test -x /usr/local/bin/az && test -f /opt/agent-system/azure-cli/extensions/azure-devops/azext_devops/__init__.py"]);
    if (request.path === "install") return reply({ project, state: "installed", runtime: "project" });
    if (request.method !== "POST") throw Object.assign(new Error("Use POST."), { statusCode: 405 });
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/.test(context.organization || "")) throw Object.assign(new Error("請先設定 Azure DevOps Organization。"), { statusCode: 400 });
    const org = `https://dev.azure.com/${context.organization}`;
    const run = (args, options) => cli.run(["az", ...args], options);
    const configure = () => run(["devops", "configure", "--defaults", `organization=${org}`, `project=${context.adoProject || ""}`]);
    async function status() {
      const pending = await login.current(host, cli);
      if (pending) return pending;
      const tenant = await resolveTenant(context.organization);
      const account = await run(["account", "show", "--query", "tenantId", "-o", "json", "--only-show-errors"], { allowFailure: true });
      if (account.exitCode === 0 && JSON.parse(account.output).toLowerCase() !== tenant) return { authenticated: false, login: "tenant-mismatch", project };
      const result = await run(["account", "get-access-token", "--tenant", tenant, "--resource", "499b84ac-1321-427f-aa17-267ca6975798", "--query", "expiresOn", "-o", "json", "--only-show-errors"], { allowFailure: true });
      return { authenticated: result.exitCode === 0, login: result.exitCode === 0 ? "succeeded" : "idle", project };
    }
    switch (request.path) {
      case "status": return reply(await status());
      case "login":
      case "sso/login": {
        const current = await status();
        if (current.authenticated || current.login === "pending") return reply(current);
        const tenant = await resolveTenant(context.organization);
        return reply(await login.start(host, cli, ["az", "login", "--tenant", tenant, "--allow-no-subscriptions", "--only-show-errors"], "login.microsoftonline.com"));
      }
      case "cancel": await login.cancel(host, cli); return reply({ cancelled: true, project });
      case "logout": await login.cancel(host, cli); await run(["logout", "--only-show-errors"]); return reply({ authenticated: false, project });
      case "configure": await configure(); return reply({ configured: true });
      case "projects": {
        await configure();
        const result = JSON.parse((await run(["devops", "project", "list", "--org", org, "-o", "json", "--only-show-errors"])).output);
        return reply({ projects: Array.isArray(result) ? result : result.value });
      }
      case "hooks/catalog": {
        const result = JSON.parse((await run(["devops", "invoke", "--area", "hooks", "--resource", "publishers", "--org", org, "--http-method", "GET", "--api-version", "7.1", "--query", "value[].supportedEvents[].{id:id,name:name,publisherId:publisherId}", "-o", "json"])).output);
        if (!Array.isArray(result) || !result.length || result.length > 1000) throw new Error("Invalid Azure event catalog");
        const events = [...new Map(result.filter((item) => /^[a-zA-Z0-9._-]{1,200}$/.test(item.id) && typeof item.name === "string")
          .map((item) => [item.id, { id: item.id, name: item.name.slice(0,300), group: item.publisherId || "Azure DevOps" }])).values()];
        return hooks(project, host, { ...request, body: { events } });
      }
      default: throw Object.assign(new Error("Azure operation not found"), { statusCode: 404 });
    }
  };
}
