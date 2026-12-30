import { randomUUID } from "node:crypto";
import http from "node:http";
import { WebSocketServer } from "ws";
import { BidiEngine } from "../engines/bidi-engine.js";
import { ExtensionEngine } from "../engines/extension-engine.js";
import { DualEngineRouter } from "../engines/router.js";
import {
  clearDaemonState,
  getOrCreateAuthToken,
  loadDomainPolicy,
  resolveConfig,
  saveDomainPolicy,
  TABPIPE_VERSION,
  verifyTokenConstantTime,
  writeDaemonState,
  type TabPipeConfig,
} from "../shared/config.js";
import { TabPipeError, toTabPipeError, ValidationError } from "../shared/errors.js";
import { isAllowedExtensionOrigin, isAllowedLoopbackHostHeader } from "../shared/http.js";
import type { DaemonStatus, DomExtractSpec, DomainPolicy, EnginePreference, TabLease } from "../shared/protocol.js";

interface ActiveLeaseRecord {
  lease: TabLease;
  openedByLease: boolean;
  expiresAtMs: number;
}

export interface TabPipeDaemonOptions {
  config?: TabPipeConfig;
  bidiEndpoint?: string;
  writePidFile?: boolean;
}

async function readJsonBody(req: http.IncomingMessage, maxBytes = 4 * 1024 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new ValidationError(`Request body exceeds ${maxBytes} bytes limit.`);
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ValidationError("Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

export class TabPipeDaemon {
  readonly config: TabPipeConfig;
  readonly token: string;
  readonly extensionEngine = new ExtensionEngine();
  readonly bidiEngine: BidiEngine;
  readonly router: DualEngineRouter;

  private server: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private startedAtMs = Date.now();
  private boundPort = 0;
  private leases = new Map<string, ActiveLeaseRecord>();
  private leaseReaper: NodeJS.Timeout | null = null;
  private activePairNonce: { nonce: string; expiresAtMs: number } | null = null;
  private readonly writePidFile: boolean;

  constructor(opts: TabPipeDaemonOptions = {}) {
    this.config = opts.config ?? resolveConfig();
    this.token = getOrCreateAuthToken(this.config);
    this.bidiEngine = new BidiEngine(opts.bidiEndpoint);
    this.router = new DualEngineRouter(this.extensionEngine, this.bidiEngine, () => loadDomainPolicy(this.config));
    this.writePidFile = opts.writePidFile ?? true;
  }

  getPort(): number {
    return this.boundPort || this.config.daemonPort;
  }

  createPairUrl(ttlMs = 120_000): string {
    const nonce = randomUUID();
    this.activePairNonce = { nonce, expiresAtMs: Date.now() + ttlMs };
    const port = this.getPort();
    return `http://${this.config.daemonHost}:${port}/pair?nonce=${encodeURIComponent(nonce)}#${port}:${this.token}`;
  }

  getStatus(): DaemonStatus {
    const ext = this.extensionEngine.getInfo();
    return {
      version: TABPIPE_VERSION,
      pid: process.pid,
      host: this.config.daemonHost,
      port: this.getPort(),
      uptimeMs: Date.now() - this.startedAtMs,
      engines: {
        extension: ext,
        bidi: {
          available: this.bidiEngine.isAvailable(),
          endpoint: this.bidiEngine.getEndpoint() ?? undefined,
          sessionId: this.bidiEngine.getSessionId() ?? undefined,
          capabilities: this.bidiEngine.isAvailable() ? [...this.bidiEngine.capabilities()] : [],
        },
      },
      activeLeases: [...this.leases.values()].map((r) => r.lease),
    };
  }

  async start(): Promise<{ host: string; port: number; token: string }> {
    if (this.server) {
      return { host: this.config.daemonHost, port: this.getPort(), token: this.token };
    }
    this.startedAtMs = Date.now();

    const server = http.createServer((req, res) => {
      void this.handleHttp(req, res);
    });

    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

    server.on("upgrade", (req, socket, head) => {
      if (!isAllowedLoopbackHostHeader(req.headers.host)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      const url = new URL(req.url ?? "/", `http://${this.config.daemonHost}`);
      if (url.pathname !== "/ws/extension") {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }
      if (!isAllowedExtensionOrigin(req.headers.origin)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      const authHeader = req.headers.authorization;
      const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
      const queryToken = url.searchParams.get("token");
      if (!verifyTokenConstantTime(bearer ?? queryToken, this.token)) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        this.extensionEngine.attach(ws);
      });
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.config.daemonPort, this.config.daemonHost, () => {
        server.off("error", reject);
        resolve();
      });
    });

    const addr = server.address();
    this.boundPort = typeof addr === "object" && addr ? addr.port : this.config.daemonPort;
    this.server = server;
    this.wss = wss;

    if (this.writePidFile) {
      writeDaemonState(this.config, {
        pid: process.pid,
        host: this.config.daemonHost,
        port: this.boundPort,
        version: TABPIPE_VERSION,
        startedAt: new Date(this.startedAtMs).toISOString(),
      });
    }

    // Best-effort initial BiDi probe in background (non-blocking)
    void this.bidiEngine.connect().catch(() => {});

    this.leaseReaper = setInterval(() => {
      void this.reapExpiredLeases();
    }, 15_000);
    this.leaseReaper.unref();

    return { host: this.config.daemonHost, port: this.boundPort, token: this.token };
  }

  async stop(): Promise<void> {
    if (this.leaseReaper) {
      clearInterval(this.leaseReaper);
      this.leaseReaper = null;
    }
    this.bidiEngine.disconnect();
    if (this.wss) {
      for (const client of this.wss.clients) {
        try {
          client.close(1001, "Daemon stopping");
        } catch {
          // ignore
        }
      }
      this.wss.close();
      this.wss = null;
    }
    if (this.server) {
      await new Promise<void>((resolve) => {
        this.server!.close(() => resolve());
      });
      this.server = null;
    }
    if (this.writePidFile) {
      clearDaemonState(this.config);
    }
  }

  private async releaseTabIfLastLease(rec: ActiveLeaseRecord, keepTab = false): Promise<boolean> {
    if (!rec.openedByLease) return false;
    // Check if another active lease still references the same tabId
    const remaining = [...this.leases.values()].find(
      (other) => other.lease.engine === rec.lease.engine && String(other.lease.tabId) === String(rec.lease.tabId),
    );
    if (remaining) {
      // Transfer ownership so the last remaining lease closes the tab when it finishes
      if (!keepTab) {
        remaining.openedByLease = true;
      }
      return false;
    }
    if (keepTab) return false;
    await this.router.closeTab(rec.lease.tabId, rec.lease.engine).catch(() => {});
    return true;
  }

  private async reapExpiredLeases(): Promise<void> {
    const now = Date.now();
    for (const [id, rec] of this.leases) {
      if (rec.expiresAtMs <= now) {
        this.leases.delete(id);
        await this.releaseTabIfLastLease(rec, false);
      }
    }
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!isAllowedLoopbackHostHeader(req.headers.host)) {
      sendJson(res, 403, { error: "FORBIDDEN", message: "Rejected non-loopback Host header (DNS rebinding guard)." });
      return;
    }
    if (!isAllowedExtensionOrigin(req.headers.origin)) {
      sendJson(res, 403, { error: "FORBIDDEN", message: "Cross-origin browser requests to TabPipe daemon are prohibited." });
      return;
    }
    const url = new URL(req.url ?? "/", `http://${this.config.daemonHost}`);

    // Public loopback-only one-time nonce-verified pairing landing page
    if (req.method === "GET" && url.pathname === "/pair") {
      const nonce = url.searchParams.get("nonce") ?? "";
      const valid =
        this.activePairNonce !== null &&
        this.activePairNonce.expiresAtMs > Date.now() &&
        verifyTokenConstantTime(nonce, this.activePairNonce.nonce);
      if (valid) {
        this.activePairNonce = null; // Single-use nonce
      }
      const status = valid ? 200 : 403;
      const port = this.getPort();
      const html = `<!doctype html>
<html lang="en" data-tabpipe-pair="${valid ? "ready" : "denied"}" data-pair-state="${valid ? "pending" : "denied"}">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>TabPipe Pairing</title>
  <style>
    :root{color-scheme:dark;--bg:#03070d;--card:#091322;--card-hi:#0d1b30;--border:rgba(159,176,199,.2);--rim:rgba(238,244,252,.09);--text:#eef4fc;--muted:#9fb0c7;--accent:#38bdf8;--signal:#d7fb3d;--danger:#f87171}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    body{background:radial-gradient(520px 260px at 80% -10%,rgba(56,189,248,.12),transparent 70%),var(--bg);color:var(--text);font-family:"Segoe UI Variable Text",-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;display:grid;place-items:center;min-height:92vh;margin:0;padding:24px}
    .card{width:100%;max-width:480px;background:linear-gradient(180deg,var(--card-hi),var(--card));border:1px solid var(--border);box-shadow:inset 0 1px 0 var(--rim),0 20px 48px rgba(0,0,0,.45);border-radius:14px;padding:26px 28px;display:flex;flex-direction:column;gap:14px}
    .top{display:flex;align-items:center;justify-content:space-between;gap:12px}
    .brand{display:inline-flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;color:var(--muted)}
    .brand svg{width:24px;height:24px;flex-shrink:0;filter:drop-shadow(0 2px 6px rgba(0,0,0,.45))}
    .pill{font-family:"Cascadia Mono",ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid var(--border);background:rgba(159,176,199,.1);color:var(--muted)}
    html[data-pair-state="connected"] .pill{border-color:rgba(215,251,61,.45);background:rgba(215,251,61,.12);color:var(--signal)}
    html[data-pair-state="denied"] .pill{border-color:rgba(248,113,113,.45);background:rgba(127,29,29,.28);color:#fecaca}
    h1{margin:0;font-size:20px;line-height:1.3;letter-spacing:-.015em;color:var(--text)}
    p{margin:0;color:var(--muted);font-size:14px;line-height:1.55}
    .meta{display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border-radius:8px;background:#050a13;border:1px solid var(--border);font-family:"Cascadia Mono",ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.5px}
    .meta span:first-child{color:var(--muted)}
    .meta span:last-child{color:var(--accent);font-weight:600}
    .next{display:flex;flex-direction:column;gap:7px;padding-top:2px}
    .next[hidden]{display:none}
    .next-lbl{font-size:12.5px;color:var(--muted)}
    .cmd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px 8px 12px;border-radius:8px;background:#050a13;border:1px solid var(--border)}
    code{font-family:"Cascadia Mono",ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;color:var(--signal)}
    button{min-height:28px;padding:4px 10px;border-radius:6px;border:1px solid var(--border);background:rgba(159,176,199,.12);color:var(--text);font-size:12px;font-weight:600;cursor:pointer}
    button:hover{background:rgba(159,176,199,.22)}
    button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  </style>
</head>
<body>
  <main class="card">
    <div class="top">
      <span class="brand"><svg viewBox="0 0 512 512" aria-hidden="true"><defs><linearGradient id="pbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#17132E"/><stop offset="100%" stop-color="#06050F"/></linearGradient><linearGradient id="prt" x1="0" y1="0" x2="1" y2=".9"><stop offset="0%" stop-color="#67E8F9"/><stop offset="46%" stop-color="#3B82F6"/><stop offset="100%" stop-color="#8B5CF6"/></linearGradient><linearGradient id="prb" x1="1" y1=".1" x2="0" y2="1"><stop offset="0%" stop-color="#C084FC"/><stop offset="48%" stop-color="#EC4899"/><stop offset="100%" stop-color="#FB7185"/></linearGradient></defs><rect x="16" y="16" width="480" height="480" rx="112" fill="url(#pbg)" stroke="rgba(255,255,255,.22)" stroke-width="10"/><path d="M358 218c28 18 28 58 0 76L184 386c-38 20-76-18-50-52 28-36 94-64 156-88z" fill="url(#prb)"/><path d="M134 178c-26-34 12-72 50-52l174 92c28 18 28 58 0 76-24 14-56 2-90-20l-108-70c-14-9-21-19-26-26z" fill="url(#prt)"/><rect x="316" y="352" width="76" height="28" rx="14" fill="#F8FAFC"/></svg><span>TabPipe · 页流</span></span>
      <span class="pill" id="pair-badge">${valid ? "PAIRING" : "EXPIRED"}</span>
    </div>
    <h1 id="pair-title">${valid ? "Connecting to TabPipe Firefox Extension…" : "Invalid or expired pairing link"}</h1>
    <p id="pair-status" role="status" aria-live="polite">${valid ? "Waiting for the TabPipe Firefox extension content script to complete handshake. Make sure the extension is loaded in about:debugging." : "One-time pairing links expire after a single use or 2 minutes. Run tabpipe pair in your terminal to generate a fresh link."}</p>
    <div class="meta">
      <span id="pair-meta-label">Loopback Daemon</span>
      <span id="pair-endpoint">127.0.0.1:${port}</span>
    </div>
    <div class="next" id="pair-next" hidden>
      <span class="next-lbl" id="pair-next-label">Verify in your terminal:</span>
      <div class="cmd">
        <code>tabpipe browser tabs</code>
        <button id="pair-copy-btn" type="button">Copy command</button>
      </div>
    </div>
  </main>
</body>
</html>`;
      res.writeHead(status, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      });
      res.end(html);
      return;
    }

    const auth = req.headers.authorization;
    const provided = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!verifyTokenConstantTime(provided, this.token)) {
      sendJson(res, 401, { error: "UNAUTHORIZED", message: "Missing or invalid TabPipe Bearer token." });
      return;
    }

    try {
      if (req.method === "GET" && url.pathname === "/api/status") {
        sendJson(res, 200, this.getStatus());
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/pair") {
        sendJson(res, 200, { pairUrl: this.createPairUrl() });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/bidi/probe") {
        const connected = await this.bidiEngine.connect();
        sendJson(res, 200, {
          available: connected || this.bidiEngine.isAvailable(),
          endpoint: this.bidiEngine.getEndpoint(),
          sessionId: this.bidiEngine.getSessionId(),
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/policy") {
        sendJson(res, 200, loadDomainPolicy(this.config));
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/policy") {
        const body = await readJsonBody(req);
        const policy: DomainPolicy = {
          mode: body.mode === "allowlist_only" ? "allowlist_only" : "allow_all_except_blocked",
          allow: Array.isArray(body.allow) ? body.allow.map(String) : [],
          block: Array.isArray(body.block) ? body.block.map(String) : [],
        };
        saveDomainPolicy(this.config, policy);
        sendJson(res, 200, policy);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/shutdown") {
        sendJson(res, 200, { ok: true, message: "TabPipe daemon shutting down." });
        setTimeout(() => {
          void this.stop();
        }, 50);
        return;
      }

      if (req.method === "POST" && url.pathname.startsWith("/api/browser/")) {
        const action = url.pathname.slice("/api/browser/".length);
        const body = await readJsonBody(req);
        const result = await this.dispatchBrowserAction(action, body);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      sendJson(res, 404, { error: "NOT_FOUND", message: `Unknown route: ${req.method} ${url.pathname}` });
    } catch (err) {
      const tpErr = toTabPipeError(err);
      const status =
        tpErr.code === "VALIDATION_ERROR"
          ? 400
          : tpErr.code === "DOMAIN_BLOCKED"
            ? 403
            : tpErr.code === "BRIDGE_DISCONNECTED" || tpErr.code === "ENGINE_UPGRADE_REQUIRED"
              ? 503
              : tpErr.code === "TIMEOUT"
                ? 504
                : 500;
      sendJson(res, status, { ok: false, ...tpErr.toJSON() });
    }
  }

  private parseEnginePref(raw: unknown): EnginePreference {
    if (raw === "extension" || raw === "bidi" || raw === "auto") return raw;
    return "auto";
  }

  private async resolveDefaultTabId(body: Record<string, unknown>, pref: EnginePreference): Promise<number | string> {
    if (body.tabId !== undefined && body.tabId !== null && body.tabId !== "") {
      return typeof body.tabId === "number" ? body.tabId : String(body.tabId);
    }
    const { tabs } = await this.router.listTabs(pref);
    const active = tabs.find((t) => t.active) ?? tabs[0];
    if (!active) {
      throw new TabPipeError("No open tabs available in the connected browser.", {
        code: "EXECUTION_ERROR",
        hint: "Open a tab first via `tabpipe browser open https://example.com`.",
      });
    }
    return active.id;
  }

  private async dispatchBrowserAction(action: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const pref = this.parseEnginePref(body.engine);

    switch (action) {
      case "tabs": {
        const res = await this.router.listTabs(pref);
        return { data: res.tabs, decision: res.decision };
      }
      case "open": {
        const targetUrl = String(body.url ?? "");
        if (!targetUrl) throw new ValidationError("Missing required parameter: url");
        const res = await this.router.openTab(targetUrl, {
          active: Boolean(body.active),
          leaseGroup: body.leaseGroup !== false,
        }, pref);
        return { data: res.tab, decision: res.decision };
      }
      case "close": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.closeTab(tabId, pref);
        return { data: { closed: true, tabId }, decision: res.decision };
      }
      case "focus": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.focusTab(tabId, pref);
        return { data: { focused: res.focused, tabId }, decision: res.decision };
      }
      case "navigate": {
        const targetUrl = String(body.url ?? "");
        if (!targetUrl) throw new ValidationError("Missing required parameter: url");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.navigate(tabId, targetUrl, pref);
        return { data: { tabId, url: res.url, title: res.title }, decision: res.decision };
      }
      case "back": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.goBack(tabId, pref);
        return { data: { tabId, url: res.url, title: res.title }, decision: res.decision };
      }
      case "forward": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.goForward(tabId, pref);
        return { data: { tabId, url: res.url, title: res.title }, decision: res.decision };
      }
      case "reload": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.reload(tabId, pref);
        return { data: { tabId, url: res.url, title: res.title }, decision: res.decision };
      }
      case "text": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const target = typeof body.target === "string" && body.target ? body.target : undefined;
        const maxChars = typeof body.maxChars === "number" ? body.maxChars : undefined;
        const res = await this.router.getText(tabId, target, maxChars, pref);
        return { data: { text: res.text, url: res.url, title: res.title, truncated: res.truncated, tabId }, decision: res.decision };
      }
      case "eval": {
        const expression = String(body.expression ?? "");
        if (!expression) throw new ValidationError("Missing required parameter: expression");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const world = body.world === "ISOLATED" ? "ISOLATED" : "MAIN";
        const res = await this.router.evaluate(tabId, expression, {
          world,
          timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : undefined,
          args: Array.isArray(body.args) ? body.args : undefined,
        }, pref);
        return { data: res.value, decision: res.decision };
      }
      case "extract": {
        const spec = body.spec as DomExtractSpec | undefined;
        if (!spec || typeof spec !== "object" || !spec.rootSelector || !spec.fields) {
          throw new ValidationError("Missing required parameter: spec { rootSelector, fields }");
        }
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.extract(tabId, spec, pref);
        return { data: res.extracted, decision: res.decision };
      }
      case "snapshot": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.snapshot(tabId, {
          maxNodes: typeof body.maxNodes === "number" ? body.maxNodes : undefined,
          maxTextChars: typeof body.maxTextChars === "number" ? body.maxTextChars : undefined,
        }, pref);
        return { data: res.snapshot, decision: res.decision };
      }
      case "click": {
        const target = String(body.target ?? "");
        if (!target) throw new ValidationError("Missing required parameter: target");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.click(tabId, target, { trusted: Boolean(body.trusted) }, pref);
        return { data: { clicked: res.clicked, target: res.target, tabId }, decision: res.decision };
      }
      case "fill": {
        const target = String(body.target ?? "");
        if (!target) throw new ValidationError("Missing required parameter: target");
        const value = String(body.value ?? "");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.fill(tabId, target, value, {
          trusted: Boolean(body.trusted),
          clear: body.clear !== false,
          submit: Boolean(body.submit),
        }, pref);
        return { data: { filled: res.filled, target: res.target, tabId }, decision: res.decision };
      }
      case "hover": {
        const target = String(body.target ?? "");
        if (!target) throw new ValidationError("Missing required parameter: target");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.hover(tabId, target, { trusted: Boolean(body.trusted) }, pref);
        return { data: { hovered: res.hovered, target: res.target, tabId }, decision: res.decision };
      }
      case "select": {
        const target = String(body.target ?? "");
        if (!target) throw new ValidationError("Missing required parameter: target");
        if (body.value === undefined) throw new ValidationError("Missing required parameter: value");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.select(tabId, target, String(body.value), pref);
        return { data: { selected: res.selected, value: res.value, label: res.label, tabId }, decision: res.decision };
      }
      case "press": {
        const key = String(body.key ?? "");
        if (!key) throw new ValidationError("Missing required parameter: key");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.press(tabId, key, {
          trusted: Boolean(body.trusted),
          target: typeof body.target === "string" && body.target ? body.target : undefined,
        }, pref);
        return { data: { pressed: res.pressed, key: res.key, tabId }, decision: res.decision };
      }
      case "scroll": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const rawDir = String(body.direction ?? "down");
        const direction = rawDir === "up" || rawDir === "top" || rawDir === "bottom" ? rawDir : "down";
        const res = await this.router.scroll(tabId, {
          direction,
          pixels: typeof body.pixels === "number" ? body.pixels : undefined,
          target: typeof body.target === "string" && body.target ? body.target : undefined,
        }, pref);
        return { data: { scrolled: res.scrolled, scrollX: res.scrollX, scrollY: res.scrollY, tabId }, decision: res.decision };
      }
      case "wait": {
        const selector = typeof body.selector === "string" && body.selector ? body.selector : undefined;
        const text = typeof body.text === "string" && body.text ? body.text : undefined;
        const urlIncludes = typeof body.urlIncludes === "string" && body.urlIncludes ? body.urlIncludes : undefined;
        if (!selector && !text && !urlIncludes) {
          throw new ValidationError("wait requires at least one of: selector, text, or urlIncludes.");
        }
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.waitFor(tabId, {
          selector,
          text,
          urlIncludes,
          timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : undefined,
        }, pref);
        return { data: { matched: res.matched, url: res.url, title: res.title, elapsedMs: res.elapsedMs, tabId }, decision: res.decision };
      }
      case "fetch": {
        const targetUrl = String(body.url ?? "");
        if (!targetUrl) throw new ValidationError("Missing required parameter: url");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.pageFetch(tabId, {
          url: targetUrl,
          method: typeof body.method === "string" ? body.method : "GET",
          headers: (body.headers && typeof body.headers === "object" ? body.headers : undefined) as Record<string, string> | undefined,
          body: typeof body.body === "string" ? body.body : undefined,
          credentials: body.credentials === "omit" || body.credentials === "same-origin" ? body.credentials : "include",
        }, pref);
        return { data: res.response, decision: res.decision };
      }
      case "cookies": {
        const targetUrl = String(body.url ?? "");
        if (!targetUrl) throw new ValidationError("Missing required parameter: url");
        const res = await this.router.getCookies(targetUrl, pref);
        return { data: res.cookies, decision: res.decision };
      }
      case "screenshot": {
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.screenshot(tabId, {
          fullPage: Boolean(body.fullPage),
          format: body.format === "jpeg" ? "jpeg" : "png",
          quality: typeof body.quality === "number" ? body.quality : undefined,
        }, pref);
        return { data: res.screenshot, decision: res.decision };
      }
      case "upload": {
        const selector = String(body.selector ?? "");
        const files = Array.isArray(body.files) ? body.files.map(String) : [];
        if (!selector || files.length === 0) {
          throw new ValidationError("Missing required parameters: selector and files[]");
        }
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.setFiles(tabId, selector, files, pref);
        return { data: { uploaded: res.uploaded, count: res.count, tabId }, decision: res.decision };
      }
      case "lease.acquire": {
        const targetUrl = String(body.url ?? "");
        if (!targetUrl) throw new ValidationError("Missing required parameter: url");
        this.router.assertUrlAllowed(targetUrl);
        const reuse = body.reuseExisting !== false;
        const ttlMs = typeof body.ttlMs === "number" && body.ttlMs >= 5000 ? Math.min(body.ttlMs, 30 * 60_000) : 120_000;
        const owner = String(body.owner ?? "cli");
        let chosenTabId: number | string | null = null;
        let openedByLease = false;
        let decision;

        if (reuse) {
          const normalizeUrl = (u: string): string | null => {
            try {
              const p = new URL(u);
              return `${p.origin}${p.pathname.replace(/\/+$/, "") || "/"}${p.search}`;
            } catch {
              return null;
            }
          };
          const wantedNorm = normalizeUrl(targetUrl);
          if (wantedNorm) {
            const { tabs, decision: listDec } = await this.router.listTabs(pref);
            const match = tabs.find((t) => normalizeUrl(t.url) === wantedNorm);
            if (match) {
              chosenTabId = match.id;
              decision = listDec;
            }
          }
        }
        if (chosenTabId === null) {
          const opened = await this.router.openTab(targetUrl, { active: false, leaseGroup: true }, pref);
          chosenTabId = opened.tab.id;
          openedByLease = true;
          decision = opened.decision;
        }
        const now = Date.now();
        const lease: TabLease = {
          leaseId: randomUUID(),
          tabId: chosenTabId,
          engine: decision!.engine,
          owner,
          url: targetUrl,
          createdAt: new Date(now).toISOString(),
          expiresAt: new Date(now + ttlMs).toISOString(),
        };
        this.leases.set(lease.leaseId, { lease, openedByLease, expiresAtMs: now + ttlMs });
        return { data: lease, decision };
      }
      case "lease.release": {
        const leaseId = String(body.leaseId ?? "");
        const rec = this.leases.get(leaseId);
        if (!rec) return { data: { released: false, leaseId } };
        this.leases.delete(leaseId);
        const closedTab = await this.releaseTabIfLastLease(rec, body.keepTab === true);
        return { data: { released: true, leaseId, closedTab } };
      }
      default:
        throw new ValidationError(`Unsupported browser action "${action}".`);
    }
  }
}
