import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activate, prepareRequest } from "../source/backend/cli-entry.js";
import { createHooks } from "../source/backend/hooks.js";

test("creating Hooks reuses a connected or starting Project tunnel", async () => {
  const root = await mkdtemp(join(tmpdir(), "ado-tunnel-reuse-"));
  try {
    const hooks = createHooks({ root });
    let starts = 0;
    let connector = "connected";
    const host = { hookIngress: async (start) => { if (start) starts++; return { port: 4099, connector, url: "https://example.trycloudflare.com" }; } };
    await hooks("one", host, { path: "hooks/start" });
    connector = "starting";
    await hooks("one", host, { path: "hooks/start" });
    assert.equal(starts, 0);
    connector = "stopped";
    await hooks("one", host, { path: "hooks/start" });
    assert.equal(starts, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Bot endpoints isolate identical events, retries and credentials across targets", async () => {
  const root = await mkdtemp(join(tmpdir(), "ado-bot-hooks-"));
  try {
    let hooks = createHooks({ root });
    let failB = true;
    const sent = [];
    const host = {
      hookTargets: async () => ["a", "b"].map((id) => ({ key: id, label: id, target: { kind: "bot", groupID: "group", profileID: id } })),
      dispatchHook: async (input) => {
        sent.push(input.target.profileID);
        if (input.target.profileID === "b" && failB) throw new Error("offline");
        return { id: "accepted" };
      },
    };
    const call = (path, body = {}, token) => hooks("one", host, { path, body, headers: { authorization: `Bearer ${token}` } });
    const rules = (await call("hooks/rules", { rules: ["a", "b"].map((id) => ({ id, targetKey: id, enabled: true, isolated: true, eventTypes: ["git.push"], instruction: id })) })).body.rules;
    assert.notEqual(rules[0].token, rules[1].token);
    const event = { id: "same-event", eventType: "git.push", resource: {} };
    await call("hooks", event, rules[0].token);
    await assert.rejects(call("hooks", event, rules[1].token), { statusCode: 503 });
    hooks = createHooks({ root });
    await call("hooks", event, rules[0].token);
    assert.deepEqual(sent, ["a", "b"]);
    failB = false;
    await call("hooks/retry", { eventId: event.id, ruleID: "b" });
    assert.deepEqual(sent, ["a", "b", "b"]);
    await assert.rejects(call("hooks/rules", { rules: [{ ...rules[0], targetKey: "b" }] }), { statusCode: 400 });
    await call("hooks/rules", { rules: [rules[1]] });
    await assert.rejects(call("hooks", { ...event, id: "deleted" }, rules[0].token), { statusCode: 401 });
    await call("hooks", { ...event, id: "still-b" }, rules[1].token);
    assert.deepEqual(sent, ["a", "b", "b", "b"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("multi-event rules normalize selections and catalog cache persists independently per Project", async () => {
  const root = await mkdtemp(join(tmpdir(), "ado-hook-multiple-"));
  try {
    let hooks = createHooks({ root });
    const deliveries = [];
    const host = {
      hookTargets: async () => [{ key: "main", label: "Main", target: { kind: "workspace", sessionID: "session" } }],
      dispatchHook: async (input) => { deliveries.push(input); return { id: "accepted" }; },
    };
    const call = (path, body = {}, headers = {}) => hooks("one", host, { path, body, headers });
    const key = (await call("hooks/status")).body.relativePath.split("/").at(-1);
    const rule = { id: "multi", targetKey: "main", enabled: true, instruction: "Summarize", eventTypes: ["git.push", "workitem.created", "git.push"] };
    assert.deepEqual((await call("hooks/rules", { rules: [rule] })).body.rules[0].eventTypes, ["git.push", "workitem.created"]);
    await assert.rejects(call("hooks/rules", { rules: [{ ...rule, eventTypes: [] }] }), { statusCode: 400 });
    for (const eventType of ["git.push", "workitem.created", "build.complete"]) {
      await call("hooks", { id: eventType, eventType, resource: {} }, { authorization: `Bearer ${key}` });
    }
    assert.equal(deliveries.length, 2);
    assert.deepEqual((await call("hooks/rules", { rules: [{ ...rule, eventTypes: ["*", "git.push"] }] })).body.rules[0].eventTypes, ["*"]);
    await call("hooks", { id: "wildcard", eventType: "git.push", resource: {} }, { authorization: `Bearer ${key}` });
    assert.equal(deliveries.length, 3);
    const events = [{ id: "test.publisher.event", name: "Publisher test event", group: "test" }];
    await call("hooks/catalog", { events });
    hooks = createHooks({ root });
    assert.deepEqual((await call("hooks/catalog")).body.events, events);
    assert.equal((await call("hooks/catalog")).body.source, "organization");
    assert.equal((await hooks("two", host, { path: "hooks/catalog" })).body.source, "builtin");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Service Hooks persist generic events, isolate Projects, authenticate and deduplicate retries", async () => {
  const root = await mkdtemp(join(tmpdir(), "ado-hooks-"));
  try {
    let runtime = await activate({}, { hooks: { root } });
    const host = { hookIngress: async () => ({ port: 4099, connector: "connected", url: "https://example.trycloudflare.com" }) };
    const call = (project, path, body = {}, authorization) => runtime.handle({ host: { ...host, project }, request: prepareRequest({ method: "POST", path, body, headers: { authorization } }, { project, settings: {} }) });
    const configured = (await call("one", "hooks/status")).body;
    const token = configured.relativePath.split("/").at(-1);
    assert.equal(configured.url, `https://example.trycloudflare.com/hooks/azure-devops-platform/${token}`);
    const event = { id: "test-event", eventType: "git.pullrequest.created", resource: { arbitrary: { project: "not-a-host-project" } } };
    await assert.rejects(call("one", "hooks", event), { statusCode: 401 });
    await assert.rejects(call("two", "hooks", event, `Bearer ${token}`), { statusCode: 401 });
    assert.equal((await call("one", "hooks", event, `Bearer ${token}`)).status, 202);
    runtime = await activate({}, { hooks: { root } });
    assert.equal((await call("one", "hooks", event, `Bearer ${token}`)).body.duplicate, true);
    await assert.rejects(call("one", "hooks", { ...event, eventType: "workitem.updated" }, `Bearer ${token}`), { statusCode: 409 });
    await assert.rejects(call("one", "hooks", { resource: {} }, `Bearer ${token}`), { statusCode: 400 });
    assert.equal((await call("one", "hooks/status")).body.events.length, 1);
    await call("one", "hooks/rotate");
    await assert.rejects(call("one", "hooks", event, `Bearer ${token}`), { statusCode: 401 });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("event rules dispatch to configured targets, retry only failures, and keep target snapshots", async () => {
  const root = await mkdtemp(join(tmpdir(), "ado-hook-rules-"));
  const calls = [];
  let failBot = true;
  try {
    const runtime = await activate({}, { hooks: { root } });
    const targets = [
      { key: "workspace:session", label: "Main", target: { kind: "workspace", sessionID: "session" } },
      { key: "bot:group:bot", label: "Bot", target: { kind: "bot", groupID: "group", profileID: "bot" } },
    ];
    const host = { hookTargets: async () => targets, dispatchHook: async (input) => {
      calls.push(input);
      if (input.target.kind === "bot" && failBot) throw Object.assign(new Error("offline"), { code: "OFFLINE" });
      return { id: "accepted" };
    } };
    const call = (path, body = {}, authorization) => runtime.handle({ host: { ...host, project: "one" }, request: prepareRequest({ method: "POST", path, body, headers: { authorization } }, { project: "one", settings: {} }) });
    const key = (await call("hooks/status")).body.relativePath.split("/").at(-1);
    await call("hooks/rules", { rules: targets.map((target, index) => ({ id: `rule-${index}`, eventType: "workitem.updated", targetKey: target.key, enabled: true, instruction: "Summarize" })) });
    const event = { id: "event-1", eventType: "workitem.updated", resource: { target: "forged" } };
    await assert.rejects(call("hooks", event, `Bearer ${key}`), { statusCode: 503 });
    assert.equal(calls.length, 2);
    assert.ok(calls[0].text.includes("事件種類：workitem.updated"));
    assert.ok(!calls[0].text.includes('"eventType":'));
    failBot = false;
    await call("hooks", event, `Bearer ${key}`);
    assert.equal(calls.length, 3);
    assert.equal(calls.at(-1).target.kind, "bot");
    await call("hooks", event, `Bearer ${key}`);
    assert.equal(calls.length, 3);
    await call("hooks", { ...event, id: "event-2", eventType: "git.push" }, `Bearer ${key}`);
    assert.equal(calls.length, 3);
    assert.ok((await call("hooks/status")).body.events.find((item) => item.id === "event-1").deliveries.every((item) => item.status === "sent"));
  } finally { await rm(root, { recursive: true, force: true }); }
});
