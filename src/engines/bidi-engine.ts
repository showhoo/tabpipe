import fs from "node:fs";
import path from "node:path";
import { resolveHomeDir } from "../shared/config.js";
import { EngineUpgradeRequiredError, TabPipeError, TimeoutError } from "../shared/errors.js";
import {
  BIDI_CAPABILITIES,
  type Capability,
  type CookieEntry,
  type DomExtractResult,
  type DomExtractSpec,
  type ScreenshotResult,
  type SnapshotResult,
  type TabInfo,
} from "../shared/protocol.js";
import { discoverFirefoxBidiEndpoint, validateLoopbackBidiEndpoint } from "./bidi-discovery.js";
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
  ScreenshotOptions,
  ScrollOptions,
  SnapshotOptions,
  WaitOptions,
} from "./types.js";

const BIDI_SPECIAL_KEYS: Record<string, string> = {
  Enter: "\uE007",
  Return: "\uE006",
  Tab: "\uE004",
  Backspace: "\uE003",
  Delete: "\uE017",
  Escape: "\uE00C",
  Esc: "\uE00C",
  Space: " ",
  ArrowLeft: "\uE012",
  ArrowUp: "\uE013",
  ArrowRight: "\uE014",
  ArrowDown: "\uE015",
  PageUp: "\uE00E",
  PageDown: "\uE00F",
  End: "\uE010",
  Home: "\uE011",
};

interface PendingBidiCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/** Decode WebDriver BiDi RemoteValue tree into plain JS values. */
export function decodeBidiRemoteValue(val: unknown): unknown {
  if (!val || typeof val !== "object") return val;
  const v = val as Record<string, unknown>;
  switch (v.type) {
    case "undefined":
      return undefined;
    case "null":
      return null;
    case "string":
    case "number":
    case "boolean":
      return v.value;
    case "bigint":
      return String(v.value);
    case "array":
    case "set":
      return Array.isArray(v.value) ? v.value.map(decodeBidiRemoteValue) : [];
    case "object":
    case "map": {
      const out: Record<string, unknown> = {};
      if (Array.isArray(v.value)) {
        for (const pair of v.value) {
          if (Array.isArray(pair) && pair.length === 2) {
            const key = typeof pair[0] === "string" ? pair[0] : String(decodeBidiRemoteValue(pair[0]));
            out[key] = decodeBidiRemoteValue(pair[1]);
          }
        }
      }
      return out;
    }
    default:
      return "value" in v ? v.value : v;
  }
}

export class BidiEngine implements EngineBackend {
  readonly kind = "bidi" as const;
  private ws: WebSocket | null = null;
  private endpoint: string | null = null;
  private sessionId: string | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingBidiCall>();

  constructor(private readonly explicitEndpoint?: string) {}

  getEndpoint(): string | null {
    return this.endpoint;
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  isAvailable(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  capabilities(): ReadonlySet<Capability> {
    return BIDI_CAPABILITIES;
  }

  async connect(endpointOverride?: string): Promise<boolean> {
    if (this.isAvailable()) return true;

    let target = endpointOverride ?? this.explicitEndpoint;
    if (target) {
      target = validateLoopbackBidiEndpoint(target);
    } else {
      const found = await discoverFirefoxBidiEndpoint();
      if (!found.endpoint) return false;
      target = found.endpoint;
    }

    // Check if TabPipe previously persisted its own BiDi session on this endpoint
    const persisted = this.readPersistedSession(target);
    if (persisted) {
      try {
        await this.openSocket(`${target}/${encodeURIComponent(persisted)}`);
        await this.sendRaw("browsingContext.getTree", { maxDepth: 0 }, 2500);
        this.sessionId = persisted;
        this.endpoint = target;
        return true;
      } catch {
        this.closeSocketOnly();
        this.clearPersistedSession(target);
      }
    }

    try {
      await this.openSocket(target);
    } catch {
      return false;
    }

    try {
      const res = (await this.sendRaw("session.new", { capabilities: {} }, 4000)) as { sessionId?: string };
      this.sessionId = res.sessionId ?? "default";
      this.endpoint = target;
      if (res.sessionId) {
        this.writePersistedSession(target, res.sessionId);
      }
      return true;
    } catch {
      // Another BiDi client (e.g., codex-for-firefox) currently owns this Firefox BiDi port.
      // Do NOT hijack or terminate their session; cleanly close our probe socket so Engine 1 continues unaffected.
      this.closeSocketOnly();
      return false;
    }
  }

  private sessionFilePath(endpoint: string): string {
    const port = new URL(endpoint).port || "default";
    return path.join(resolveHomeDir(), `bidi-session-${port}.json`);
  }

  private readPersistedSession(endpoint: string): string | null {
    try {
      const file = this.sessionFilePath(endpoint);
      if (!fs.existsSync(file)) return null;
      const d = JSON.parse(fs.readFileSync(file, "utf8")) as { endpoint?: string; sessionId?: string };
      if (d.endpoint === endpoint && typeof d.sessionId === "string" && /^[a-zA-Z0-9_-]{6,128}$/.test(d.sessionId)) {
        return d.sessionId;
      }
      return null;
    } catch {
      return null;
    }
  }

  private writePersistedSession(endpoint: string, sessionId: string): void {
    try {
      const file = this.sessionFilePath(endpoint);
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, JSON.stringify({ endpoint, sessionId, updatedAt: new Date().toISOString() }), { mode: 0o600 });
    } catch {
      // best-effort
    }
  }

  private clearPersistedSession(endpoint: string | null): void {
    if (!endpoint) return;
    try {
      fs.rmSync(this.sessionFilePath(endpoint), { force: true });
    } catch {
      // ignore
    }
  }

  private closeSocketOnly(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.sessionId = null;
  }

  private openSocket(endpoint: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(endpoint);
      const timer = setTimeout(() => {
        ws.close();
        reject(new TimeoutError(`bidi.connect(${endpoint})`, 3000));
      }, 3000);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        this.ws = ws;
        resolve();
      });

      ws.addEventListener("message", (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          const id = typeof msg.id === "number" ? msg.id : null;
          if (id === null) return;
          const call = this.pending.get(id);
          if (!call) return;
          this.pending.delete(id);
          clearTimeout(call.timer);
          if (msg.type === "error") {
            call.reject(new TabPipeError(String(msg.message ?? msg.error ?? "BiDi error"), { code: "EXECUTION_ERROR" }));
          } else {
            call.resolve(msg.result);
          }
        } catch {
          // Ignore malformed event frames
        }
      });

      ws.addEventListener("error", () => {
        clearTimeout(timer);
        if (this.ws !== ws) reject(new Error(`Failed to connect to BiDi endpoint ${endpoint}`));
      });

      ws.addEventListener("close", () => {
        if (this.ws === ws) {
          this.ws = null;
          this.sessionId = null;
          for (const [id, call] of this.pending) {
            clearTimeout(call.timer);
            call.reject(new Error("BiDi WebSocket connection closed."));
            this.pending.delete(id);
          }
        }
      });
    });
  }

  disconnect(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.sessionId && this.sessionId !== "default") {
      try {
        this.ws.send(JSON.stringify({ id: this.nextId++, method: "session.end", params: {} }));
      } catch {
        // ignore
      }
    }
    this.clearPersistedSession(this.endpoint);
    this.closeSocketOnly();
  }

  private sendRaw(method: string, params: Record<string, unknown> = {}, timeoutMs = 15000): Promise<unknown> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new EngineUpgradeRequiredError(method));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new TimeoutError(`bidi.${method}`, timeoutMs));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws!.send(JSON.stringify({ id, method, params }));
    });
  }

  async send(method: string, params: Record<string, unknown> = {}, timeoutMs = 15000): Promise<unknown> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      const ok = await this.connect();
      if (!ok || !this.ws) {
        throw new EngineUpgradeRequiredError(method);
      }
    }
    return this.sendRaw(method, params, timeoutMs);
  }

  private async resolveContextId(tabId: number | string): Promise<string> {
    const idStr = String(tabId);
    const res = (await this.send("browsingContext.getTree", { maxDepth: 0 })) as {
      contexts?: Array<{ context: string; url: string }>;
    };
    const contexts = res.contexts ?? [];
    const match = contexts.find((c) => c.context === idStr);
    if (match) return match.context;
    if (contexts.length === 1 && contexts[0]) return contexts[0].context;
    return idStr;
  }

  private async evalInContext(context: string, expression: string, opts?: EvalOptions): Promise<unknown> {
    const wrapped = opts?.args && opts.args.length > 0
      ? `((...__args) => (${expression}))(${opts.args.map((a) => JSON.stringify(a)).join(",")})`
      : expression;
    const res = (await this.send(
      "script.evaluate",
      {
        expression: wrapped,
        target: opts?.world === "ISOLATED" ? { context, sandbox: "tabpipe-isolated" } : { context },
        awaitPromise: true,
        resultOwnership: "none",
      },
      opts?.timeoutMs ?? 15000,
    )) as { type?: string; result?: unknown; exceptionDetails?: { text?: string } };
    if (res.type === "exception") {
      throw new TabPipeError(res.exceptionDetails?.text ?? "BiDi script evaluation exception", {
        code: "EXECUTION_ERROR",
      });
    }
    return decodeBidiRemoteValue(res.result);
  }

  async listTabs(): Promise<TabInfo[]> {
    const res = (await this.send("browsingContext.getTree", { maxDepth: 0 })) as {
      contexts?: Array<{ context: string; url: string }>;
    };
    const contexts = res.contexts ?? [];
    const metas = await Promise.all(
      contexts.map(async (c) => {
        try {
          const info = (await this.evalInContext(
            c.context,
            "({ title: document.title || '', focused: document.hasFocus(), visible: document.visibilityState === 'visible' })",
            { timeoutMs: 1000 },
          )) as { title?: string; focused?: boolean; visible?: boolean } | string | null;
          if (typeof info === "string") {
            return { title: info, focused: false, visible: false };
          }
          return {
            title: String(info?.title ?? ""),
            focused: Boolean(info?.focused),
            visible: Boolean(info?.visible),
          };
        } catch {
          return { title: "", focused: false, visible: false };
        }
      }),
    );

    let activeIdx = metas.findIndex((m) => m.focused);
    if (activeIdx === -1) activeIdx = metas.findIndex((m) => m.visible);
    if (activeIdx === -1) activeIdx = 0;

    return contexts.map((c, i) => ({
      id: c.context,
      title: metas[i]?.title ?? "",
      url: c.url,
      active: i === activeIdx,
      engine: "bidi" as const,
    }));
  }

  async openTab(url: string, _opts?: OpenTabOptions): Promise<TabInfo> {
    const created = (await this.send("browsingContext.create", { type: "tab" })) as { context: string };
    await this.send("browsingContext.navigate", { context: created.context, url, wait: "complete" });
    const title = String((await this.evalInContext(created.context, "document.title", { timeoutMs: 2000 }).catch(() => "")) ?? "");
    return { id: created.context, title, url, active: true, engine: "bidi" };
  }

  async closeTab(tabId: number | string): Promise<void> {
    const context = await this.resolveContextId(tabId);
    await this.send("browsingContext.close", { context });
  }

  async focusTab(tabId: number | string): Promise<{ focused: boolean; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    await this.send("browsingContext.activate", { context });
    return { focused: true, engine: "bidi" };
  }

  async navigate(tabId: number | string, url: string): Promise<{ url: string; title: string }> {
    const context = await this.resolveContextId(tabId);
    await this.send("browsingContext.navigate", { context, url, wait: "complete" });
    const title = String((await this.evalInContext(context, "document.title", { timeoutMs: 2000 }).catch(() => "")) ?? "");
    return { url, title };
  }

  async goBack(tabId: number | string): Promise<{ url: string; title: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    await this.send("browsingContext.traverseHistory", { context, delta: -1 }).catch(async () => {
      await this.evalInContext(context, "history.back()");
    });
    await new Promise((r) => setTimeout(r, 250));
    const meta = (await this.evalInContext(context, "({ url: location.href, title: document.title })", { timeoutMs: 3000 }).catch(() => ({}))) as { url?: string; title?: string };
    return { url: String(meta.url ?? ""), title: String(meta.title ?? ""), engine: "bidi" };
  }

  async goForward(tabId: number | string): Promise<{ url: string; title: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    await this.send("browsingContext.traverseHistory", { context, delta: 1 }).catch(async () => {
      await this.evalInContext(context, "history.forward()");
    });
    await new Promise((r) => setTimeout(r, 250));
    const meta = (await this.evalInContext(context, "({ url: location.href, title: document.title })", { timeoutMs: 3000 }).catch(() => ({}))) as { url?: string; title?: string };
    return { url: String(meta.url ?? ""), title: String(meta.title ?? ""), engine: "bidi" };
  }

  async reload(tabId: number | string): Promise<{ url: string; title: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    await this.send("browsingContext.reload", { context, wait: "complete" });
    const meta = (await this.evalInContext(context, "({ url: location.href, title: document.title })", { timeoutMs: 3000 }).catch(() => ({}))) as { url?: string; title?: string };
    return { url: String(meta.url ?? ""), title: String(meta.title ?? ""), engine: "bidi" };
  }

  async evaluate(tabId: number | string, expression: string, opts?: EvalOptions): Promise<unknown> {
    const context = await this.resolveContextId(tabId);
    return this.evalInContext(context, expression, opts);
  }

  async extract(tabId: number | string, spec: DomExtractSpec): Promise<DomExtractResult> {
    const context = await this.resolveContextId(tabId);
    const waitMs = Math.min(Math.max(spec.waitTimeoutMs ?? 3500, 0), 15000);
    const scrollSteps = Math.min(Math.max(spec.scrollSteps ?? 0, 0), 10);
    const scrollDelayMs = Math.min(Math.max(spec.scrollDelayMs ?? 350, 50), 3000);
    const expr = `(async () => {
      const spec = ${JSON.stringify(spec)};
      const queryAllDeep = (root, sel, cap = 200) => {
        const direct = Array.from(root.querySelectorAll(sel));
        if (direct.length > 0) return direct;
        const found = [];
        const walk = root.querySelectorAll('*');
        for (let i = 0; i < walk.length && found.length < cap; i++) {
          const sr = walk[i].shadowRoot;
          if (sr) found.push(...queryAllDeep(sr, sel, cap - found.length));
        }
        return found;
      };
      for (let s = 0; s < ${scrollSteps}; s++) {
        window.scrollBy({ top: Math.max(Math.round(window.innerHeight * 0.85), 650), behavior: 'instant' });
        await new Promise((r) => setTimeout(r, ${scrollDelayMs}));
      }
      if (spec.waitForSelector && ${waitMs} > 0) {
        const deadline = Date.now() + ${waitMs};
        while (Date.now() < deadline && queryAllDeep(document, spec.waitForSelector, 1).length === 0) {
          await new Promise((r) => setTimeout(r, 150));
        }
      }
      const href = location.href;
      const ac = spec.authCheck || {};
      let authRequired = false;
      let captchaDetected = false;
      if (ac.loginUrlPattern && new RegExp(ac.loginUrlPattern, 'i').test(href)) authRequired = true;
      if (ac.loginSelector && document.querySelector(ac.loginSelector)) authRequired = true;
      if (ac.captchaSelector && document.querySelector(ac.captchaSelector)) captchaDetected = true;
      const maxLim = spec.limit || 20;
      const roots = queryAllDeep(document, spec.rootSelector, maxLim).slice(0, maxLim);
      const normalizeLink = (rawVal) => {
        const trimmed = String(rawVal || '').trim();
        if (!trimmed || /^javascript:/i.test(trimmed)) return '';
        try { return new URL(trimmed, href).href; } catch { return trimmed; }
      };
      const readEl = (el, rule) => {
        if (!el) return '';
        if (rule.attr) {
          if (rule.attr === 'href' || rule.attr === 'src') {
            const rawVal = (rule.attr in el && typeof el[rule.attr] === 'string' ? el[rule.attr] : '') || el.getAttribute(rule.attr) || '';
            return normalizeLink(rawVal);
          }
          return el.getAttribute(rule.attr) || '';
        }
        if (rule.prop && rule.prop in el) {
          const propVal = String(el[rule.prop] ?? '');
          return rule.prop === 'href' || rule.prop === 'src' ? normalizeLink(propVal) : propVal;
        }
        return (el.innerText || el.textContent || '');
      };
      const rows = roots.map((root) => {
        const row = {};
        for (const [key, rule] of Object.entries(spec.fields || {})) {
          let val = '';
          if (rule.multiple && rule.selector) {
            val = Array.from(root.querySelectorAll(rule.selector)).map((n) => readEl(n, rule).replace(/\\s+/g, ' ').trim()).filter(Boolean).join(', ');
          } else {
            const target = rule.selector ? root.querySelector(rule.selector) : root;
            val = readEl(target, rule).replace(/\\s+/g, ' ').trim();
          }
          if (rule.maxLen && val.length > rule.maxLen) val = val.slice(0, rule.maxLen);
          row[key] = val;
        }
        return row;
      });
      return { url: href, title: document.title, authRequired, captchaDetected, rows };
    })()`;
    return (await this.evalInContext(context, expr, { timeoutMs: waitMs + 10000 })) as DomExtractResult;
  }

  async snapshot(tabId: number | string, opts?: SnapshotOptions): Promise<SnapshotResult> {
    const maxNodes = opts?.maxNodes ?? 120;
    const maxText = opts?.maxTextChars ?? 4000;
    const expr = `(() => {
      const sel = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[contenteditable="true"]';
      const queryAllDeep = (root, s) => {
        const found = Array.from(root.querySelectorAll(s));
        const walk = root.querySelectorAll('*');
        for (let i = 0; i < walk.length && found.length < ${maxNodes * 3}; i++) {
          const sr = walk[i].shadowRoot;
          if (sr) found.push(...queryAllDeep(sr, s));
        }
        return found;
      };
      const els = queryAllDeep(document, sel);
      const nodes = [];
      let idx = 0;
      for (const el of els) {
        if (nodes.length >= ${maxNodes}) break;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        idx += 1;
        const ref = '@e' + idx;
        el.setAttribute('data-tabpipe-ref', ref);
        const tag = el.tagName.toLowerCase();
        const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 100);
        nodes.push({
          ref,
          role: el.getAttribute('role') || tag,
          tag,
          name,
          value: 'value' in el && typeof el.value === 'string' ? el.value.slice(0, 80) : undefined,
          href: tag === 'a' ? el.href : undefined,
          disabled: Boolean(el.disabled),
          selector: '[data-tabpipe-ref="' + ref + '"]'
        });
      }
      return {
        url: location.href,
        title: document.title,
        engine: 'bidi',
        textPreview: (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, ${maxText}),
        nodes,
        truncated: els.length > nodes.length
      };
    })()`;
    return (await this.evaluate(tabId, expr)) as SnapshotResult;
  }

  async getText(tabId: number | string, target?: string, maxChars = 12000): Promise<{ text: string; url: string; title: string; truncated: boolean; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const limit = Math.min(Math.max(maxChars, 1), 200000);
    const sel = target ? (target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target) : "";
    const res = (await this.evalInContext(
      context,
      `(() => {
        const q1 = (root, s) => {
          const d = root.querySelector(s); if (d) return d;
          for (const n of root.querySelectorAll('*')) { if (n.shadowRoot) { const m = q1(n.shadowRoot, s); if (m) return m; } }
          return null;
        };
        if (${JSON.stringify(sel)}) {
          const el = q1(document, ${JSON.stringify(sel)});
          if (!el) return { ok: false, error: 'Element not found: ' + ${JSON.stringify(target ?? "")} };
          const raw = (el.innerText || el.textContent || '').trim();
          return { ok: true, text: raw.slice(0, ${limit}), truncated: raw.length > ${limit}, url: location.href, title: document.title };
        }
        const raw = (document.body?.innerText || '').trim();
        return { ok: true, text: raw.slice(0, ${limit}), truncated: raw.length > ${limit}, url: location.href, title: document.title };
      })()`,
    )) as { ok: boolean; error?: string; text?: string; truncated?: boolean; url?: string; title?: string };
    if (!res.ok) {
      throw new TabPipeError(res.error ?? "Text extraction failed", { code: "EXECUTION_ERROR" });
    }
    return {
      text: res.text ?? "",
      url: res.url ?? "",
      title: res.title ?? "",
      truncated: Boolean(res.truncated),
      engine: "bidi",
    };
  }

  async click(tabId: number | string, target: string, opts?: ClickOptions): Promise<{ clicked: boolean; target: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const selector = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
    const box = (await this.evaluate(
      context,
      `(() => {
        const q1 = (root, s) => {
          const d = root.querySelector(s); if (d) return d;
          for (const n of root.querySelectorAll('*')) { if (n.shadowRoot) { const m = q1(n.shadowRoot, s); if (m) return m; } }
          return null;
        };
        const el = q1(document, ${JSON.stringify(selector)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`,
    )) as { x: number; y: number } | null;

    if (!box) {
      throw new TabPipeError(`Element not found for target "${target}"`, { code: "EXECUTION_ERROR" });
    }

    if (opts?.trusted !== false) {
      await this.send("input.performActions", {
        context,
        actions: [
          {
            type: "pointer",
            id: "tabpipe-mouse",
            parameters: { pointerType: "mouse" },
            actions: [
              { type: "pointerMove", x: box.x, y: box.y, origin: "viewport" },
              { type: "pointerDown", button: 0 },
              { type: "pointerUp", button: 0 },
            ],
          },
        ],
      });
    } else {
      await this.evaluate(
        context,
        `(() => {
          const q1 = (root, s) => {
            const d = root.querySelector(s); if (d) return d;
            for (const n of root.querySelectorAll('*')) { if (n.shadowRoot) { const m = q1(n.shadowRoot, s); if (m) return m; } }
            return null;
          };
          q1(document, ${JSON.stringify(selector)})?.click();
        })()`,
      );
    }
    return { clicked: true, target, engine: "bidi" };
  }

  async fill(tabId: number | string, target: string, value: string, opts?: FillOptions): Promise<{ filled: boolean; target: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const selector = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
    await this.click(context, target, { trusted: opts?.trusted !== false });
    if (opts?.clear !== false) {
      await this.evaluate(
        context,
        `(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return;
          if ('value' in el) el.value = '';
          else if (el.isContentEditable) el.textContent = '';
          el.dispatchEvent(new Event('input', { bubbles: true }));
        })()`,
      );
    }
    const keyActions: Array<Record<string, unknown>> = [];
    for (const ch of value) {
      keyActions.push({ type: "keyDown", value: ch }, { type: "keyUp", value: ch });
    }
    if (opts?.submit) {
      keyActions.push({ type: "keyDown", value: "\uE007" }, { type: "keyUp", value: "\uE007" });
    }
    if (keyActions.length > 0) {
      await this.send("input.performActions", {
        context,
        actions: [{ type: "key", id: "tabpipe-kb", actions: keyActions }],
      });
    }
    return { filled: true, target, engine: "bidi" };
  }

  async hover(tabId: number | string, target: string, opts?: HoverOptions): Promise<{ hovered: boolean; target: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const selector = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
    const box = (await this.evaluate(
      context,
      `(() => {
        const q1 = (root, s) => {
          const d = root.querySelector(s); if (d) return d;
          for (const n of root.querySelectorAll('*')) { if (n.shadowRoot) { const m = q1(n.shadowRoot, s); if (m) return m; } }
          return null;
        };
        const el = q1(document, ${JSON.stringify(selector)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`,
    )) as { x: number; y: number } | null;

    if (!box) {
      throw new TabPipeError(`Element not found for hover target "${target}"`, { code: "EXECUTION_ERROR" });
    }
    if (opts?.trusted !== false) {
      await this.send("input.performActions", {
        context,
        actions: [
          {
            type: "pointer",
            id: "tabpipe-mouse",
            parameters: { pointerType: "mouse" },
            actions: [{ type: "pointerMove", x: box.x, y: box.y, origin: "viewport" }],
          },
        ],
      });
    } else {
      await this.evaluate(
        context,
        `(() => {
          const q1 = (root, s) => {
            const d = root.querySelector(s); if (d) return d;
            for (const n of root.querySelectorAll('*')) { if (n.shadowRoot) { const m = q1(n.shadowRoot, s); if (m) return m; } }
            return null;
          };
          q1(document, ${JSON.stringify(selector)})?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        })()`,
      );
    }
    return { hovered: true, target, engine: "bidi" };
  }

  async select(tabId: number | string, target: string, value: string): Promise<{ selected: boolean; value: string; label: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const selector = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
    const res = (await this.evaluate(
      context,
      `(() => {
        const q1 = (root, s) => {
          const d = root.querySelector(s); if (d) return d;
          for (const n of root.querySelectorAll('*')) { if (n.shadowRoot) { const m = q1(n.shadowRoot, s); if (m) return m; } }
          return null;
        };
        const el = q1(document, ${JSON.stringify(selector)});
        if (!el || el.tagName !== 'SELECT') return { ok: false, error: '<select> element not found' };
        const opts = Array.from(el.options || []);
        const wanted = ${JSON.stringify(String(value))};
        const match =
          opts.find((o) => o.value === wanted) ||
          opts.find((o) => (o.textContent || '').trim() === wanted) ||
          opts.find((o) => (o.textContent || '').trim().toLowerCase().includes(wanted.toLowerCase()));
        if (!match) return { ok: false, error: 'Option not found: ' + wanted };
        el.value = match.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, value: match.value, label: (match.textContent || '').trim() };
      })()`,
    )) as { ok: boolean; value?: string; label?: string; error?: string };
    if (!res.ok) {
      throw new TabPipeError(res.error ?? `Select failed on ${target}`, { code: "EXECUTION_ERROR" });
    }
    return { selected: true, value: res.value ?? "", label: res.label ?? "", engine: "bidi" };
  }

  async press(tabId: number | string, key: string, opts?: PressOptions): Promise<{ pressed: boolean; key: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    if (opts?.target) {
      await this.click(context, opts.target, { trusted: opts.trusted !== false });
    }
    const mapped = BIDI_SPECIAL_KEYS[key] ?? key;
    await this.send("input.performActions", {
      context,
      actions: [
        {
          type: "key",
          id: "tabpipe-kb",
          actions: [
            { type: "keyDown", value: mapped },
            { type: "keyUp", value: mapped },
          ],
        },
      ],
    });
    return { pressed: true, key, engine: "bidi" };
  }

  async scroll(tabId: number | string, opts?: ScrollOptions): Promise<{ scrolled: boolean; scrollX: number; scrollY: number; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const target = opts?.target ?? "";
    const sel = target ? (target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target) : "";
    const direction = opts?.direction ?? "down";
    const pixels = opts?.pixels ?? 0;
    const pos = (await this.evaluate(
      context,
      `(() => {
        if (${JSON.stringify(sel)}) {
          const el = document.querySelector(${JSON.stringify(sel)});
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          return { scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) };
        }
        const dist = ${pixels} > 0 ? ${pixels} : Math.max(Math.round(window.innerHeight * 0.85), 600);
        const dir = ${JSON.stringify(direction)};
        if (dir === 'top') window.scrollTo({ top: 0, behavior: 'instant' });
        else if (dir === 'bottom') window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        else if (dir === 'up') window.scrollBy({ top: -dist, behavior: 'instant' });
        else window.scrollBy({ top: dist, behavior: 'instant' });
        return { scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) };
      })()`,
    )) as { scrollX: number; scrollY: number } | null;
    if (!pos) {
      throw new TabPipeError(`Scroll target not found: "${target}"`, { code: "EXECUTION_ERROR" });
    }
    return { scrolled: true, scrollX: pos.scrollX, scrollY: pos.scrollY, engine: "bidi" };
  }

  async waitFor(tabId: number | string, opts: WaitOptions): Promise<{ matched: boolean; url: string; title: string; elapsedMs: number; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const timeoutMs = Math.min(Math.max(opts.timeoutMs ?? 8000, 100), 30000);
    const res = (await this.evalInContext(
      context,
      `(async () => {
        const started = Date.now();
        const deadline = started + ${timeoutMs};
        const selector = ${JSON.stringify(opts.selector ?? "")};
        const text = ${JSON.stringify(opts.text ?? "")};
        const urlIncludes = ${JSON.stringify(opts.urlIncludes ?? "")};
        const check = () => {
          if (selector && !document.querySelector(selector)) return false;
          if (urlIncludes && !location.href.includes(urlIncludes)) return false;
          if (text && !(document.body?.innerText || '').includes(text)) return false;
          return true;
        };
        while (Date.now() < deadline) {
          if (check()) return { matched: true, url: location.href, title: document.title, elapsedMs: Date.now() - started };
          await new Promise((r) => setTimeout(r, 120));
        }
        return { matched: check(), url: location.href, title: document.title, elapsedMs: Date.now() - started };
      })()`,
      { timeoutMs: timeoutMs + 5000 },
    )) as { matched: boolean; url: string; title: string; elapsedMs: number };
    return { ...res, engine: "bidi" };
  }

  async pageFetch(tabId: number | string, req: PageFetchRequest): Promise<PageFetchResponse> {
    const expr = `(async () => {
      const res = await fetch(${JSON.stringify(req.url)}, {
        method: ${JSON.stringify(req.method ?? "GET")},
        headers: ${JSON.stringify(req.headers ?? {})},
        body: ${req.body !== undefined ? JSON.stringify(req.body) : "undefined"},
        credentials: ${JSON.stringify(req.credentials ?? "include")}
      });
      const body = await res.text();
      let json;
      try { json = JSON.parse(body); } catch {}
      const headers = {};
      res.headers.forEach((v, k) => { headers[k] = v; });
      return { ok: res.ok, status: res.status, statusText: res.statusText, url: res.url, headers, body, json };
    })()`;
    return (await this.evaluate(tabId, expr)) as PageFetchResponse;
  }

  async getCookies(url: string): Promise<CookieEntry[]> {
    const parsed = new URL(url);
    const wantedHost = parsed.hostname.toLowerCase();
    const wantedPath = parsed.pathname || "/";
    const isSecure = parsed.protocol === "https:";
    const res = (await this.send("storage.getCookies", {})) as { cookies?: Array<Record<string, unknown>> };
    return (res.cookies ?? [])
      .map((c) => ({
        name: String(c.name ?? ""),
        value: typeof c.value === "object" && c.value && "value" in c.value ? String((c.value as { value: unknown }).value) : String(c.value ?? ""),
        domain: String(c.domain ?? ""),
        path: String(c.path ?? "/"),
        secure: Boolean(c.secure),
        httpOnly: Boolean(c.httpOnly),
        sameSite: c.sameSite ? String(c.sameSite) : undefined,
        expirationDate: typeof c.expiry === "number" ? c.expiry : undefined,
      }))
      .filter((c) => {
        const cookieDom = c.domain.toLowerCase().replace(/^\./, "");
        const hostOk = wantedHost === cookieDom || wantedHost.endsWith(`.${cookieDom}`);
        const pathOk = wantedPath.startsWith(c.path || "/");
        const secOk = !c.secure || isSecure;
        return Boolean(cookieDom) && hostOk && pathOk && secOk;
      });
  }

  async screenshot(tabId: number | string, opts?: ScreenshotOptions): Promise<ScreenshotResult> {
    const context = await this.resolveContextId(tabId);
    const fullPage = Boolean(opts?.fullPage);
    const format = opts?.format ?? "png";
    const res = (await this.send("browsingContext.captureScreenshot", {
      context,
      origin: fullPage ? "document" : "viewport",
      format: { type: format === "jpeg" ? "image/jpeg" : "image/png", ...(opts?.quality ? { quality: opts.quality / 100 } : {}) },
    })) as { data: string };
    return { format, base64: res.data, fullPage, engine: "bidi" };
  }

  async setFiles(tabId: number | string, selector: string, files: string[]): Promise<{ uploaded: boolean; count: number; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const located = (await this.send("browsingContext.locateNodes", {
      context,
      locator: { type: "css", value: selector },
      maxNodeCount: 1,
    })) as { nodes?: Array<{ sharedId?: string }> };
    const sharedId = located.nodes?.[0]?.sharedId;
    if (!sharedId) {
      throw new TabPipeError(`File input not found for selector "${selector}"`, { code: "EXECUTION_ERROR" });
    }
    await this.send("input.setFiles", {
      context,
      element: { sharedId },
      files,
    });
    return { uploaded: true, count: files.length, engine: "bidi" };
  }
}
