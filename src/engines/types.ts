import type {
  Capability,
  CookieEntry,
  DomExtractResult,
  DomExtractSpec,
  EngineKind,
  ScreenshotResult,
  SnapshotResult,
  TabInfo,
} from "../shared/protocol.js";

export interface OpenTabOptions {
  active?: boolean;
  leaseGroup?: boolean;
}

export interface EvalOptions {
  world?: "MAIN" | "ISOLATED";
  timeoutMs?: number;
  args?: unknown[];
}

export interface SnapshotOptions {
  maxNodes?: number;
  maxTextChars?: number;
}

export interface ClickOptions {
  trusted?: boolean;
  timeoutMs?: number;
}

export interface FillOptions {
  trusted?: boolean;
  clear?: boolean;
  submit?: boolean;
}

export interface PageFetchRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  credentials?: "include" | "same-origin" | "omit";
}

export interface PageFetchResponse {
  ok: boolean;
  status: number;
  statusText: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  json?: unknown;
}

export interface ScreenshotOptions {
  fullPage?: boolean;
  format?: "png" | "jpeg";
  quality?: number;
}

export interface EngineBackend {
  readonly kind: EngineKind;
  isAvailable(): boolean;
  capabilities(): ReadonlySet<Capability>;
  listTabs(): Promise<TabInfo[]>;
  openTab(url: string, opts?: OpenTabOptions): Promise<TabInfo>;
  closeTab(tabId: number | string): Promise<void>;
  navigate(tabId: number | string, url: string): Promise<{ url: string; title: string }>;
  evaluate(tabId: number | string, expression: string, opts?: EvalOptions): Promise<unknown>;
  extract(tabId: number | string, spec: DomExtractSpec): Promise<DomExtractResult>;
  snapshot(tabId: number | string, opts?: SnapshotOptions): Promise<SnapshotResult>;
  click(tabId: number | string, target: string, opts?: ClickOptions): Promise<{ clicked: boolean; target: string; engine: EngineKind }>;
  fill(tabId: number | string, target: string, value: string, opts?: FillOptions): Promise<{ filled: boolean; target: string; engine: EngineKind }>;
  pageFetch(tabId: number | string, req: PageFetchRequest): Promise<PageFetchResponse>;
  getCookies(url: string): Promise<CookieEntry[]>;
  screenshot(tabId: number | string, opts?: ScreenshotOptions): Promise<ScreenshotResult>;
  setFiles(tabId: number | string, selector: string, files: string[]): Promise<{ uploaded: boolean; count: number; engine: EngineKind }>;
}

export interface RouteDecision {
  engine: EngineKind;
  reason: string;
  upgraded: boolean;
}
