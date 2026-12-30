import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import WebSocket from "ws";
import { AI_AND_KNOWLEDGE_ADAPTERS } from "../src/adapters/builtins/ai-workspace.js";
import { decodeHtmlEntities, extractJsonArrayAfterKey } from "../src/adapters/builtins/marketing.js";
import { parseArgv } from "../src/cli/main.js";
import { TabPipeClient } from "../src/daemon/client.js";
import { TabPipeDaemon } from "../src/daemon/server.js";
import { resolveConfig } from "../src/shared/config.js";
import type { RpcRequest, TabLease } from "../src/shared/protocol.js";

test("CLI parseArgv handles boolean flags before positional arguments without swallowing them", () => {
  const r1 = parseArgv(["--json", "hackernews", "top", "--limit", "5"]);
  assert.equal(r1.flags.json, true);
  assert.equal(r1.flags.limit, "5");
  assert.deepEqual(r1.positionals, ["hackernews", "top"]);

  const r2 = parseArgv(["browser", "click", "--trusted", "@e3"]);
  assert.equal(r2.flags.trusted, true);
  assert.deepEqual(r2.positionals, ["browser", "click", "@e3"]);

  const r3 = parseArgv(["browser", "open", "--active", "https://isot.si/tabpipe/"]);
  assert.equal(r3.flags.active, true);
  assert.deepEqual(r3.positionals, ["browser", "open", "https://isot.si/tabpipe/"]);

  const r4 = parseArgv(["pair", "--no-open"]);
  assert.equal(r4.flags["no-open"], true);
  assert.deepEqual(r4.positionals, ["pair"]);
});

test("decodeHtmlEntities decodes hex, decimal, and named HTML entities cleanly", () => {
  assert.equal(
    decodeHtmlEntities("Builder&#x27;s Guide &mdash; &lt;TabPipe&gt; &#8217; &amp; &quot;MCP&quot;"),
    "Builder's Guide — <TabPipe> ’ & \"MCP\"",
  );
});

test("extractJsonArrayAfterKey parses YouTube captionTracks JSON array without requiring audioTracks suffix", () => {
  const mockHtml = `var ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=abc&lang=en","name":{"simpleText":"English [auto]"},"languageCode":"en"}],"translationLanguages":[{"languageCode":"zh-Hans"}]}}};`;
  const raw = extractJsonArrayAfterKey(mockHtml, '"captionTracks":');
  assert.ok(raw);
  const parsed = JSON.parse(raw) as Array<{ languageCode: string; baseUrl: string }>;
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.languageCode, "en");
});

test("All 5 AI chat exporters expose unified [turn, role, content] columns", () => {
  for (const site of ["chatgpt", "claude", "gemini", "deepseek", "kimi"]) {
    const exp = AI_AND_KNOWLEDGE_ADAPTERS.find((a) => a.site === site && a.name === "export");
    assert.ok(exp, `Missing ${site} export adapter`);
    assert.deepEqual(exp.columns, ["turn", "role", "content"]);
  }
});

test("TabPipeDaemon lease.acquire reuses only exact URL matches and opens isolated background tabs for different paths on same host", async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "tabpipe-lease-test-"));
  const cfg = resolveConfig({ homeDir: tmpHome, port: 0 });
  const daemon = new TabPipeDaemon({ config: cfg, writePidFile: false });
  const started = await daemon.start();
  const activeCfg = resolveConfig({ homeDir: tmpHome, port: started.port });
  const client = new TabPipeClient(activeCfg);

  let openedCount = 0;
  let closedCount = 0;
  const openTabs = [{ id: 10, title: "TabPipe Repo", url: "https://github.com/showhoo/tabpipe", active: true, engine: "extension" }];

  const extWs = new WebSocket(`ws://${started.host}:${started.port}/ws/extension?token=${started.token}`, {
    headers: { Origin: "moz-extension://11111111-2222-3333-4444-555555555555" },
  });
  await new Promise<void>((res, rej) => {
    extWs.once("open", () => res());
    extWs.once("error", rej);
  });
  extWs.send(
    JSON.stringify({
      type: "hello",
      extensionVersion: "0.2.0",
      browserName: "Firefox",
      capabilities: ["tabs", "navigate", "dom_snapshot"],
      paused: false,
    }),
  );

  extWs.on("message", (buf) => {
    const msg = JSON.parse(buf.toString("utf8")) as RpcRequest;
    if (msg.type !== "rpc_request") return;
    if (msg.method === "tabs.list") {
      extWs.send(JSON.stringify({ type: "rpc_response", id: msg.id, ok: true, result: openTabs }));
    } else if (msg.method === "tabs.open") {
      openedCount += 1;
      const newTab = { id: 20 + openedCount, title: "Notifications", url: String(msg.params.url), active: false, engine: "extension" };
      openTabs.push(newTab);
      extWs.send(JSON.stringify({ type: "rpc_response", id: msg.id, ok: true, result: newTab }));
    } else if (msg.method === "tabs.close") {
      closedCount += 1;
      extWs.send(JSON.stringify({ type: "rpc_response", id: msg.id, ok: true, result: { closed: true } }));
    }
  });

  try {
    // 1. Exact URL match -> reuses tab 10 without opening or closing user's tab
    const exact = await client.browser<TabLease>("lease.acquire", { url: "https://github.com/showhoo/tabpipe/" }, "extension");
    assert.equal(exact.data.tabId, 10);
    assert.equal(openedCount, 0);
    await client.browser("lease.release", { leaseId: exact.data.leaseId }, "extension");
    assert.equal(closedCount, 0);

    // 2. Different path on same host -> opens isolated background tab 21 instead of hijacking tab 10, and closes 21 on release
    const diffPath = await client.browser<TabLease>("lease.acquire", { url: "https://github.com/notifications" }, "extension");
    assert.equal(diffPath.data.tabId, 21);
    assert.equal(openedCount, 1);
    await client.browser("lease.release", { leaseId: diffPath.data.leaseId }, "extension");
    assert.equal(closedCount, 1);
  } finally {
    extWs.close();
    await daemon.stop();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
