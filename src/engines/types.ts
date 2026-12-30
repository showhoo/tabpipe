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

export interface WaitOptions {
  selector?: string;
  text?: string;
  urlIncludes?: string;
  timeoutMs?: number;
}

export interface ScrollOptions {
  direction?: "down" | "up" | "top" | "bottom";
  pixels?: number;
  target?: string;
}

export interface PressOptions {
  trusted?: boolean;
  target?: string;
}

export interface HoverOptions {
  trusted?: boolean;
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
  focusTab(tabId: number | string): Promise<{ focused: boolean; engine: EngineKind }>;
  navigate(tabId: number | string, url: string): Promise<{ url: string; title: string }>;
  goBack(tabId: number | string): Promise<{ url: string; title: string; engine: EngineKind }>;
  goForward(tabId: number | string): Promise<{ url: string; title: string; engine: EngineKind }>;
  reload(tabId: number | string): Promise<{ url: string; title: string; engine: EngineKind }>;
  evaluate(tabId: number | string, expression: string, opts?: EvalOptions): Promise<unknown>;
  extract(tabId: number | string, spec: DomExtractSpec): Promise<DomExtractResult>;
  snapshot(tabId: number | string, opts?: SnapshotOptions): Promise<SnapshotResult>;
  getText(tabId: number | string, target?: string, maxChars?: number): Promise<{ text: string; url: string; title: string; truncated: boolean; engine: EngineKind }>;
  click(tabId: number | string, target: string, opts?: ClickOptions): Promise<{ clicked: boolean; target: string; engine: EngineKind }>;
  fill(tabId: number | string, target: string, value: string, opts?: FillOptions): Promise<{ filled: boolean; target: string; engine: EngineKind }>;
  hover(tabId: number | string, target: string, opts?: HoverOptions): Promise<{ hovered: boolean; target: string; engine: EngineKind }>;
  select(tabId: number | string, target: string, value: string): Promise<{ selected: boolean; value: string; label: string; engine: EngineKind }>;
  press(tabId: number | string, key: string, opts?: PressOptions): Promise<{ pressed: boolean; key: string; engine: EngineKind }>;
  scroll(tabId: number | string, opts?: ScrollOptions): Promise<{ scrolled: boolean; scrollX: number; scrollY: number; engine: EngineKind }>;
  waitFor(tabId: number | string, opts: WaitOptions): Promise<{ matched: boolean; url: string; title: string; elapsedMs: number; engine: EngineKind }>;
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
