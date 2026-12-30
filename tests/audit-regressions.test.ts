import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import WebSocket from "ws";
import { AI_AND_KNOWLEDGE_ADAPTERS } from "../src/adapters/builtins/ai-workspace.js";
import { decodeHtmlEntities, extractJsonArrayAfterKey } from "../src/adapters/builtins/marketing.js";
import { evalExpression, resolveTemplate } from "../src/adapters/expr.js";
import { runPipeline } from "../src/adapters/pipeline.js";
import { AdapterRegistry } from "../src/adapters/registry.js";
import { defineAdapter } from "../src/adapters/types.js";
import { parseArgv } from "../src/cli/main.js";
import { TabPipeClient } from "../src/daemon/client.js";
import { TabPipeDaemon } from "../src/daemon/server.js";
import { resolveConfig } from "../src/shared/config.js";
import { TimeoutError, ValidationError } from "../src/shared/errors.js";
import { formatOutput, inferFormatFromPath } from "../src/shared/format.js";
import { fetchWithTimeout, isAllowedLoopbackHostHeader } from "../src/shared/http.js";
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

    // 3. Concurrent lease on the newly opened tab 21 -> releasing first lease transfers ownership without closing tab 21 prematurely!
    const concurrent = await client.browser<TabLease>("lease.acquire", { url: "https://github.com/notifications" }, "extension");
    assert.equal(concurrent.data.tabId, 21);
    assert.equal(openedCount, 1);

    const rel1 = await client.browser<{ closedTab: boolean }>("lease.release", { leaseId: diffPath.data.leaseId }, "extension");
    assert.equal(rel1.data.closedTab, false, "Tab 21 must stay open while concurrent lease is still active");
    assert.equal(closedCount, 0);

    const rel2 = await client.browser<{ closedTab: boolean }>("lease.release", { leaseId: concurrent.data.leaseId }, "extension");
    assert.equal(rel2.data.closedTab, true, "Tab 21 must close once last lease releases");
    assert.equal(closedCount, 1);

    // 4. DNS-rebinding Host header & cross-origin browser HTTP Origin must be rejected with 403
    const rebindCode = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        { host: started.host, port: started.port, path: "/pair?nonce=test", method: "GET", headers: { Host: "evil-rebind.attacker.com:19480" } },
        (res) => resolve(res.statusCode ?? 0),
      );
      req.on("error", reject);
      req.end();
    });
    assert.equal(rebindCode, 403);

    const evilOriginRes = await fetch(`http://${started.host}:${started.port}/api/status`, {
      headers: { Authorization: `Bearer ${started.token}`, Origin: "https://evil.attacker.com" },
    });
    assert.equal(evilOriginRes.status, 403);
  } finally {
    extWs.close();
    await daemon.stop();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test("isAllowedLoopbackHostHeader accepts only loopback hosts", () => {
  assert.equal(isAllowedLoopbackHostHeader("127.0.0.1:19480"), true);
  assert.equal(isAllowedLoopbackHostHeader("localhost:19480"), true);
  assert.equal(isAllowedLoopbackHostHeader("[::1]:19480"), true);
  assert.equal(isAllowedLoopbackHostHeader("evil.com:19480"), false);
  assert.equal(isAllowedLoopbackHostHeader(undefined), false);
});

test("Sandboxed expression engine supports optional chaining (?.) and array literals", () => {
  const scope = {
    args: { state: "open" },
    item: { user: null as null | { login: string }, tags: ["firefox", "bidi"] },
  };
  assert.equal(resolveTemplate("${{ item?.user?.login ?? 'anonymous' }}", scope), "anonymous");
  assert.equal(resolveTemplate("${{ item?.tags?.[1] }}", scope), "bidi");
  assert.equal(evalExpression("['open', 'closed'].includes(args.state)", scope), true);
  assert.equal(evalExpression("['merged'].includes(args.state)", scope), false);
});

test("Write-access adapters require explicit confirmWrite authorization", async () => {
  const reg = new AdapterRegistry();
  reg.register(
    defineAdapter({
      site: "demo",
      name: "post",
      description: "State-changing write test adapter",
      access: "write",
      browser: false,
      run: async () => [{ posted: true }],
    }),
  );
  const client = new TabPipeClient();
  await assert.rejects(
    () => reg.execute("demo", "post", {}, client, "auto"),
    (err: unknown) => err instanceof ValidationError && /access="write"/.test(err.message),
  );
  const ok = await reg.execute("demo", "post", {}, client, "auto", { confirmWrite: true });
  assert.deepEqual(ok.data, [{ posted: true }]);
});

test("fetchWithTimeout retries transient 503 on GET and raises TimeoutError on stalled sockets", async () => {
  let hits = 0;
  const srv = http.createServer((req, res) => {
    hits += 1;
    if (req.url === "/transient" && hits === 1) {
      res.writeHead(503);
      res.end("busy");
      return;
    }
    if (req.url === "/stall") {
      return; // intentionally hang
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, hits }));
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as { port: number }).port;

  try {
    const recovered = await fetchWithTimeout(`http://127.0.0.1:${port}/transient`, { timeoutMs: 2000, retries: 1 });
    assert.equal(recovered.status, 200);
    assert.equal(hits, 2);

    await assert.rejects(
      () => fetchWithTimeout(`http://127.0.0.1:${port}/stall`, { timeoutMs: 250, retries: 0 }),
      (err: unknown) => err instanceof TimeoutError,
    );
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
});

test("Full-fidelity Markdown export preserves long multi-paragraph content and inferFormatFromPath detects extensions", () => {
  assert.equal(inferFormatFromPath("report.csv"), "csv");
  assert.equal(inferFormatFromPath("chat.md"), "md");
  assert.equal(inferFormatFromPath("feed.jsonl"), "ndjson");
  assert.equal(inferFormatFromPath("config.yaml"), "yaml");
  assert.equal(inferFormatFromPath("raw.json"), "json");

  const longParagraph = `${"A".repeat(450)}\n${"B".repeat(450)}`;
  const md = formatOutput([{ turn: 1, role: "assistant", content: longParagraph }], "md", ["turn", "role", "content"]);
  assert.ok(md.includes("A".repeat(450)), "Markdown export must not truncate long AI answers at 140 chars");
  assert.ok(md.includes("<br>"), "Markdown table cells must encode newlines cleanly as <br>");
});

test("Pure-Node build-extension.mjs produces deterministic byte-identical XPI archives", () => {
  const root = process.cwd();
  const script = path.join(root, "scripts", "build-extension.mjs");
  const xpi = path.join(root, "dist-extension", "tabpipe-firefox-0.2.0.xpi");
  execFileSync(process.execPath, [script], { stdio: "ignore" });
  const buf1 = fs.readFileSync(xpi);
  assert.equal(buf1.readUInt32LE(0), 0x04034b50, "XPI must start with valid ZIP local file header signature");
  const hash1 = createHash("sha256").update(buf1).digest("hex");

  execFileSync(process.execPath, [script], { stdio: "ignore" });
  const hash2 = createHash("sha256").update(fs.readFileSync(xpi)).digest("hex");
  assert.equal(hash1, hash2, "Rebuilding unchanged extension must yield identical SHA-256");
});

test("AdapterRegistry.validateSpec passes valid YAML adapters and catches broken expressions statically", async () => {
  const reg = new AdapterRegistry();
  const lobsters = await reg.loadYamlFile(path.join(process.cwd(), "examples", "adapters", "lobsters-hot.yaml"));
  const okReport = reg.validateSpec(lobsters);
  assert.equal(okReport.valid, true);
  assert.deepEqual(okReport.errors, []);

  const brokenReport = reg.validateSpec({
    site: "bad site!",
    name: "list",
    description: "Broken expression test",
    columns: ["CamelCol"],
    pipeline: [{ map: { title: "${{ item..broken( }}" } }],
  });
  assert.equal(brokenReport.valid, false);
  assert.ok(brokenReport.errors.some((e) => /Invalid site namespace/.test(e)));
  assert.ok(brokenReport.errors.some((e) => /Invalid expression/.test(e)));
  assert.ok(brokenReport.warnings.some((w) => /not snake_case/.test(w)));
});

test("Pipeline fan-out fetch tolerates single-item HTTP errors and validates sort.by paths", async () => {
  const srv = http.createServer((req, res) => {
    if (req.url === "/ids") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify([1, 2, 3]));
      return;
    }
    if (req.url === "/item/2") {
      res.writeHead(404);
      res.end("deleted");
      return;
    }
    const id = Number(req.url?.split("/").pop() ?? 0);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ id, score: id * 10 }));
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as { port: number }).port;

  const fakeCtx = {
    client: new TabPipeClient(),
    engine: "auto" as const,
    args: {},
    withPage: async <T>(): Promise<T> => {
      throw new Error("unexpected browser");
    },
  };
  const spec = defineAdapter({ site: "fan", name: "test", description: "fanout test", browser: false });

  try {
    const rows = (await runPipeline(
      spec,
      [
        { fetch: { url: `http://127.0.0.1:${port}/ids` } },
        { map: { id: "${{ item }}" } },
        { fetch: { url: `http://127.0.0.1:${port}/item/\${{ item.id }}` } },
        { filter: "Boolean(item && item.id)" },
        { sort: { by: "score", order: "desc" } },
      ],
      fakeCtx,
    )) as Array<{ id: number; score: number }>;
    assert.deepEqual(rows, [
      { id: 3, score: 30 },
      { id: 1, score: 10 },
    ]);

    await assert.rejects(
      () => runPipeline(spec, [{ select: "[1, 2]" }, { sort: "a; evil()" }], fakeCtx),
      /Invalid sort property path/,
    );
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
});
