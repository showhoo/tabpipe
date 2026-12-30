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

function isAllowedExtensionOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Non-browser clients / tests
  return origin.startsWith("moz-extension://") || origin.startsWith("chrome-extension://");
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

  private async reapExpiredLeases(): Promise<void> {
    const now = Date.now();
    for (const [id, rec] of this.leases) {
      if (rec.expiresAtMs <= now) {
        this.leases.delete(id);
        if (rec.openedByLease) {
          await this.router.closeTab(rec.lease.tabId, rec.lease.engine).catch(() => {});
        }
      }
    }
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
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
      const html = `<!doctype html><html lang="en" data-tabpipe-pair="${valid ? "ready" : "denied"}"><head><meta charset="utf-8"/><title>TabPipe Pairing</title><style>body{background:#03070d;color:#eef4fc;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0}.card{background:#0b1423;border:1px solid rgba(148,163,184,.25);border-radius:12px;padding:28px 32px;max-width:460px}h1{margin:0 0 10px;font-size:20px;color:#38bdf8}p{margin:0;color:#cbd5e1;line-height:1.5}</style></head><body><div class="card"><h1>TabPipe 页流</h1><p id="pair-status">${valid ? "Pairing with TabPipe Firefox extension..." : "Invalid or expired pairing link. Run `tabpipe pair` again."}</p></div></body></html>`;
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
      case "navigate": {
        const targetUrl = String(body.url ?? "");
        if (!targetUrl) throw new ValidationError("Missing required parameter: url");
        const tabId = await this.resolveDefaultTabId(body, pref);
        const res = await this.router.navigate(tabId, targetUrl, pref);
        return { data: { tabId, url: res.url, title: res.title }, decision: res.decision };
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
          const { tabs, decision: listDec } = await this.router.listTabs(pref);
          const wantedHost = new URL(targetUrl).hostname;
          const match = tabs.find((t) => {
            try {
              return new URL(t.url).hostname === wantedHost;
            } catch {
              return false;
            }
          });
          if (match) {
            chosenTabId = match.id;
            decision = listDec;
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
        if (rec.openedByLease && body.keepTab !== true) {
          await this.router.closeTab(rec.lease.tabId, rec.lease.engine).catch(() => {});
        }
        return { data: { released: true, leaseId, closedTab: rec.openedByLease && body.keepTab !== true } };
      }
      default:
        throw new ValidationError(`Unsupported browser action "${action}".`);
    }
  }
}
