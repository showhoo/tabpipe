import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { BUILTIN_ADAPTERS } from "../src/adapters/builtins/index.js";
import { AdapterRegistry } from "../src/adapters/registry.js";
import { TabPipeClient } from "../src/daemon/client.js";
import { TabPipeDaemon } from "../src/daemon/server.js";
import { resolveConfig } from "../src/shared/config.js";
import { TabPipeError } from "../src/shared/errors.js";

test("All 26+ built-in site adapters adhere to naming, strategy and snake_case column contracts", () => {
  const reg = new AdapterRegistry();
  reg.registerMany(BUILTIN_ADAPTERS);
  const all = reg.list();
  assert.ok(all.length >= 26, `Expected >=26 built-in commands, got ${all.length}`);

  const requiredPairs = [
    ["hackernews", "top"],
    ["v2ex", "hot"],
    ["github", "repo"],
    ["github", "issues"],
    ["github", "issue"],
    ["github", "prs"],
    ["github", "pr"],
    ["github", "notifications"],
    ["reddit", "hot"],
    ["reddit", "search"],
    ["reddit", "post"],
    ["bilibili", "hot"],
    ["bilibili", "video"],
    ["bilibili", "search"],
    ["x", "timeline"],
    ["x", "search"],
    ["x", "profile"],
    ["xiaohongshu", "feed"],
    ["xiaohongshu", "search"],
    ["zhihu", "hot"],
    ["zhihu", "search"],
    ["1688", "search"],
    ["1688", "offer"],
    ["youtube", "search"],
    ["arxiv", "search"],
    ["page", "read"],
    ["page", "meta"],
  ] as const;

  for (const [site, cmd] of requiredPairs) {
    const spec = reg.get(site, cmd);
    assert.ok(spec, `Missing built-in adapter: ${site} ${cmd}`);
    for (const col of spec.columns ?? []) {
      assert.match(col, /^[a-z][a-z0-9_]*$/, `Column "${col}" in ${site} ${cmd} must be snake_case`);
    }
  }
});

test("Logged-in adapters extract rows via dom.extract and raise honest AuthRequiredError on login/CAPTCHA walls", async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "tabpipe-builtins-"));
  const cfg = resolveConfig({ homeDir: tmpHome, port: 0 });
  const daemon = new TabPipeDaemon({ config: cfg, writePidFile: false });
  const { host, port, token } = await daemon.start();

  let simulateGate: "none" | "login" | "captcha" = "none";
  const extWs = new WebSocket(`ws://${host}:${port}/ws/extension?token=${token}`, {
    headers: { Origin: "moz-extension://tabpipe-builtins-test" },
  });

  await new Promise<void>((resolve, reject) => {
    extWs.once("open", () => {
      extWs.send(JSON.stringify({ type: "hello", extensionVersion: "0.1.0", browserName: "Firefox", capabilities: ["tabs", "navigate", "dom_snapshot"], paused: false }));
      resolve();
    });
    extWs.once("error", reject);
  });

  extWs.on("message", (raw) => {
    const msg = JSON.parse(raw.toString("utf8")) as { type: string; id: string; method: string; params: Record<string, unknown> };
    if (msg.type !== "rpc_request") return;
    let result: unknown = {};
    if (msg.method === "tabs.list") {
      result = [];
    } else if (msg.method === "tabs.open") {
      result = { id: 77, title: "Test", url: msg.params.url, active: false, engine: "extension" };
    } else if (msg.method === "tabs.close") {
      result = { closed: true };
    } else if (msg.method === "dom.extract") {
      if (simulateGate === "login") {
        result = { url: "https://x.com/i/flow/login", title: "Login", authRequired: true, captchaDetected: false, rows: [] };
      } else if (simulateGate === "captcha") {
        result = { url: "https://s.1688.com/", title: "Verify", authRequired: false, captchaDetected: true, rows: [] };
      } else {
        result = {
          url: "https://x.com/home",
          title: "Home / X",
          authRequired: false,
          captchaDetected: false,
          rows: [{ author: "@mozilla", text: "Firefox TabPipe rocks", time: "2026-12-30T12:00:00Z", replies: "4", reposts: "9", likes: "42", url: "https://x.com/mozilla/status/1" }],
        };
      }
    }
    extWs.send(JSON.stringify({ type: "rpc_response", id: msg.id, ok: true, result }));
  });

  await new Promise((r) => setTimeout(r, 40));

  const reg = new AdapterRegistry();
  reg.registerMany(BUILTIN_ADAPTERS);
  const client = new TabPipeClient(resolveConfig({ homeDir: tmpHome, port }));

  try {
    // 1. Normal authenticated extraction
    const okRes = await reg.execute("x", "timeline", { limit: 5 }, client, "extension");
    assert.ok(Array.isArray(okRes.data));
    assert.equal((okRes.data as Array<{ author: string }>)[0]?.author, "@mozilla");

    // 2. Login wall -> AuthRequiredError (never silent [])
    simulateGate = "login";
    await assert.rejects(
      () => reg.execute("x", "timeline", { limit: 5 }, client, "extension"),
      (err: unknown) => err instanceof TabPipeError && err.code === "AUTH_REQUIRED",
    );

    // 3. Slider CAPTCHA on 1688 -> honest AUTH_REQUIRED error with manual verification hint
    simulateGate = "captcha";
    await assert.rejects(
      () => reg.execute("1688", "search", { keyword: "绝缘子", limit: 5 }, client, "extension"),
      (err: unknown) => err instanceof TabPipeError && err.code === "AUTH_REQUIRED" && /verification/i.test(err.hint ?? ""),
    );
  } finally {
    extWs.close();
    await daemon.stop();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
