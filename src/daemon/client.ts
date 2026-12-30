import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getOrCreateAuthToken, resolveConfig, type TabPipeConfig } from "../shared/config.js";
import { TabPipeError } from "../shared/errors.js";
import type { DaemonStatus, DomainPolicy, EnginePreference } from "../shared/protocol.js";

export interface BrowserActionResponse<T = unknown> {
  ok: true;
  data: T;
  decision?: { engine: string; reason: string; upgraded: boolean };
}

export class TabPipeClient {
  readonly config: TabPipeConfig;
  readonly token: string;

  constructor(config?: TabPipeConfig) {
    this.config = config ?? resolveConfig();
    this.token = getOrCreateAuthToken(this.config);
  }

  private baseUrl(): string {
    return `http://${this.config.daemonHost}:${this.config.daemonPort}`;
  }

  private async request<T>(method: string, route: string, body?: unknown, timeoutMs = 25000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl()}${route}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const payload = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        throw new TabPipeError(String(payload.message ?? `Daemon returned HTTP ${res.status}`), {
          code: (payload.error as TabPipeError["code"]) ?? "EXECUTION_ERROR",
          hint: typeof payload.hint === "string" ? payload.hint : undefined,
          retryable: Boolean(payload.retryable),
          details: payload.details as Record<string, unknown> | undefined,
        });
      }
      return payload as T;
    } catch (err) {
      if (err instanceof TabPipeError) throw err;
      throw new TabPipeError(`Cannot reach TabPipe daemon at ${this.baseUrl()}.`, {
        code: "DAEMON_UNAVAILABLE",
        hint: "Start the daemon with `tabpipe daemon start`.",
        retryable: true,
        cause: err,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async status(): Promise<DaemonStatus> {
    return this.request<DaemonStatus>("GET", "/api/status", undefined, 3000);
  }

  async isRunning(): Promise<boolean> {
    try {
      await this.status();
      return true;
    } catch {
      return false;
    }
  }

  async ensureDaemon(): Promise<DaemonStatus> {
    try {
      return await this.status();
    } catch {
      // Spawn detached background daemon
    }
    const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "entry.js");
    const child = spawn(process.execPath, [entry], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        TABPIPE_HOME: this.config.homeDir,
        TABPIPE_PORT: String(this.config.daemonPort),
      },
    });
    child.unref();

    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        return await this.status();
      } catch {
        // retry until ready
      }
    }
    throw new TabPipeError("Timed out waiting for TabPipe daemon to start.", {
      code: "DAEMON_UNAVAILABLE",
      hint: "Run `tabpipe daemon start --foreground` to inspect startup logs.",
    });
  }

  async shutdown(): Promise<void> {
    await this.request("POST", "/api/shutdown", {}, 3000);
  }

  async createPairUrl(): Promise<string> {
    await this.ensureDaemon();
    const res = await this.request<{ pairUrl: string }>("POST", "/api/pair", {}, 3000);
    return res.pairUrl;
  }

  async probeBidi(): Promise<{ available: boolean; endpoint?: string; sessionId?: string }> {
    return this.request("POST", "/api/bidi/probe", {}, 5000);
  }

  async getPolicy(): Promise<DomainPolicy> {
    return this.request("GET", "/api/policy", undefined, 3000);
  }

  async setPolicy(policy: DomainPolicy): Promise<DomainPolicy> {
    return this.request("POST", "/api/policy", policy, 3000);
  }

  async browser<T = unknown>(
    action: string,
    params: Record<string, unknown> = {},
    engine: EnginePreference = "auto",
  ): Promise<BrowserActionResponse<T>> {
    await this.ensureDaemon();
    return this.request<BrowserActionResponse<T>>("POST", `/api/browser/${action}`, { ...params, engine });
  }
}
