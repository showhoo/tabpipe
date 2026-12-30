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

test("All 75+ built-in site adapters across 42 namespaces register with zero collisions and snake_case columns", () => {
  const reg = new AdapterRegistry();
  reg.registerMany(BUILTIN_ADAPTERS);
  const all = reg.list();

  // Zero collision check: every BUILTIN_ADAPTERS entry must have a unique site:name key
  assert.equal(all.length, BUILTIN_ADAPTERS.length, "Duplicate site:command found in BUILTIN_ADAPTERS");
  assert.ok(all.length >= 75, `Expected >=75 built-in commands, got ${all.length}`);

  const sites = new Set(all.map((a) => a.site));
  const expectedNamespaces = [
    // 1. Industrial sourcing, tender/bidding & enterprise verification
    "1688", "qcc", "tianyancha", "cg95306", "cebpub", "jd", "taobao", "amazon",
    // 2. Overseas marketing & tech communities
    "producthunt", "linkedin", "tiktok", "youtube", "devto", "medium", "bluesky", "pinterest", "gsc",
    "x", "reddit", "hackernews",
    // 3. AI workspaces, chat exporters & Chinese content/PKM
    "chatgpt", "claude", "gemini", "deepseek", "kimi",
    "weixin", "douyin", "weibo", "feishu", "weread", "juejin",
    "bilibili", "xiaohongshu", "zhihu", "v2ex",
    // 4. Developer competitor & store intelligence + universal page & research
    "amo", "cws", "npm", "pypi", "github", "arxiv", "page",
  ];
  for (const ns of expectedNamespaces) {
    assert.ok(sites.has(ns), `Missing expected built-in namespace: ${ns}`);
  }

  for (const spec of all) {
    assert.ok(spec.description.length >= 8, `Description too short for ${spec.site} ${spec.name}`);
    for (const col of spec.columns ?? []) {
      assert.match(col, /^[a-z][a-z0-9_]*$/, `Column "${col}" in ${spec.site} ${spec.name} must be snake_case`);
    }
  }
});

test("Logged-in adapters (X, ChatGPT export, Weixin, QCC, 1688) extract rows and enforce auth/CAPTCHA walls", async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "tabpipe-builtins-"));
  const cfg = resolveConfig({ homeDir: tmpHome, port: 0 });
  const daemon = new TabPipeDaemon({ config: cfg, writePidFile: false });
  const { host, port, token } = await daemon.start();

  let mode: "x" | "chatgpt" | "weixin" | "login" | "captcha" = "x";
  const extWs = new WebSocket(`ws://${host}:${port}/ws/extension?token=${token}`, {
    headers: { Origin: "moz-extension://tabpipe-builtins-test" },
  });

  await new Promise<void>((resolve, reject) => {
    extWs.once("open", () => {
      extWs.send(JSON.stringify({ type: "hello", extensionVersion: "0.2.0", browserName: "Firefox", capabilities: ["tabs", "navigate", "dom_snapshot", "page_fetch"], paused: false }));
      resolve();
    });
    extWs.once("error", reject);
  });

  extWs.on("message", (raw) => {
    const msg = JSON.parse(raw.toString("utf8")) as { type: string; id: string; method: string; params: Record<string, unknown> };
    if (msg.type !== "rpc_request") return;
    let result: unknown = {};
    if (msg.method === "tabs.list") {
      result = [{ id: 1, title: "Active ChatGPT", url: "https://chatgpt.com/c/123", active: true, engine: "extension" }];
    } else if (msg.method === "tabs.open") {
      result = { id: 77, title: "Test", url: msg.params.url, active: false, engine: "extension" };
    } else if (msg.method === "tabs.close") {
      result = { closed: true };
    } else if (msg.method === "dom.extract") {
      if (mode === "login") {
        result = { url: "https://www.qcc.com/user_login", title: "Login", authRequired: true, captchaDetected: false, rows: [] };
      } else if (mode === "captcha") {
        result = { url: "https://s.1688.com/", title: "Verify", authRequired: false, captchaDetected: true, rows: [] };
      } else if (mode === "chatgpt") {
        result = {
          url: "https://chatgpt.com/c/123",
          title: "ChatGPT",
          authRequired: false,
          captchaDetected: false,
          rows: [
            { role: "user", content: "Explain Firefox WebDriver BiDi" },
            { role: "assistant", content: "WebDriver BiDi is a W3C bidirectional browser automation protocol." },
          ],
        };
      } else if (mode === "weixin") {
        result = {
          url: "https://mp.weixin.qq.com/s/demo",
          title: "公众号测试文章",
          authRequired: false,
          captchaDetected: false,
          rows: [{ title: "接触网分段绝缘器选型指南", account: "华轨电工程", publish_time: "2026-12-30", content: "详细工程参数..." }],
        };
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
    // 1. X timeline
    const xRes = await reg.execute("x", "timeline", { limit: 5 }, client, "extension");
    assert.equal((xRes.data as Array<{ author: string }>)[0]?.author, "@mozilla");

    // 2. ChatGPT active-tab multi-turn conversation export
    mode = "chatgpt";
    const gptRes = await reg.execute("chatgpt", "export", {}, client, "extension");
    const turns = gptRes.data as Array<{ turn: number; role: string; content: string }>;
    assert.equal(turns.length, 2);
    assert.equal(turns[0]?.turn, 1);
    assert.equal(turns[1]?.role, "assistant");

    // 3. WeChat Official Account article read
    mode = "weixin";
    const wxRes = await reg.execute("weixin", "read", { url: "https://mp.weixin.qq.com/s/demo" }, client, "extension");
    assert.equal((wxRes.data as Array<{ account: string }>)[0]?.account, "华轨电工程");

    // 4. QCC login wall -> AuthRequiredError
    mode = "login";
    await assert.rejects(
      () => reg.execute("qcc", "search", { keyword: "接触网" }, client, "extension"),
      (err: unknown) => err instanceof TabPipeError && err.code === "AUTH_REQUIRED",
    );

    // 5. 1688 slider CAPTCHA -> AUTH_REQUIRED with manual verification hint
    mode = "captcha";
    await assert.rejects(
      () => reg.execute("1688", "search", { keyword: "绝缘子" }, client, "extension"),
      (err: unknown) => err instanceof TabPipeError && err.code === "AUTH_REQUIRED" && /verification/i.test(err.hint ?? ""),
    );
  } finally {
    extWs.close();
    await daemon.stop();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
