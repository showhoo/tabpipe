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

  private async assertTabAllowed(backend: EngineBackend, tabId: number | string): Promise<void> {
    const tabs = await backend.listTabs();
    const target = tabs.find((t) => String(t.id) === String(tabId));
    if (target && target.url && target.url !== "about:blank") {
      this.assertUrlAllowed(target.url);
    }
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
    await backend.closeTab(tabId);
    return { decision };
  }

  async navigate(tabId: number | string, url: string, pref: EnginePreference = "auto"): Promise<{ url: string; title: string; decision: RouteDecision }> {
    this.assertUrlAllowed(url);
    const { backend, decision } = await this.selectEngine(["navigate"], pref);
    const res = await backend.navigate(tabId, url);
    return { ...res, decision };
  }

  async evaluate(tabId: number | string, expression: string, opts?: EvalOptions, pref: EnginePreference = "auto"): Promise<{ value: unknown; decision: RouteDecision }> {
    const cap: Capability = opts?.world === "ISOLATED" ? "eval_isolated" : "eval_main";
    const { backend, decision } = await this.selectEngine([cap], pref);
    await this.assertTabAllowed(backend, tabId);
    return { value: await backend.evaluate(tabId, expression, opts), decision };
  }

  async extract(tabId: number | string, spec: DomExtractSpec, pref: EnginePreference = "auto"): Promise<{ extracted: DomExtractResult; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    await this.assertTabAllowed(backend, tabId);
    return { extracted: await backend.extract(tabId, spec), decision };
  }

  async snapshot(tabId: number | string, opts?: SnapshotOptions, pref: EnginePreference = "auto"): Promise<{ snapshot: SnapshotResult; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    await this.assertTabAllowed(backend, tabId);
    return { snapshot: await backend.snapshot(tabId, opts), decision };
  }

  async click(tabId: number | string, target: string, opts?: ClickOptions, pref: EnginePreference = "auto"): Promise<{ clicked: boolean; target: string; decision: RouteDecision }> {
    const cap: Capability = opts?.trusted ? "trusted_input" : "synthetic_input";
    const { backend, decision } = await this.selectEngine([cap], pref);
    await this.assertTabAllowed(backend, tabId);
    const res = await backend.click(tabId, target, opts);
    return { clicked: res.clicked, target: res.target, decision };
  }

  async fill(tabId: number | string, target: string, value: string, opts?: FillOptions, pref: EnginePreference = "auto"): Promise<{ filled: boolean; target: string; decision: RouteDecision }> {
    const cap: Capability = opts?.trusted ? "trusted_input" : "synthetic_input";
    const { backend, decision } = await this.selectEngine([cap], pref);
    await this.assertTabAllowed(backend, tabId);
    const res = await backend.fill(tabId, target, value, opts);
    return { filled: res.filled, target: res.target, decision };
  }

  async hover(tabId: number | string, target: string, opts?: HoverOptions, pref: EnginePreference = "auto"): Promise<{ hovered: boolean; target: string; decision: RouteDecision }> {
    const cap: Capability = opts?.trusted ? "trusted_input" : "synthetic_input";
    const { backend, decision } = await this.selectEngine([cap], pref);
    await this.assertTabAllowed(backend, tabId);
    const res = await backend.hover(tabId, target, opts);
    return { hovered: res.hovered, target: res.target, decision };
  }

  async select(tabId: number | string, target: string, value: string, pref: EnginePreference = "auto"): Promise<{ selected: boolean; value: string; label: string; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["synthetic_input"], pref);
    await this.assertTabAllowed(backend, tabId);
    const res = await backend.select(tabId, target, value);
    return { selected: res.selected, value: res.value, label: res.label, decision };
  }

  async press(tabId: number | string, key: string, opts?: PressOptions, pref: EnginePreference = "auto"): Promise<{ pressed: boolean; key: string; decision: RouteDecision }> {
    const cap: Capability = opts?.trusted ? "trusted_input" : "synthetic_input";
    const { backend, decision } = await this.selectEngine([cap], pref);
    await this.assertTabAllowed(backend, tabId);
    const res = await backend.press(tabId, key, opts);
    return { pressed: res.pressed, key: res.key, decision };
  }

  async scroll(tabId: number | string, opts?: ScrollOptions, pref: EnginePreference = "auto"): Promise<{ scrolled: boolean; scrollX: number; scrollY: number; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    await this.assertTabAllowed(backend, tabId);
    const res = await backend.scroll(tabId, opts);
    return { scrolled: res.scrolled, scrollX: res.scrollX, scrollY: res.scrollY, decision };
  }

  async waitFor(tabId: number | string, opts: WaitOptions, pref: EnginePreference = "auto"): Promise<{ matched: boolean; url: string; title: string; elapsedMs: number; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["dom_snapshot"], pref);
    await this.assertTabAllowed(backend, tabId);
    const res = await backend.waitFor(tabId, opts);
    return { matched: res.matched, url: res.url, title: res.title, elapsedMs: res.elapsedMs, decision };
  }

  async pageFetch(tabId: number | string, req: PageFetchRequest, pref: EnginePreference = "auto"): Promise<{ response: PageFetchResponse; decision: RouteDecision }> {
    this.assertUrlAllowed(req.url);
    const { backend, decision } = await this.selectEngine(["page_fetch"], pref);
    await this.assertTabAllowed(backend, tabId);
    return { response: await backend.pageFetch(tabId, req), decision };
  }

  async getCookies(url: string, pref: EnginePreference = "auto"): Promise<{ cookies: CookieEntry[]; decision: RouteDecision }> {
    this.assertUrlAllowed(url);
    const { backend, decision } = await this.selectEngine(["cookies"], pref);
    return { cookies: await backend.getCookies(url), decision };
  }

  async screenshot(tabId: number | string, opts?: ScreenshotOptions, pref: EnginePreference = "auto"): Promise<{ screenshot: ScreenshotResult; decision: RouteDecision }> {
    const cap: Capability = opts?.fullPage ? "full_page_screenshot" : "visible_screenshot";
    const { backend, decision } = await this.selectEngine([cap], pref);
    await this.assertTabAllowed(backend, tabId);
    return { screenshot: await backend.screenshot(tabId, opts), decision };
  }

  async setFiles(tabId: number | string, selector: string, files: string[], pref: EnginePreference = "auto"): Promise<{ uploaded: boolean; count: number; decision: RouteDecision }> {
    const { backend, decision } = await this.selectEngine(["file_upload"], pref);
    await this.assertTabAllowed(backend, tabId);
    const res = await backend.setFiles(tabId, selector, files);
    return { uploaded: res.uploaded, count: res.count, decision };
  }
}
