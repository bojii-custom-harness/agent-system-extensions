import test from "node:test";
import assert from "node:assert/strict";
import { formatHookText } from "../source/backend/hook-text.js";

test("work item changes become readable text with before/after values and a single summary", () => {
  const event = { id: "event-one", eventType: "workitem.updated", message: { text: "工作項目已更新", html: "<p>重複摘要</p>" }, resource: {
    workItemId: 42, fields: { "System.State": { oldValue: "New", newValue: "Active" }, "System.Description": { newValue: '<p>需求 &amp; 說明</p><a href="https://example.com/item/42">查看項目</a>' } },
  } };
  const text = formatHookText(event);
  assert.match(text, /事件種類：workitem.updated/);
  assert.match(text, /工作項目 ID：42/);
  assert.match(text, /變更前：New/);
  assert.match(text, /變更後：Active/);
  assert.ok(!text.includes('"eventType":'));
  assert.ok(!text.includes("重複摘要"));
  assert.ok(!text.includes("<p>"));
  assert.ok(text.includes("https://example.com/item/42"));
});

test("unknown event shapes, arrays, empty values and multiline text remain readable", () => {
  const text = formatHookText({ eventType: "custom.event", resource: { checks: [{ passed: false, count: 0, value: null }], note: "line one\nline two", empty: [], code: "x < y" } });
  for (const expected of ["custom.event", "第 1 項", "passed：否", "count：0", "value：（空值）", "empty：（無資料）", "line one\nline two", "x < y"]) assert.ok(text.includes(expected));
});

test("large and deeply nested payloads are bounded and marked without changing the stored event", () => {
  const event = { resource: { description: "x".repeat(20000) } };
  const original = JSON.stringify(event);
  const text = formatHookText(event);
  assert.ok(text.length < 14100);
  assert.ok(text.includes("內容已截短"));
  assert.equal(JSON.stringify(event), original);
  let deep = {};
  for (let i = 0; i < 100; i++) deep = { nested: deep };
  assert.ok(formatHookText(deep).includes("內容已截短"));
});
