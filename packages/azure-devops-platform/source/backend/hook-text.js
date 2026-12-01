const LABELS = {
  id: "ID", eventType: "事件種類", publisherId: "發布來源", createdDate: "建立時間",
  resource: "事件內容", resourceContainers: "所屬範圍", resourceVersion: "資料版本",
  message: "事件摘要", detailedMessage: "詳細說明", title: "標題", description: "描述",
  fields: "欄位", oldValue: "變更前", newValue: "變更後", url: "連結",
  "System.Title": "工作項目標題", "System.State": "狀態", "System.Tags": "標籤",
  "System.AssignedTo": "負責人", "System.WorkItemType": "工作項目類型",
  "System.Description": "工作項目描述", "System.History": "歷程／留言",
  workItemId: "工作項目 ID", pullRequestId: "PR ID", repository: "Repository",
  sourceRefName: "來源分支", targetRefName: "目標分支", status: "狀態", result: "結果",
};

function plainText(value) {
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, "$2（$1）")
    .replace(/<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g, (entity) => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " " })[entity])
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (entity, code) => {
      const number = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : Number(code);
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
    }).trim();
}

/** Deterministic formatting only: no model call or additional Azure API access. */
export function formatHookText(event, limit = 14000) {
  const lines = [];
  let length = 0;
  let count = 0;
  let truncated = false;
  const append = (line) => {
    if (length + line.length + 1 > limit) {
      const remaining = Math.max(0, limit - length - 1);
      if (remaining) lines.push(line.slice(0, remaining));
      length = limit; truncated = true; return false;
    }
    lines.push(line); length += line.length + 1; return true;
  };
  const visit = (value, label, depth = 0, html = false) => {
    if (++count > 300 || depth > 20) { truncated = true; return; }
    const prefix = "  ".repeat(depth);
    if (value === null || typeof value !== "object") {
      const text = value === null ? "（空值）" : value === true ? "是" : value === false ? "否" : String(value);
      const readable = html ? plainText(text) : text;
      append(`${prefix}${label}：${readable || "（空白）"}`);
      return;
    }
    // Azure summaries expose the same content in several formats; emit it once.
    if ((label === "事件摘要" || label === "詳細說明") && !Array.isArray(value)) {
      const key = ["text", "markdown", "html"].find((key) => typeof value[key] === "string" && value[key]);
      if (key) { visit(value[key], label, depth, key === "html"); return; }
    }
    const entries = Object.entries(value);
    if (!append(`${prefix}${label}：${entries.length ? "" : "（無資料）"}`)) return;
    for (const [key, child] of entries) {
      if (count >= 300 || length >= limit) { truncated = true; break; }
      visit(child, Array.isArray(value) ? `第 ${Number(key) + 1} 項` : LABELS[key] || key, depth + 1,
        html || /^(?:html|description|System\.Description|System\.History)$/i.test(key));
    }
  };
  for (const [key, value] of Object.entries(event)) {
    visit(value, LABELS[key] || key);
    if (truncated && (count >= 300 || length >= limit)) break;
  }
  if (truncated) lines.push("（內容已截短；完整事件保留於 Hook 接收紀錄。）");
  return lines.join("\n");
}
