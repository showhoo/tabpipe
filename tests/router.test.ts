import assert from "node:assert/strict";
import test from "node:test";
import { DualEngineRouter } from "../src/engines/router.js";
import type { BidiEngine } from "../src/engines/bidi-engine.js";
import type { ExtensionEngine } from "../src/engines/extension-engine.js";
import { BridgeDisconnectedError, DomainBlockedError, EngineUpgradeRequiredError } from "../src/shared/errors.js";
import { BIDI_CAPABILITIES, EXTENSION_CAPABILITIES, type DomainPolicy } from "../src/shared/protocol.js";

function createFakeExt(available: boolean) {
  return {
    kind: "extension" as const,
    isAvailable: () => available,
    capabilities: () => EXTENSION_CAPABILITIES,
    listTabs: async () => [{ id: 1, title: "Example", url: "https://example.com", active: true, engine: "extension" as const }],
    click: async (_tabId: number | string, target: string) => ({ clicked: true, target, engine: "extension" as const }),
    screenshot: async () => ({ format: "png" as const, base64: "EXT_PNG", fullPage: false, engine: "extension" as const }),
    setFiles: async () => { throw new EngineUpgradeRequiredError("file_upload"); },
  } as unknown as ExtensionEngine;
}

function createFakeBidi(available: boolean, connectResult = available) {
  let live = available;
  return {
    kind: "bidi" as const,
    isAvailable: () => live,
    connect: async () => {
      live = connectResult;
      return connectResult;
    },
    capabilities: () => BIDI_CAPABILITIES,
    listTabs: async () => [{ id: "ctx-1", title: "BiDi Tab", url: "https://example.com", active: true, engine: "bidi" as const }],
    click: async (_tabId: number | string, target: string) => ({ clicked: true, target, engine: "bidi" as const }),
    screenshot: async (_tabId: number | string, opts?: { fullPage?: boolean }) => ({
      format: "png" as const,
      base64: "BIDI_FULL_PNG",
      fullPage: Boolean(opts?.fullPage),
      engine: "bidi" as const,
    }),
    setFiles: async (_tabId: number | string, _sel: string, files: string[]) => ({
      uploaded: true,
      count: files.length,
      engine: "bidi" as const,
    }),
  } as unknown as BidiEngine;
}

const openPolicy: DomainPolicy = { mode: "allow_all_except_blocked", allow: [], block: ["bank.example.com"] };

test("DualEngineRouter defaults to zero-restart Engine 1 for standard operations", async () => {
  const router = new DualEngineRouter(createFakeExt(true), createFakeBidi(true), () => openPolicy);
  const tabsRes = await router.listTabs("auto");
  assert.equal(tabsRes.decision.engine, "extension");
  assert.equal(tabsRes.decision.upgraded, false);

  const clickRes = await router.click(1, "@e1", { trusted: false }, "auto");
  assert.equal(clickRes.decision.engine, "extension");
});

test("DualEngineRouter auto-upgrades to Engine 2 BiDi for trusted input, fullPage screenshot and uploads", async () => {
  const router = new DualEngineRouter(createFakeExt(true), createFakeBidi(false, true), () => openPolicy);

  const trustedClick = await router.click(1, "@e2", { trusted: true }, "auto");
  assert.equal(trustedClick.decision.engine, "bidi");
  assert.equal(trustedClick.decision.upgraded, true);

  const fullShot = await router.screenshot(1, { fullPage: true }, "auto");
  assert.equal(fullShot.decision.engine, "bidi");
  assert.equal(fullShot.screenshot.fullPage, true);

  const upload = await router.setFiles(1, "input[type=file]", ["/tmp/demo.pdf"], "auto");
  assert.equal(upload.decision.engine, "bidi");
  assert.equal(upload.count, 1);
});

test("DualEngineRouter raises EngineUpgradeRequiredError with hint when BiDi is unavailable", async () => {
  const router = new DualEngineRouter(createFakeExt(true), createFakeBidi(false, false), () => openPolicy);
  await assert.rejects(
    () => router.setFiles(1, "input[type=file]", ["/tmp/demo.pdf"], "auto"),
    (err: unknown) => {
      assert.ok(err instanceof EngineUpgradeRequiredError);
      assert.match(err.hint ?? "", /--remote-debugging-port/);
      return true;
    },
  );
});

test("DualEngineRouter falls back gracefully to Engine 2 BiDi when Engine 1 extension is offline", async () => {
  const router = new DualEngineRouter(createFakeExt(false), createFakeBidi(true), () => openPolicy);
  const res = await router.listTabs("auto");
  assert.equal(res.decision.engine, "bidi");
  assert.equal(res.tabs[0]?.id, "ctx-1");
});

test("DualEngineRouter throws BridgeDisconnectedError when both engines are offline", async () => {
  const router = new DualEngineRouter(createFakeExt(false), createFakeBidi(false, false), () => openPolicy);
  await assert.rejects(() => router.listTabs("auto"), BridgeDisconnectedError);
});

test("DualEngineRouter enforces domain blocklist, allowlist_only mode and HTTP(S)-only schemes", () => {
  const router = new DualEngineRouter(createFakeExt(true), createFakeBidi(false), () => openPolicy);
  assert.doesNotThrow(() => router.assertUrlAllowed("https://news.ycombinator.com"));
  assert.throws(() => router.assertUrlAllowed("https://sub.bank.example.com/login"), DomainBlockedError);
  assert.throws(() => router.assertUrlAllowed("file:///etc/passwd"), DomainBlockedError);
  assert.throws(() => router.assertUrlAllowed("about:config"), DomainBlockedError);
  assert.throws(() => router.assertUrlAllowed("javascript:alert(1)"), DomainBlockedError);

  const strictRouter = new DualEngineRouter(createFakeExt(true), createFakeBidi(false), () => ({
    mode: "allowlist_only",
    allow: ["*.github.com"],
    block: [],
  }));
  assert.doesNotThrow(() => strictRouter.assertUrlAllowed("https://api.github.com/repos/showhoo/tabpipe"));
  assert.throws(() => strictRouter.assertUrlAllowed("https://example.com"), DomainBlockedError);
});

test("DualEngineRouter blocks snapshot, click, evaluate, and screenshot on already-open tabs matching blocked domains", async () => {
  const extWithBankTab = {
    kind: "extension" as const,
    isAvailable: () => true,
    capabilities: () => EXTENSION_CAPABILITIES,
    listTabs: async () => [
      { id: 1, title: "Allowed", url: "https://example.com/docs", active: false, engine: "extension" as const },
      { id: 99, title: "Online Banking", url: "https://portal.bank.example.com/account", active: true, engine: "extension" as const },
    ],
    snapshot: async () => ({ url: "https://example.com/docs", title: "Allowed", engine: "extension" as const, textPreview: "", nodes: [], truncated: false }),
    click: async (_tabId: number | string, target: string) => ({ clicked: true, target, engine: "extension" as const }),
    evaluate: async () => "ok",
    screenshot: async () => ({ format: "png" as const, base64: "PNG", fullPage: false, engine: "extension" as const }),
  } as unknown as ExtensionEngine;

  const router = new DualEngineRouter(extWithBankTab, createFakeBidi(false), () => openPolicy);
  // Allowed open tab succeeds
  const okSnap = await router.snapshot(1);
  assert.equal(okSnap.snapshot.title, "Allowed");

  // Blocked open tab is rejected across all inspection/action primitives
  await assert.rejects(() => router.snapshot(99), DomainBlockedError);
  await assert.rejects(() => router.click(99, "@e1"), DomainBlockedError);
  await assert.rejects(() => router.evaluate(99, "document.title"), DomainBlockedError);
  await assert.rejects(() => router.screenshot(99), DomainBlockedError);
});

test("DualEngineRouter translates WebExtension numeric tabId to matching BiDi context UUID across multiple open tabs", async () => {
  let receivedBidiTabId: number | string = "";
  const extMulti = {
    kind: "extension" as const,
    isAvailable: () => true,
    capabilities: () => EXTENSION_CAPABILITIES,
    listTabs: async () => [
      { id: 101, title: "Docs", url: "https://isot.si/docs", active: false, engine: "extension" as const },
      { id: 102, title: "Target App", url: "https://example.com/workspace", active: true, engine: "extension" as const },
      { id: 103, title: "Other", url: "https://news.ycombinator.com", active: false, engine: "extension" as const },
    ],
  } as unknown as ExtensionEngine;

  const bidiMulti = {
    kind: "bidi" as const,
    isAvailable: () => true,
    connect: async () => true,
    capabilities: () => BIDI_CAPABILITIES,
    listTabs: async () => [
      { id: "uuid-ctx-1", title: "Docs", url: "https://isot.si/docs", active: false, engine: "bidi" as const },
      { id: "uuid-ctx-2", title: "Target App", url: "https://example.com/workspace", active: true, engine: "bidi" as const },
      { id: "uuid-ctx-3", title: "Other", url: "https://news.ycombinator.com", active: false, engine: "bidi" as const },
    ],
    click: async (tabId: number | string, target: string) => {
      receivedBidiTabId = tabId;
      return { clicked: true, target, engine: "bidi" as const };
    },
  } as unknown as BidiEngine;

  const router = new DualEngineRouter(extMulti, bidiMulti, () => openPolicy);
  const res = await router.click(102, "@e4", { trusted: true }, "auto");
  assert.equal(res.decision.engine, "bidi");
  assert.equal(receivedBidiTabId, "uuid-ctx-2", "Numeric WebExtension tabId 102 must map to uuid-ctx-2 on BiDi auto-upgrade");
});
