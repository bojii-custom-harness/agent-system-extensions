const STYLE = `
.ado-cli{display:grid;align-content:start;gap:16px;width:100%;height:100%;max-height:100dvh;min-height:0;box-sizing:border-box;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-gutter:stable;max-width:760px;margin:auto;padding:24px;color:var(--foreground,#172033);font:14px/1.5 ui-sans-serif,system-ui,sans-serif}
.ado-cli h1,.ado-cli h2,.ado-cli p{margin:0}.ado-cli h1{font-size:22px}.ado-cli h2{font-size:15px}
.ado-cli-card{display:grid;min-width:0;gap:12px;border:1px solid var(--border,#dfe4ec);border-radius:14px;background:var(--card,#fff);padding:16px}
.ado-cli-field{display:grid;gap:5px;color:var(--muted-foreground,#687386);font-size:12px;font-weight:700}
.ado-cli-field input,.ado-cli-field select{min-height:38px;box-sizing:border-box;border:1px solid var(--border,#dfe4ec);border-radius:8px;background:var(--background,#fff);color:var(--foreground,#172033);padding:8px 10px;font:inherit}
.ado-cli-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.ado-cli button{min-height:38px;border:0;border-radius:8px;background:#0078d4;color:#fff;cursor:pointer;padding:0 14px;font:600 13px/1 inherit}
.ado-cli button.secondary{border:1px solid var(--border,#dfe4ec);background:var(--background,#fff);color:var(--foreground,#172033)}
.ado-cli button:disabled{cursor:not-allowed;opacity:.55}
.ado-cli-status{min-height:20px;color:var(--muted-foreground,#687386);font-size:12px}
.ado-cli-status[data-kind=error]{color:#b42318}.ado-cli-status[data-kind=success]{color:#067647}.ado-cli-status[data-kind=busy]{color:#1d4ed8}
.ado-cli-note{color:var(--muted-foreground,#687386);font-size:12px}
.ado-hook-choices{height:280px;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;border:1px solid var(--border,#dfe4ec);border-radius:8px;padding:8px;min-width:0}.ado-hook-choice{display:grid;grid-template-columns:18px minmax(0,1fr);align-items:start;gap:8px;padding:8px;cursor:pointer}.ado-hook-choice input{margin:3px 0;width:16px;height:16px;accent-color:#0078d4}.ado-hook-choice span{display:grid;gap:2px;overflow-wrap:anywhere}.ado-hook-choice code{font-size:11px;color:var(--muted-foreground,#687386)}
@media(max-width:640px){.ado-cli{padding:16px}}
`;

export async function activate(host) {
  return { editor: { mount: (container, context) => mount(container, host, context) } };
}

export async function mount(container, host, context = {}) {
  const style = document.createElement("style");
  style.textContent = STYLE;
  const root = document.createElement("section");
  root.className = "ado-cli";
  root.setAttribute("aria-label", "Azure DevOps CLI settings");
  root.tabIndex = 0;
  const projectName = typeof context.projectName === "string" ? context.projectName : "目前 Project";
  root.innerHTML = `
    <nav class="ado-cli-actions" aria-label="頁面導覽"><button data-back class="secondary" type="button">← 返回</button></nav>
    <header><h1>Azure DevOps</h1><p class="ado-cli-note">Organization 與 Azure DevOps Project 設定及 Microsoft Entra SSO。Agent 在 Project 目錄透過 shell 直接執行 az；main 與 workflow-test 共用此 Project 的登入狀態。</p></header>
    <details><summary>Azure DevOps 登入與預設設定（選用）</summary><section class="ado-cli-card">
      <h2>Organization 與 Project</h2>
      <label class="ado-cli-field">Organization<input data-organization autocomplete="organization" placeholder="contoso" required></label>
      <label class="ado-cli-field">Azure DevOps Project<select data-project><option value="">請先登入並載入 Projects</option></select></label>
      <div class="ado-cli-actions"><button data-save type="button">儲存設定</button><span data-settings-status class="ado-cli-status" role="status" aria-live="polite"></span></div>
      <p class="ado-cli-note">此設定作為 shell 的 CLI 預設值，可執行 <code>az devops</code>、<code>az repos</code>、<code>az boards</code> 與其他 az 命令。CLI 參數可覆寫預設值；Project 選擇不是安全隔離。</p>
    </section>
    <section class="ado-cli-card">
      <h2>Microsoft Entra SSO</h2>
      <p class="ado-cli-note">登入狀態依 Agent System Project 分開保存：${escapeHtml(projectName)}。不使用 PAT 登入流程。</p>
      <div class="ado-cli-actions">
        <button data-login type="button">使用 Microsoft 帳號登入</button>
        <button data-cancel class="secondary" type="button" hidden>取消登入</button>
        <button data-logout class="secondary" type="button">登出</button>
        <button data-refresh class="secondary" type="button">重新檢查</button>
      </div>
      <p data-auth-status class="ado-cli-status" role="status" aria-live="polite">請先設定 Organization。</p>
    </section>
    </details><section class="ado-cli-card" aria-label="Azure DevOps Service Hooks">
      <h2>Service Hooks · Cloudflare Quick Tunnel</h2>
      <p class="ado-cli-note">選目標 → 選事件 → 填指示 → 建立。建立時會啟動此 Project 共用的 Hook Tunnel（4099），每次新事件都開啟全新對話。</p>
      <details><summary>Tunnel 狀態與舊版入口</summary>
      <div class="ado-cli-actions">
        <button data-hook-start type="button">啟動 Hook Tunnel</button>
        <button data-hook-refresh class="secondary" type="button">更新 Hook 狀態</button>
        <button data-hook-rotate class="secondary" type="button">重設 Hook 網址金鑰</button>
      </div>
      <label class="ado-cli-field">Project 共用 Webhook URL（舊版規則）<input data-hook-url readonly aria-label="Webhook URL" placeholder="啟動後取得網址"></label>
      <p class="ado-cli-note">新配置請使用下方各目標的「專屬 Webhook URL」，不是此共用網址。每條配置的金鑰由 Extension 自動產生，已包含在 URL；共用同一條 Tunnel，無需在 Cloudflare 設定金鑰。上方重設按鈕僅重設舊版共用入口。</p>
      <p class="ado-cli-note">在 Azure DevOps Service Hooks 選擇 Web Hooks → Post via HTTP，將完整 URL 貼入，再按 Test。網址包含接收金鑰；Tunnel 網址改變或重設金鑰後，請手動更新訂閱。事件會保存於目前 Project 的接收紀錄。</p>
      </details>
      <p data-hook-status class="ado-cli-status" role="status" aria-live="polite"></p>
      <h2>Hook 派送規則</h2>
      <p class="ado-cli-note">每個 Agent Bot／Workspace Main 可建立獨立 Hook，分別設定事件與處理指示。同一 Project 共用一條 Tunnel；請將各目標專屬的 Webhook URL 填入對應 Azure DevOps 訂閱，事件只會派送至該配置的目標。</p>
      <label class="ado-cli-field">派送目標<select data-hook-target aria-label="派送目標"><option value="">正在載入目標…</option></select></label>
      <button data-hook-targets class="secondary" type="button">重新整理目標</button>
      <p class="ado-cli-note">只需選擇群組、個人 Agent 或 Workspace Main，不用先建立或選擇 session。Webhook 抵達時自動建立全新對話；群組與 Agent 使用既有模型設定，Workspace Main 使用 Runtime 預設設定。</p>
      <label class="ado-cli-field">搜尋 Hook 事件<input data-hook-search type="search" placeholder="輸入事件名稱、分類或 eventType"></label>
      <div class="ado-cli-actions"><button data-hook-select-all class="secondary" type="button">全選目前結果</button><button data-hook-clear class="secondary" type="button">清除選取</button></div>
      <label class="ado-hook-choice"><input data-hook-any type="checkbox"><span>所有事件（包含未來新增）<code>*</code></span></label>
      <div data-hook-choices class="ado-hook-choices" role="group" aria-label="Hook 事件多選清單" tabindex="0"></div>
      <p data-hook-selected class="ado-cli-note" role="status">已選擇 0 種事件</p>
      <details><summary>進階事件設定</summary>
      <div class="ado-cli-actions"><button data-hook-catalog-sync class="secondary" type="button">從組織同步完整事件清單</button></div>
      <p data-hook-catalog-status class="ado-cli-note" role="status"></p>
      <label class="ado-cli-field">自訂 eventType（可多個）<input data-hook-type placeholder="以逗號或空白分隔 eventType"></label>
      <button data-hook-custom class="secondary" type="button">加入自訂事件</button>
      </details>
      <label class="ado-cli-field">處理指示<input data-hook-instruction aria-label="處理指示" placeholder="例如：檢查此工作項目，整理處理建議" maxlength="2000"></label>
      <button data-hook-rule-add type="button">新增派送規則</button>
      <button data-hook-edit-cancel class="secondary" type="button" hidden>取消編輯</button>
      <ul data-hook-rules aria-label="Hook 派送規則"></ul>
      <details><summary>最近收到的事件</summary><ul data-hook-events aria-label="最近收到的 Hook 事件"></ul></details>
    </section>
  `;
  container.replaceChildren(style, root);
  root.querySelector("[data-back]").addEventListener("click", () => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    window.location.assign(typeof context.projectName === "string" && context.projectName
      ? `/workspace/${encodeURIComponent(context.projectName)}`
      : "/workspace");
  });

  const organization = root.querySelector("[data-organization]");
  const project = root.querySelector("[data-project]");
  const status = root.querySelector("[data-auth-status]");
  const settingsStatus = root.querySelector("[data-settings-status]");
  const loginButton = root.querySelector("[data-login]");
  const cancelButton = root.querySelector("[data-cancel]");
  const logoutButton = root.querySelector("[data-logout]");
  const refreshButton = root.querySelector("[data-refresh]");
  let disposed = false;
  let polling = false;
  let popup;
  let pollTimer;

  const setStatus = (message, kind = "") => { status.textContent = message; status.dataset.kind = kind; };
  const call = (path, body = {}) => host.api.callExtensionBackend(path, { method: "POST", body, scope: "project" });
  let hookRules = [];
  let editingRuleID = null;
  let hookEvents = [];
  const selectedHookEvents = new Set();
  function visibleHookEvents() {
    const known = new Map(hookEvents.map((event) => [event.id, event]));
    for (const id of selectedHookEvents) if (id !== "*" && !known.has(id)) known.set(id, { id, name: id, group: "自訂" });
    const query = root.querySelector("[data-hook-search]").value.trim().toLowerCase();
    return [...known.values()].filter((event) => `${event.name} ${event.group} ${event.id}`.toLowerCase().includes(query)).sort((a, b) => a.name.localeCompare(b.name));
  }
  function renderHookEvents() {
    const any = selectedHookEvents.has("*");
    root.querySelector("[data-hook-any]").checked = any;
    root.querySelector("[data-hook-selected]").textContent = any ? "已選擇所有事件（包含未來新增）" : `已選擇 ${selectedHookEvents.size} 種事件`;
    root.querySelector("[data-hook-choices]").replaceChildren(...visibleHookEvents().map((event) => {
      const label = document.createElement("label"); label.className = "ado-hook-choice";
      const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.checked = selectedHookEvents.has(event.id); checkbox.disabled = any;
      checkbox.addEventListener("change", () => { if (checkbox.checked) selectedHookEvents.add(event.id); else selectedHookEvents.delete(event.id); renderHookEvents(); });
      const span = document.createElement("span"); const name = document.createElement("strong"); name.textContent = event.name;
      const code = document.createElement("code"); code.textContent = `${event.group} · ${event.id}`;
      span.append(name, code); label.append(checkbox, span); return label;
    }));
  }
  async function loadHookCatalog(refresh = false) {
    const button = root.querySelector("[data-hook-catalog-sync]"); const status = root.querySelector("[data-hook-catalog-status]");
    button.disabled = true;
    try {
      const result = await call("hooks/catalog", { refresh }); hookEvents = result.events;
      status.textContent = result.source === "organization" ? `已同步組織的 ${hookEvents.length} 種事件。` : `內建 ${hookEvents.length} 種官方文件事件。登入後可同步組織完整清單，包含 SARIF 等新事件。`;
      renderHookEvents();
    } catch (error) { status.textContent = `${errorMessage(error)}；保留目前事件清單與選取。`; }
    finally { button.disabled = false; }
  }
  const hookError = (error) => { const output = root.querySelector("[data-hook-status]"); output.textContent = errorMessage(error); output.dataset.kind = "error"; };
  const saveHookRules = async (rules) => {
    const result = await call("hooks/rules", { rules });
    hookRules = result.rules;
    renderHookRules();
    root.querySelector("[data-hook-status]").textContent = "派送規則已儲存。";
  };
  function renderHookRules() {
    root.querySelector("[data-hook-rules]").replaceChildren(...hookRules.map((rule) => {
      const item = document.createElement("li");
      const text = document.createElement("span");
      text.textContent = `${(rule.eventTypes || [rule.eventType]).join("、")} → ${rule.targetLabel} · ${rule.enabled ? "啟用" : "停用"} · ${rule.instruction} `;
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "secondary"; remove.textContent = "刪除規則";
      remove.addEventListener("click", () => { void saveHookRules(hookRules.filter((item) => item.id !== rule.id)).then(() => { if (editingRuleID === rule.id) resetHookEditor(); }).catch(hookError); });
      const toggle = document.createElement("button");
      toggle.type = "button"; toggle.className = "secondary"; toggle.textContent = rule.enabled ? "停用規則" : "啟用規則";
      toggle.addEventListener("click", () => { void saveHookRules(hookRules.map((item) => item.id === rule.id ? { ...item, enabled: !item.enabled } : item)).catch(hookError); });
      const edit = document.createElement("button"); edit.type = "button"; edit.className = "secondary"; edit.textContent = "編輯 Hook";
      edit.addEventListener("click", () => {
        editingRuleID = rule.id;
        const target = root.querySelector("[data-hook-target]");
        if (![...target.options].some((option) => option.value === rule.targetKey)) target.add(new Option(rule.targetLabel, rule.targetKey));
        target.value = rule.targetKey;
        target.disabled = true;
        selectedHookEvents.clear(); (rule.eventTypes || [rule.eventType]).forEach((type) => selectedHookEvents.add(type));
        root.querySelector("[data-hook-search]").value = "";
        root.querySelector("[data-hook-instruction]").value = rule.instruction;
        root.querySelector("[data-hook-rule-add]").textContent = "儲存 Hook 配置";
        root.querySelector("[data-hook-edit-cancel]").hidden = false;
        renderHookEvents(); target.scrollIntoView({ block: "center" });
      });
      item.append(text, edit, toggle, remove);
      if (rule.token) {
        const label = document.createElement("label"); label.className = "ado-cli-field"; label.textContent = `${rule.targetLabel} · 專屬 Webhook URL`;
        const input = document.createElement("input"); input.readOnly = true; input.dataset.hookTargetUrl = "";
        const shared = root.querySelector("[data-hook-url]").value;
        input.value = shared ? shared.replace(/\/[a-f0-9]{64}$/, `/${rule.token}`) : "";
        input.placeholder = "更新 Hook 狀態後取得專屬網址";
        label.append(input); item.append(label);
      } else {
        const note = document.createElement("p"); note.className = "ado-cli-note"; note.textContent = "舊版共用入口規則；編輯並儲存後改為獨立 Hook，請更新 Azure DevOps 訂閱 URL。"; item.append(note);
      }
      return item;
    }));
  }
  async function refreshHooks(action = "hooks/status") {
    const output = root.querySelector("[data-hook-status]");
    const buttons = [...root.querySelectorAll("[data-hook-start], [data-hook-refresh], [data-hook-rotate]")];
    buttons.forEach((button) => { button.disabled = true; });
    output.textContent = "正在讀取 Hook Tunnel…";
    try {
      let value = await call(action);
      if (action === "hooks/start") {
        for (let attempt = 0; !disposed && value.connector === "starting" && attempt < 30; attempt++) {
          output.textContent = "Hook 配置已保存，正在等待共用 Tunnel 連線…";
          await new Promise((resolve) => window.setTimeout(resolve, 2000));
          value = await call("hooks/status");
        }
      }
      if (disposed) return;
      root.querySelector("[data-hook-url]").value = value.url || "";
      hookRules = value.rules || [];
      renderHookRules();
      output.textContent = value.connector === "connected" && value.url ? "Hook Tunnel 已連線。請在 Azure DevOps 配置此 URL。" : "Hook Tunnel 尚未連線；啟動後可按「更新 Hook 狀態」。";
      output.dataset.kind = value.connector === "connected" ? "success" : "";
      const list = root.querySelector("[data-hook-events]");
      list.replaceChildren(...(value.events || []).map((event) => {
        const item = document.createElement("li");
        item.textContent = `${event.eventType} · ${event.id} · ${event.receivedAt}`;
        for (const delivery of event.deliveries || []) {
          const detail = document.createElement("div");
          detail.textContent = `${delivery.targetLabel}：${delivery.status}${delivery.error ? ` (${delivery.error})` : ""}`;
          item.append(detail);
        }
        if (event.deliveries?.some((delivery) => delivery.status !== "sent")) {
          const retry = document.createElement("button"); retry.type = "button"; retry.textContent = "重試派送";
          retry.addEventListener("click", () => { void call("hooks/retry", { eventId: event.id, ruleID: event.ruleID }).then(() => refreshHooks()).catch(hookError); });
          item.append(retry);
        }
        return item;
      }));
    } catch (error) { output.textContent = errorMessage(error); output.dataset.kind = "error"; }
    finally { buttons.forEach((button) => { button.disabled = false; }); }
  }
  const readSettings = async () => {
    const value = await host.api.readExtensionSettings("project");
    return isRecord(value) ? value : {};
  };
  const saveSettings = async (patch) => {
    const settings = await readSettings();
    const current = isRecord(settings.azureDevOps) ? settings.azureDevOps : {};
    settings.azureDevOps = { ...current, ...patch };
    await host.api.writeExtensionSettings(settings, "project");
    if (settings.azureDevOps.organization) await call("configure");
  };

  async function loadSaved() {
    try {
      const settings = await readSettings();
      const saved = isRecord(settings.azureDevOps) ? settings.azureDevOps : {};
      organization.value = typeof saved.organization === "string" ? saved.organization : "";
      const savedProject = typeof saved.project === "string" ? saved.project : "";
      if (savedProject) {
        project.add(new Option(savedProject, savedProject));
        project.value = savedProject;
      }
      if (organization.value) {
        await refreshStatus();
        if (savedProject) project.value = savedProject;
      }
    } catch (error) {
      setStatus(errorMessage(error), "error");
    }
  }

  async function saveContext() {
    const org = organization.value.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/.test(org)) {
      settingsStatus.textContent = "請輸入有效 Organization 名稱。";
      settingsStatus.dataset.kind = "error";
      return;
    }
    await saveSettings({ organization: org, ...(project.value ? { project: project.value } : {}) });
    settingsStatus.textContent = "設定已儲存。";
    settingsStatus.dataset.kind = "success";
    if (project.value) await refreshProjects();
  }

  async function refreshProjects() {
    if (!organization.value.trim()) return;
    setStatus("正在使用已登入的 Azure CLI 載入 Projects…", "busy");
    const result = await call("projects");
    const list = Array.isArray(result?.projects) ? result.projects : [];
    const selected = project.value;
    project.replaceChildren(new Option("請選擇 Project", ""));
    for (const item of list) {
      if (typeof item?.name === "string" && item.name) project.add(new Option(item.name, item.name));
    }
    if (selected && list.some((item) => item.name === selected)) project.value = selected;
  }

  async function refreshStatus() {
    if (!organization.value.trim()) {
      setStatus("請先輸入並儲存 Organization。");
      return;
    }
    const result = await call("status");
    if (result?.authenticated) {
      polling = false;
      window.clearTimeout(pollTimer);
      if (popup && !popup.closed) popup.close();
      popup = undefined;
      setStatus("已登入 Microsoft Entra。正在載入 Azure DevOps Projects…", "success");
      await refreshProjects();
      setStatus("已登入。可選擇並儲存 Azure DevOps Project。", "success");
      cancelButton.hidden = true;
    } else if (result?.login === "pending") {
      setStatus("等待 Microsoft 帳號完成瀏覽器登入…", "busy");
      cancelButton.hidden = false;
      schedulePoll();
    } else if (result?.login === "tenant-mismatch") {
      setStatus("CLI 登入的租戶與此 Organization 不同。請按「使用 Microsoft 帳號登入」，改以此 Organization 的租戶重新登入。", "error");
      cancelButton.hidden = true;
    } else if (result?.login === "failed") {
      setStatus("登入未完成；可重新嘗試。", "error");
      cancelButton.hidden = true;
    } else {
      setStatus("尚未登入 Microsoft Entra。");
      cancelButton.hidden = true;
    }
  }

  async function login() {
    if (!organization.value.trim()) {
      settingsStatus.textContent = "請先輸入 Organization。";
      settingsStatus.dataset.kind = "error";
      return;
    }
    popup = window.open("about:blank", "azure-devops-platform-sso");
    loginButton.disabled = true;
    try {
      await saveSettings({ organization: organization.value.trim() });
      const result = await call("sso/login");
      if (result?.authenticated) {
        if (popup && !popup.closed) popup.close();
        await refreshStatus();
        return;
      }
      if (result?.browserUrl && popup) {
        popup.location.href = result.browserUrl;
        popup.focus();
      } else if (popup && !popup.closed) popup.close();
      setStatus("請在 Agent System 的遠端瀏覽器完成 Microsoft 登入…", "busy");
      cancelButton.hidden = false;
      schedulePoll();
    } catch (error) {
      if (popup && !popup.closed) popup.close();
      setStatus(errorMessage(error), "error");
    } finally {
      loginButton.disabled = false;
    }
  }

  function schedulePoll() {
    if (polling || disposed) return;
    polling = true;
    let remaining = 300;
    const poll = async () => {
      if (disposed || remaining-- <= 0) {
        polling = false;
        if (!disposed) {
          setStatus("登入等待逾時；可重新嘗試。", "error");
          cancelButton.hidden = true;
        }
        return;
      }
      try {
        const result = await call("status");
        if (result?.authenticated) {
          polling = false;
          cancelButton.hidden = true;
          if (popup && !popup.closed) popup.close();
          popup = undefined;
          await refreshStatus();
          return;
        }
        if (result?.login !== "pending") {
          polling = false;
          cancelButton.hidden = true;
          setStatus("登入未完成；可重新嘗試。", "error");
          return;
        }
      } catch (error) {
        polling = false;
        setStatus(errorMessage(error), "error");
        return;
      }
      pollTimer = window.setTimeout(poll, 1_000);
    };
    pollTimer = window.setTimeout(poll, 1_000);
  }

  async function cancelLogin() {
    cancelButton.disabled = true;
    try {
      await call("cancel");
      polling = false;
      window.clearTimeout(pollTimer);
      if (popup && !popup.closed) popup.close();
      cancelButton.hidden = true;
      setStatus("登入已取消。");
    } catch (error) {
      setStatus(errorMessage(error), "error");
    } finally {
      cancelButton.disabled = false;
    }
  }

  async function logout() {
    logoutButton.disabled = true;
    try {
      await call("logout");
      polling = false;
      window.clearTimeout(pollTimer);
      setStatus("已登出 Microsoft Entra。");
      cancelButton.hidden = true;
    } catch (error) {
      setStatus(errorMessage(error), "error");
    } finally {
      logoutButton.disabled = false;
    }
  }

  root.querySelector("[data-save]").addEventListener("click", () => { void saveContext().catch((error) => { settingsStatus.textContent = errorMessage(error); settingsStatus.dataset.kind = "error"; }); });
  root.querySelector("[data-hook-start]").addEventListener("click", () => { void refreshHooks("hooks/start"); });
  async function loadHookTargets() {
    const button = root.querySelector("[data-hook-targets]"); button.disabled = true;
    const select = root.querySelector("[data-hook-target]"); const previous = select.value;
    try {
      const value = await call("hooks/targets");
      const targets = value.targets.filter((item) => !item.legacy || item.key === previous);
      select.replaceChildren(new Option(targets.length ? "請選擇群組、個人 Agent 或 Workspace Main" : "尚無目標，請先建立 Agent 或群組", ""), ...targets.map((item) => new Option(item.label, item.key)));
      if (targets.some((item) => item.key === previous)) select.value = previous;
    } catch (error) { select.replaceChildren(new Option("載入失敗，請重新整理目標", "")); hookError(error); }
    finally { button.disabled = false; }
  }
  root.querySelector("[data-hook-targets]").addEventListener("click", () => { void loadHookTargets(); });
  function resetHookEditor() {
    editingRuleID = null;
    root.querySelector("[data-hook-target]").disabled = false;
    root.querySelector("[data-hook-rule-add]").textContent = "新增派送規則";
    root.querySelector("[data-hook-edit-cancel]").hidden = true;
    selectedHookEvents.clear(); renderHookEvents();
    root.querySelector("[data-hook-instruction]").value = "";
  }
  root.querySelector("[data-hook-edit-cancel]").addEventListener("click", resetHookEditor);
  root.querySelector("[data-hook-rule-add]").addEventListener("click", async () => {
    const button = root.querySelector("[data-hook-rule-add]"); button.disabled = true;
    const rule = { id: editingRuleID || crypto.randomUUID(), enabled: editingRuleID ? hookRules.find((item) => item.id === editingRuleID).enabled : true, isolated: true,
      eventTypes: [...selectedHookEvents], targetKey: root.querySelector("[data-hook-target]").value,
      instruction: root.querySelector("[data-hook-instruction]").value.trim(),
    };
    try {
      await saveHookRules(editingRuleID ? hookRules.map((item) => item.id === editingRuleID ? rule : item) : [...hookRules, rule]);
      resetHookEditor();
      await refreshHooks("hooks/start");
    } catch (error) { hookError(error); }
    finally { button.disabled = false; }
  });
  root.querySelector("[data-hook-search]").addEventListener("input", renderHookEvents);
  root.querySelector("[data-hook-catalog-sync]").addEventListener("click", () => { void loadHookCatalog(true); });
  root.querySelector("[data-hook-select-all]").addEventListener("click", () => { selectedHookEvents.delete("*"); for (const event of visibleHookEvents()) selectedHookEvents.add(event.id); renderHookEvents(); });
  root.querySelector("[data-hook-clear]").addEventListener("click", () => { selectedHookEvents.clear(); renderHookEvents(); });
  root.querySelector("[data-hook-any]").addEventListener("change", (event) => { selectedHookEvents.clear(); if (event.target.checked) selectedHookEvents.add("*"); renderHookEvents(); });
  root.querySelector("[data-hook-custom]").addEventListener("click", () => {
    const values = root.querySelector("[data-hook-type]").value.trim().split(/[\s,;]+/);
    if (values.some((value) => !/^(?:\*|[a-zA-Z0-9._-]{1,200})$/.test(value))) { hookError(new Error("請輸入有效 eventType，以逗號或空白分隔。")); return; }
    if (values.includes("*")) { selectedHookEvents.clear(); selectedHookEvents.add("*"); }
    else { selectedHookEvents.delete("*"); values.forEach((value) => selectedHookEvents.add(value)); }
    renderHookEvents();
  });
  root.querySelector("[data-hook-refresh]").addEventListener("click", () => { void refreshHooks(); });
  root.querySelector("[data-hook-rotate]").addEventListener("click", () => {
    if (window.confirm("重設後既有 Webhook URL 立即失效，需更新 Azure DevOps 訂閱。是否繼續？")) void refreshHooks("hooks/rotate");
  });
  loginButton.addEventListener("click", () => { void login(); });
  cancelButton.addEventListener("click", () => { void cancelLogin(); });
  logoutButton.addEventListener("click", () => { void logout(); });
  refreshButton.addEventListener("click", () => { void refreshStatus().catch((error) => setStatus(errorMessage(error), "error")); });
  project.addEventListener("change", () => {
    if (project.value) void saveSettings({ organization: organization.value.trim(), project: project.value }).then(() => {
      settingsStatus.textContent = "設定已儲存。";
      settingsStatus.dataset.kind = "success";
    }).catch((error) => setStatus(errorMessage(error), "error"));
  });

  await loadSaved();
  await call("hooks/rules").then((result) => { hookRules = result.rules || []; renderHookRules(); }).catch(hookError);
  await loadHookCatalog();
  await loadHookTargets();
  await refreshHooks();
  return {
    destroy() {
      disposed = true;
      polling = false;
      window.clearTimeout(pollTimer);
      if (popup && !popup.closed) popup.close();
      container.replaceChildren();
    },
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error) {
  return error instanceof Error ? error.message : "Azure DevOps 設定操作失敗。";
}
