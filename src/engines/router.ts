import { BridgeDisconnectedError, DomainBlockedError, EngineUpgradeRequiredError } from "../shared/errors.js";
import {
  evaluateDomainPolicy,
  type Capability,
  type CookieEntry,
  type DomExtractResult,
  type DomExtractSpec,
  type DomainPolicy,
  type EnginePreference,
  type ScreenshotResult,
  type SnapshotResult,
  type TabInfo,
} from "../shared/protocol.js";
import type { BidiEngine } from "./bidi-engine.js";
import type { ExtensionEngine } from "./extension-engine.js";
import type {
  ClickOptions,
  EngineBackend,
  EvalOptions,
  FillOptions,
  HoverOptions,
  OpenTabOptions,
  PageFetchRequest,
  PageFetchResponse,
  PressOptions,
  RouteDecision,
  ScreenshotOptions,
  ScrollOptions,
  SnapshotOptions,
  WaitOptions,
} from "./types.js";

/**
 * Dual-Engine Adaptive Router (双引擎自适应路由):
 * - Engine 1 (Extension): zero-restart default for 90%+ session reads, scripting (world: MAIN),
 *   cookies, tab groups, synthetic interactions, and viewport screenshots.
 * - Engine 2 (WebDriver BiDi): auto-selected whenever an operation demands trusted input,
 *   native file uploads, cross-origin frame access, full-page screenshots, or network interception,
 *   or when Engine 1 is absent while a BiDi session is live.
 */
export class DualEngineRouter {
  constructor(
    private readonly extensionEngine: ExtensionEngine,
    private readonly bidiEngine: BidiEngine,
    private readonly getPolicy: () => DomainPolicy,
  ) {}

  assertUrlAllowed(url: string): void {
    const verdict = evaluateDomainPolicy(url, this.getPolicy());
    if (!verdict.allowed) {
      throw new DomainBlockedError(url, verdict.reason ?? "Blocked by domain policy.");
    }
  }

  /**
   * Resolves a tabId onto `backend` (transparently translating WebExtension numeric tabIds
   * <-> WebDriver BiDi browsingContext UUIDs when auto-upgrading across engines!) and
   * enforces domain policy against the target tab's current URL.
   */
  private async resolveAndAssertTab(
    backend: EngineBackend,
    tabId: number | string,
    opts?: { enforcePolicy?: boolean },
  ): Promise<number | string> {
    const tabs = await backend.listTabs();
    let target = tabs.find((t) => String(t.id) === String(tabId));

    if (!target && tabs.length > 0) {
      const sibling: EngineBackend = backend.kind === "bidi" ? this.extensionEngine : this.bidiEngine;
      if (sibling.isAvailable()) {
        try {
          const siblingTabs = await sibling.listTabs();
          const srcIdx = siblingTabs.findIndex((t) => String(t.id) === String(tabId));
          if (srcIdx !== -1) {
            const srcTab = siblingTabs[srcIdx]!;
            const sameUrlBefore = siblingTabs.slice(0, srcIdx).filter((t) => t.url === srcTab.url).length;
            const sameUrlTargets = tabs.filter((t) => t.url === srcTab.url);
            target =
              sameUrlTargets[sameUrlBefore] ??
              sameUrlTargets[0] ??
              (srcTab.active ? tabs.find((t) => t.active) : undefined) ??
              tabs[srcIdx];
          }
        } catch {
          // Best-effort cross-engine tab translation
        }
      }
    }

    if (opts?.enforcePolicy !== false && target && target.url && target.url !== "about:blank") {
      this.assertUrlAllowed(target.url);
    }
    return target ? target.id : tabId;
  }

  async selectEngine(
    requiredCapabilities: Capability[],
    preference: EnginePreference = "auto",
  ): Promise<{ backend: EngineBackend; decision: RouteDecision }> {
    const extCaps = this.extensionEngine.capabilities();
    const bidiCaps = this.bidiEngine.capabilities();
    const extSupportsAll = requiredCapabilities.every((c) => extCaps.has(c));
    const bidiSupportsAll = requiredCapabilities.every((c) => bidiCaps.has(c));
    const missingFromExt = requiredCapabilities.find((c) => !extCaps.has(c));

    if (preference === "extension") {
      if (!extSupportsAll) {
        throw new EngineUpgradeRequiredError(
          missingFromExt ?? "bidi",
          `Requested --engine extension, but capability "${missingFromExt}" requires Engine 2 (WebDriver BiDi).`,
        );
      }
      if (!this.extensionEngine.isAvailable()) {
        throw new BridgeDisconnectedError();
      }
      return {
        backend: this.extensionEngine,
        decision: { engine: "extension", reason: "Explicitly pinned to Engine 1 (extension).", upgraded: false },
      };
    }

    if (preference === "bidi") {
      if (!bidiSupportsAll) {
        throw new EngineUpgradeRequiredError(
          requiredCapabilities.find((c) => !bidiCaps.has(c)) ?? "unknown",
          "Engine 2 (WebDriver BiDi) does not support all requested capabilities.",
        );
      }
      if (!this.bidiEngine.isAvailable()) {
        const connected = await this.bidiEngine.connect();
        if (!connected) {
          throw new EngineUpgradeRequiredError(requiredCapabilities[0] ?? "bidi");
        }
      }
      return {
        backend: this.bidiEngine,
        decision: { engine: "bidi", reason: "Explicitly pinned to Engine 2 (WebDriver BiDi).", upgraded: true },
      };
    }

    // Auto adaptive mode
    if (!extSupportsAll) {
      if (!this.bidiEngine.isAvailable()) {
        const connected = await this.bidiEngine.connect();
        if (!connected) {
          throw new EngineUpgradeRequiredError(missingFromExt ?? "bidi");
        }
      }
      return {
        backend: this.bidiEngine,
        decision: {
          engine: "bidi",
          reason: `Auto-upgraded to Engine 2 (WebDriver BiDi) for capability "${missingFromExt}".`,
          upgraded: true,
        },
      };
    }

    // Default to zero-restart Engine 1 when connected
    if (this.extensionEngine.isAvailable()) {
      return {
        backend: this.extensionEngine,
        decision: { engine: "extension", reason: "Default zero-restart Engine 1 (Firefox MV3 extension).", upgraded: false },
      };
    }

    // Graceful fallback: if extension is offline but Firefox BiDi is live and supports the op
    if (bidiSupportsAll && (this.bidiEngine.isAvailable() || (await this.bidiEngine.connect()))) {
      return {
        backend: this.bidiEngine,
        decision: {
          engine: "bidi",
          reason: "Engine 1 extension disconnected; seamlessly fell back to live Engine 2 (WebDriver BiDi).",
          upgraded: true,
        },
      };
    }

    throw new BridgeDisconnectedError();
  }

  async listTabs(pref: EnginePreference = "auto"): Promise<{ tabs: TabInfo[]; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["tabs"], pref);
    return { tabs: await backend.listTabs(), decision };
  }

  async openTab(url: string, opts?: OpenTabOptions, pref: EnginePreference = "auto"): Promise<{ tab: TabInfo; decision: RouteDecision }> {
    this.assertUrlAllowed(url);
    const { backend, decision } = await this.selectEngine(["tabs", "navigate"], pref);
    return { tab: await backend.openTab(url, opts), decision };
  }

  async closeTab(tabId: number | string, pref: EnginePreference = "auto"): Promise<{ decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["tabs"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId, { enforcePolicy: false });
    await backend.closeTab(resolvedId);
    return { decision };
  }

  async focusTab(tabId: number | string, pref: EnginePreference = "auto"): Promise<{ focused: boolean; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["tabs"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId, { enforcePolicy: false });
    const res = await backend.focusTab(resolvedId);
    return { focused: res.focused, decision };
  }

  async navigate(tabId: number | string, url: string, pref: EnginePreference = "auto"): Promise<{ url: string; title: string; decision: RouteDecision }> {
    this.assertUrlAllowed(url);
    const { backend, decision } = await this.selectEngine(["navigate"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId, { enforcePolicy: false });
    const res = await backend.navigate(resolvedId, url);
    return { ...res, decision };
  }

  async goBack(tabId: number | string, pref: EnginePreference = "auto"): Promise<{ url: string; title: string; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["navigate"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.goBack(resolvedId);
    return { url: res.url, title: res.title, decision };
  }

  async goForward(tabId: number | string, pref: EnginePreference = "auto"): Promise<{ url: string; title: string; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["navigate"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.goForward(resolvedId);
    return { url: res.url, title: res.title, decision };
  }

  async reload(tabId: number | string, pref: EnginePreference = "auto"): Promise<{ url: string; title: string; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["navigate"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.reload(resolvedId);
    return { url: res.url, title: res.title, decision };
  }

  async evaluate(tabId: number | string, expression: string, opts?: EvalOptions, pref: EnginePreference = "auto"): Promise<{ value: unknown; decision: RouteDecision }> {
    const cap: Capability = opts?.world === "ISOLATED" ? "eval_isolated" : "eval_main";
    const { backend, decision } = await this.selectEngine([cap], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    return { value: await backend.evaluate(resolvedId, expression, opts), decision };
  }

  async extract(tabId: number | string, spec: DomExtractSpec, pref: EnginePreference = "auto"): Promise<{ extracted: DomExtractResult; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    return { extracted: await backend.extract(resolvedId, spec), decision };
  }

  async snapshot(tabId: number | string, opts?: SnapshotOptions, pref: EnginePreference = "auto"): Promise<{ snapshot: SnapshotResult; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    return { snapshot: await backend.snapshot(resolvedId, opts), decision };
  }

  async getText(tabId: number | string, target?: string, maxChars?: number, pref: EnginePreference = "auto"): Promise<{ text: string; url: string; title: string; truncated: boolean; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.getText(resolvedId, target, maxChars);
    return { text: res.text, url: res.url, title: res.title, truncated: res.truncated, decision };
  }

  async click(tabId: number | string, target: string, opts?: ClickOptions, pref: EnginePreference = "auto"): Promise<{ clicked: boolean; target: string; decision: RouteDecision }> {
    const cap: Capability = opts?.trusted ? "trusted_input" : "synthetic_input";
    const { backend, decision } = await this.selectEngine([cap], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.click(resolvedId, target, opts);
    return { clicked: res.clicked, target: res.target, decision };
  }

  async fill(tabId: number | string, target: string, value: string, opts?: FillOptions, pref: EnginePreference = "auto"): Promise<{ filled: boolean; target: string; decision: RouteDecision }> {
    const cap: Capability = opts?.trusted ? "trusted_input" : "synthetic_input";
    const { backend, decision } = await this.selectEngine([cap], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.fill(resolvedId, target, value, opts);
    return { filled: res.filled, target: res.target, decision };
  }

  async hover(tabId: number | string, target: string, opts?: HoverOptions, pref: EnginePreference = "auto"): Promise<{ hovered: boolean; target: string; decision: RouteDecision }> {
    const cap: Capability = opts?.trusted ? "trusted_input" : "synthetic_input";
    const { backend, decision } = await this.selectEngine([cap], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.hover(resolvedId, target, opts);
    return { hovered: res.hovered, target: res.target, decision };
  }

  async select(tabId: number | string, target: string, value: string, pref: EnginePreference = "auto"): Promise<{ selected: boolean; value: string; label: string; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["synthetic_input"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.select(resolvedId, target, value);
    return { selected: res.selected, value: res.value, label: res.label, decision };
  }

  async press(tabId: number | string, key: string, opts?: PressOptions, pref: EnginePreference = "auto"): Promise<{ pressed: boolean; key: string; decision: RouteDecision }> {
    const cap: Capability = opts?.trusted ? "trusted_input" : "synthetic_input";
    const { backend, decision } = await this.selectEngine([cap], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.press(resolvedId, key, opts);
    return { pressed: res.pressed, key: res.key, decision };
  }

  async scroll(tabId: number | string, opts?: ScrollOptions, pref: EnginePreference = "auto"): Promise<{ scrolled: boolean; scrollX: number; scrollY: number; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.scroll(resolvedId, opts);
    return { scrolled: res.scrolled, scrollX: res.scrollX, scrollY: res.scrollY, decision };
  }

  async waitFor(tabId: number | string, opts: WaitOptions, pref: EnginePreference = "auto"): Promise<{ matched: boolean; url: string; title: string; elapsedMs: number; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.waitFor(resolvedId, opts);
    return { matched: res.matched, url: res.url, title: res.title, elapsedMs: res.elapsedMs, decision };
  }

  async pageFetch(tabId: number | string, req: PageFetchRequest, pref: EnginePreference = "auto"): Promise<{ response: PageFetchResponse; decision: RouteDecision }> {
    this.assertUrlAllowed(req.url);
    const { backend, decision } = await this.selectEngine(["page_fetch"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    return { response: await backend.pageFetch(resolvedId, req), decision };
  }

  async getCookies(url: string, pref: EnginePreference = "auto"): Promise<{ cookies: CookieEntry[]; decision: RouteDecision }> {
    this.assertUrlAllowed(url);
    const { backend, decision } = await this.selectEngine(["cookies"], pref);
    return { cookies: await backend.getCookies(url), decision };
  }

  async screenshot(tabId: number | string, opts?: ScreenshotOptions, pref: EnginePreference = "auto"): Promise<{ screenshot: ScreenshotResult; decision: RouteDecision }> {
    const cap: Capability = opts?.fullPage ? "full_page_screenshot" : "visible_screenshot";
    const { backend, decision } = await this.selectEngine([cap], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    return { screenshot: await backend.screenshot(resolvedId, opts), decision };
  }

  async setFiles(tabId: number | string, selector: string, files: string[], pref: EnginePreference = "auto"): Promise<{ uploaded: boolean; count: number; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["file_upload"], pref);
    const resolvedId = await this.resolveAndAssertTab(backend, tabId);
    const res = await backend.setFiles(resolvedId, selector, files);
    return { uploaded: res.uploaded, count: res.count, decision };
  }
}
