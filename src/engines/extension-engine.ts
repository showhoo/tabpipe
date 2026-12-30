import { randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import { TABPIPE_VERSION } from "../shared/config.js";
import { BridgeDisconnectedError, EngineUpgradeRequiredError, TabPipeError, TimeoutError } from "../shared/errors.js";
import {
  EXTENSION_CAPABILITIES,
  type Capability,
  type CookieEntry,
  type DomExtractResult,
  type DomExtractSpec,
  type ExtensionHello,
  type RpcRequest,
  type RpcResponse,
  type ScreenshotResult,
  type SnapshotResult,
  type TabInfo,
} from "../shared/protocol.js";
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

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class ExtensionEngine implements EngineBackend {
  readonly kind = "extension" as const;
  private socket: WebSocket | null = null;
  private hello: ExtensionHello | null = null;
  private pending = new Map<string, PendingRpc>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private awaitingPong = false;

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.awaitingPong = false;
  }

  attach(socket: WebSocket, hello?: ExtensionHello): void {
    this.clearHeartbeat();
    if (this.socket && this.socket !== socket) {
      try {
        this.socket.close(1000, "Superseded by newer TabPipe extension connection");
      } catch {
        // ignore
      }
    }
    this.socket = socket;
    this.hello = hello ?? {
      type: "hello",
      extensionVersion: TABPIPE_VERSION,
      browserName: "Firefox",
      capabilities: [...EXTENSION_CAPABILITIES],
      paused: false,
    };

    socket.on("pong", () => {
      if (this.socket === socket) {
        this.awaitingPong = false;
      }
    });

    // Periodic WS ping keeps Firefox MV3 Event Page active while connected and detects half-open drops
    this.heartbeatTimer = setInterval(() => {
      if (this.socket !== socket || socket.readyState !== 1) return;
      if (this.awaitingPong) {
        try {
          socket.terminate();
        } catch {
          // ignore
        }
        return;
      }
      this.awaitingPong = true;
      try {
        socket.ping();
      } catch {
        // ignore
      }
    }, 20_000);
    this.heartbeatTimer.unref();

    socket.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8")) as ExtensionHello | RpcResponse | { type: string; paused?: boolean };
        if (msg.type === "hello") {
          this.hello = msg as ExtensionHello;
          return;
        }
        if (msg.type === "state" && this.hello) {
          this.hello.paused = Boolean((msg as { paused?: boolean }).paused);
          return;
        }
        if (msg.type === "rpc_response") {
          const resp = msg as RpcResponse;
          const call = this.pending.get(resp.id);
          if (!call) return;
          this.pending.delete(resp.id);
          clearTimeout(call.timer);
          if (resp.ok) {
            call.resolve(resp.result);
          } else {
            call.reject(
              new TabPipeError(resp.error?.message ?? "Extension RPC error", {
                code: (resp.error?.code as TabPipeError["code"]) ?? "EXECUTION_ERROR",
                hint: resp.error?.hint,
              }),
            );
          }
        }
      } catch {
        // Ignore non-JSON frames
      }
    });

    socket.on("close", () => {
      if (this.socket === socket) {
        this.clearHeartbeat();
        this.socket = null;
        this.hello = null;
      }
      for (const [id, call] of this.pending) {
        clearTimeout(call.timer);
        call.reject(new BridgeDisconnectedError("TabPipe extension disconnected mid-request."));
        this.pending.delete(id);
      }
    });
  }

  getInfo(): {
    connected: boolean;
    paused: boolean;
    browserName?: string;
    extensionVersion?: string;
    capabilities: Capability[];
  } {
    const connected = this.socket !== null && this.socket.readyState === 1;
    return {
      connected,
      paused: Boolean(this.hello?.paused),
      browserName: this.hello?.browserName,
      extensionVersion: this.hello?.extensionVersion,
      capabilities: connected ? (this.hello?.capabilities ?? [...EXTENSION_CAPABILITIES]) : [],
    };
  }

  isAvailable(): boolean {
    return this.socket !== null && this.socket.readyState === 1 && !this.hello?.paused;
  }

  capabilities(): ReadonlySet<Capability> {
    if (!this.hello?.capabilities?.length) return EXTENSION_CAPABILITIES;
    return new Set(this.hello.capabilities);
  }

  async rpc<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 20000): Promise<T> {
    if (!this.socket || this.socket.readyState !== 1) {
      throw new BridgeDisconnectedError();
    }
    if (this.hello?.paused) {
      throw new BridgeDisconnectedError("TabPipe extension is paused by the user. Resume it from the Firefox toolbar popup.");
    }
    const id = randomUUID();
    const payload: RpcRequest = { type: "rpc_request", id, method, params };
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new TimeoutError(`extension.${method}`, timeoutMs));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
        timer,
      });
      this.socket!.send(JSON.stringify(payload));
    });
  }

  listTabs(): Promise<TabInfo[]> {
    return this.rpc<TabInfo[]>("tabs.list");
  }

  openTab(url: string, opts?: OpenTabOptions): Promise<TabInfo> {
    return this.rpc<TabInfo>("tabs.open", { url, active: opts?.active ?? false, leaseGroup: opts?.leaseGroup ?? true });
  }

  async closeTab(tabId: number | string): Promise<void> {
    await this.rpc("tabs.close", { tabId: Number(tabId) });
  }

  focusTab(tabId: number | string): Promise<{ focused: boolean; engine: "extension" }> {
    return this.rpc("tabs.focus", { tabId: Number(tabId) });
  }

  navigate(tabId: number | string, url: string): Promise<{ url: string; title: string }> {
    return this.rpc("tabs.navigate", { tabId: Number(tabId), url });
  }

  goBack(tabId: number | string): Promise<{ url: string; title: string; engine: "extension" }> {
    return this.rpc("tabs.back", { tabId: Number(tabId) });
  }

  goForward(tabId: number | string): Promise<{ url: string; title: string; engine: "extension" }> {
    return this.rpc("tabs.forward", { tabId: Number(tabId) });
  }

  reload(tabId: number | string): Promise<{ url: string; title: string; engine: "extension" }> {
    return this.rpc("tabs.reload", { tabId: Number(tabId) });
  }

  evaluate(tabId: number | string, expression: string, opts?: EvalOptions): Promise<unknown> {
    return this.rpc(
      "script.eval",
      {
        tabId: Number(tabId),
        expression,
        world: opts?.world ?? "MAIN",
        args: opts?.args ?? [],
      },
      opts?.timeoutMs ?? 20000,
    );
  }

  extract(tabId: number | string, spec: DomExtractSpec): Promise<DomExtractResult> {
    return this.rpc<DomExtractResult>("dom.extract", { tabId: Number(tabId), spec }, (spec.waitTimeoutMs ?? 5000) + 15000);
  }

  snapshot(tabId: number | string, opts?: SnapshotOptions): Promise<SnapshotResult> {
    return this.rpc<SnapshotResult>("dom.snapshot", {
      tabId: Number(tabId),
      maxNodes: opts?.maxNodes ?? 120,
      maxTextChars: opts?.maxTextChars ?? 4000,
    });
  }

  getText(tabId: number | string, target?: string, maxChars = 12000): Promise<{ text: string; url: string; title: string; truncated: boolean; engine: "extension" }> {
    return this.rpc("dom.text", { tabId: Number(tabId), target, maxChars });
  }

  click(tabId: number | string, target: string, _opts?: ClickOptions): Promise<{ clicked: boolean; target: string; engine: "extension" }> {
    return this.rpc("dom.click", { tabId: Number(tabId), target });
  }

  fill(tabId: number | string, target: string, value: string, opts?: FillOptions): Promise<{ filled: boolean; target: string; engine: "extension" }> {
    return this.rpc("dom.fill", {
      tabId: Number(tabId),
      target,
      value,
      clear: opts?.clear ?? true,
      submit: opts?.submit ?? false,
    });
  }

  hover(tabId: number | string, target: string, _opts?: HoverOptions): Promise<{ hovered: boolean; target: string; engine: "extension" }> {
    return this.rpc("dom.hover", { tabId: Number(tabId), target });
  }

  select(tabId: number | string, target: string, value: string): Promise<{ selected: boolean; value: string; label: string; engine: "extension" }> {
    return this.rpc("dom.select", { tabId: Number(tabId), target, value });
  }

  press(tabId: number | string, key: string, opts?: PressOptions): Promise<{ pressed: boolean; key: string; engine: "extension" }> {
    return this.rpc("dom.press", { tabId: Number(tabId), key, target: opts?.target });
  }

  scroll(tabId: number | string, opts?: ScrollOptions): Promise<{ scrolled: boolean; scrollX: number; scrollY: number; engine: "extension" }> {
    return this.rpc("dom.scroll", {
      tabId: Number(tabId),
      direction: opts?.direction ?? "down",
      pixels: opts?.pixels,
      target: opts?.target,
    });
  }

  waitFor(tabId: number | string, opts: WaitOptions): Promise<{ matched: boolean; url: string; title: string; elapsedMs: number; engine: "extension" }> {
    const timeoutMs = Math.min(Math.max(opts.timeoutMs ?? 8000, 100), 30000);
    return this.rpc("dom.wait", { tabId: Number(tabId), ...opts, timeoutMs }, timeoutMs + 5000);
  }

  pageFetch(tabId: number | string, req: PageFetchRequest): Promise<PageFetchResponse> {
    return this.rpc<PageFetchResponse>("page.fetch", { tabId: Number(tabId), ...req });
  }

  getCookies(url: string): Promise<CookieEntry[]> {
    return this.rpc<CookieEntry[]>("cookies.get", { url });
  }

  screenshot(tabId: number | string, opts?: ScreenshotOptions): Promise<ScreenshotResult> {
    if (opts?.fullPage) {
      throw new EngineUpgradeRequiredError("full_page_screenshot");
    }
    return this.rpc<ScreenshotResult>("page.screenshot", {
      tabId: Number(tabId),
      format: opts?.format ?? "png",
      quality: opts?.quality ?? 90,
    });
  }

  async setFiles(): Promise<never> {
    throw new EngineUpgradeRequiredError("file_upload");
  }
}
