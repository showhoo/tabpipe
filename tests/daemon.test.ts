import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { TabPipeClient } from "../src/daemon/client.js";
import { TabPipeDaemon } from "../src/daemon/server.js";
import { resolveConfig } from "../src/shared/config.js";
import { TabPipeError } from "../src/shared/errors.js";

test("TabPipeDaemon end-to-end: auth, Origin guard, simulated Firefox extension, leases and policy", async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "tabpipe-daemon-test-"));
  const cfg = resolveConfig({ homeDir: tmpHome, port: 0 });
  const daemon = new TabPipeDaemon({ config: cfg, writePidFile: false });
  const { host, port, token } = await daemon.start();
  const baseUrl = `http://${host}:${port}`;

  // 1. Unauthorized HTTP request must be rejected with 401
  const unauthRes = await fetch(`${baseUrl}/api/status`);
  assert.equal(unauthRes.status, 401);

  // 2. Malicious website Origin on WS upgrade must be rejected with 403
  await assert.rejects(
    () =>
      new Promise<void>((resolve, reject) => {
        const evilWs = new WebSocket(`ws://${host}:${port}/ws/extension?token=${token}`, {
          headers: { Origin: "https://evil.example.com" },
        });
        evilWs.once("open", () => {
          evilWs.close();
          resolve();
        });
        evilWs.once("error", reject);
      }),
  );

  // 3. Connect simulated Firefox MV3 extension over authenticated loopback WS
  let nextTabId = 100;
  const openTabs = new Map<number, { id: number; title: string; url: string; active: boolean; engine: "extension" }>([
    [1, { id: 1, title: "Mozilla Home", url: "https://www.mozilla.org/", active: true, engine: "extension" }],
  ]);
  const closedTabs: number[] = [];

  const extWs = new WebSocket(`ws://${host}:${port}/ws/extension?token=${token}`, {
    headers: { Origin: "moz-extension://tabpipe-test-uuid" },
  });

  await new Promise<void>((resolve, reject) => {
    extWs.once("open", () => {
      extWs.send(
        JSON.stringify({
          type: "hello",
          extensionVersion: "0.1.0",
          browserName: "Firefox 142 (Simulated)",
          capabilities: ["tabs", "navigate", "eval_main", "dom_snapshot", "synthetic_input", "page_fetch", "cookies", "visible_screenshot", "tab_groups"],
          paused: false,
        }),
      );
      resolve();
    });
    extWs.once("error", reject);
  });

  extWs.on("message", (raw) => {
    const msg = JSON.parse(raw.toString("utf8")) as { type: string; id: string; method: string; params: Record<string, unknown> };
    if (msg.type !== "rpc_request") return;
    let result: unknown;
    if (msg.method === "tabs.list") {
      result = [...openTabs.values()];
    } else if (msg.method === "tabs.open") {
      const id = nextTabId++;
      const tab = { id, title: "Leased Page", url: String(msg.params.url), active: false, engine: "extension" as const };
      openTabs.set(id, tab);
      result = tab;
    } else if (msg.method === "tabs.close") {
      const id = Number(msg.params.tabId);
      openTabs.delete(id);
      closedTabs.push(id);
      result = { closed: true };
    } else if (msg.method === "dom.snapshot") {
      result = {
        url: "https://www.mozilla.org/",
        title: "Mozilla Home",
        engine: "extension",
        textPreview: "Hello Firefox",
        nodes: [{ ref: "@e1", role: "link", tag: "a", name: "Download", href: "https://www.mozilla.org/firefox/", selector: '[data-tabpipe-ref="@e1"]' }],
        truncated: false,
      };
    } else if (msg.method === "dom.click") {
      result = { clicked: true, target: msg.params.target, engine: "extension" };
    } else {
      result = { ok: true };
    }
    extWs.send(JSON.stringify({ type: "rpc_response", id: msg.id, ok: true, result }));
  });

  // Give daemon a brief tick to process hello frame
  await new Promise((r) => setTimeout(r, 50));

  const clientCfg = resolveConfig({ homeDir: tmpHome, port });
  const client = new TabPipeClient(clientCfg);

  try {
    const status = await client.status();
    assert.equal(status.engines.extension.connected, true);
    assert.equal(status.engines.extension.browserName, "Firefox 142 (Simulated)");

    // List tabs via Engine 1
    const tabsRes = await client.browser<Array<{ id: number; url: string }>>("tabs");
    assert.equal(tabsRes.decision?.engine, "extension");
    assert.equal(tabsRes.data[0]?.url, "https://www.mozilla.org/");

    // Snapshot + click via Engine 1
    const snap = await client.browser<{ nodes: Array<{ ref: string }> }>("snapshot");
    assert.equal(snap.data.nodes[0]?.ref, "@e1");
    const clicked = await client.browser<{ clicked: boolean }>("click", { target: "@e1" });
    assert.equal(clicked.data.clicked, true);

    // Tab Lease acquire -> release closes newly opened leased tab cleanly
    const lease = await client.browser<{ leaseId: string; tabId: number }>("lease.acquire", {
      url: "https://news.ycombinator.com/",
      owner: "test-suite",
    });
    assert.equal(lease.data.tabId, 100);
    assert.equal(openTabs.has(100), true);
    const released = await client.browser<{ released: boolean; closedTab: boolean }>("lease.release", {
      leaseId: lease.data.leaseId,
    });
    assert.equal(released.data.closedTab, true);
    assert.ok(closedTabs.includes(100));

    // Domain policy blocks forbidden domain
    await client.setPolicy({ mode: "allow_all_except_blocked", allow: [], block: ["blocked.test"] });
    await assert.rejects(
      () => client.browser("open", { url: "https://blocked.test/secret" }),
      (err: unknown) => err instanceof TabPipeError && err.code === "DOMAIN_BLOCKED",
    );

    // Pause kill-switch immediately rejects RPC
    extWs.send(JSON.stringify({ type: "state", paused: true }));
    await new Promise((r) => setTimeout(r, 40));
    await assert.rejects(
      () => client.browser("tabs", {}, "extension"),
      (err: unknown) => err instanceof TabPipeError && err.code === "BRIDGE_DISCONNECTED",
    );
  } finally {
    extWs.close();
    await daemon.stop();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
