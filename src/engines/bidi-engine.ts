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
  OpenTabOptions,
  PageFetchRequest,
  PageFetchResponse,
  ScreenshotOptions,
  SnapshotOptions,
} from "./types.js";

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
        }
        for (const [id, call] of this.pending) {
          clearTimeout(call.timer);
          call.reject(new Error("BiDi WebSocket connection closed."));
          this.pending.delete(id);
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
    const tabs: TabInfo[] = [];
    for (let i = 0; i < contexts.length; i++) {
      const c = contexts[i]!;
      let title = "";
      try {
        title = String((await this.evalInContext(c.context, "document.title", { timeoutMs: 1500 })) ?? "");
      } catch {
        title = "";
      }
      tabs.push({
        id: c.context,
        title,
        url: c.url,
        active: i === 0,
        engine: "bidi",
      });
    }
    return tabs;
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

  async navigate(tabId: number | string, url: string): Promise<{ url: string; title: string }> {
    const context = await this.resolveContextId(tabId);
    await this.send("browsingContext.navigate", { context, url, wait: "complete" });
    const title = String((await this.evalInContext(context, "document.title", { timeoutMs: 2000 }).catch(() => "")) ?? "");
    return { url, title };
  }

  async evaluate(tabId: number | string, expression: string, opts?: EvalOptions): Promise<unknown> {
    const context = await this.resolveContextId(tabId);
    return this.evalInContext(context, expression, opts);
  }

  async extract(tabId: number | string, spec: DomExtractSpec): Promise<DomExtractResult> {
    const context = await this.resolveContextId(tabId);
    const waitMs = Math.min(Math.max(spec.waitTimeoutMs ?? 3500, 0), 15000);
    const expr = `(async () => {
      const spec = ${JSON.stringify(spec)};
      if (spec.waitForSelector && ${waitMs} > 0) {
        const deadline = Date.now() + ${waitMs};
        while (Date.now() < deadline && !document.querySelector(spec.waitForSelector)) {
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
      const roots = Array.from(document.querySelectorAll(spec.rootSelector)).slice(0, spec.limit || 20);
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
      const els = Array.from(document.querySelectorAll(sel));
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

  async click(tabId: number | string, target: string, opts?: ClickOptions): Promise<{ clicked: boolean; target: string; engine: "bidi" }> {
    const context = await this.resolveContextId(tabId);
    const selector = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
    const box = (await this.evaluate(
      context,
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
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
      await this.evaluate(context, `document.querySelector(${JSON.stringify(selector)})?.click()`);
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
