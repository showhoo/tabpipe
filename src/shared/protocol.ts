export type EngineKind = "extension" | "bidi";
export type EnginePreference = "auto" | EngineKind;

/**
 * Capability taxonomy separating zero-restart Extension APIs from
 * Firefox WebDriver BiDi exclusive/enhanced capabilities.
 */
export type Capability =
  | "tabs"
  | "navigate"
  | "eval_main"
  | "eval_isolated"
  | "dom_snapshot"
  | "synthetic_input"
  | "page_fetch"
  | "cookies"
  | "visible_screenshot"
  | "tab_groups"
  // Engine 2 (WebDriver BiDi) exclusive or upgraded capabilities:
  | "trusted_input"
  | "file_upload"
  | "cross_origin_frame"
  | "full_page_screenshot"
  | "network_intercept";

export const EXTENSION_CAPABILITIES: ReadonlySet<Capability> = new Set<Capability>([
  "tabs",
  "navigate",
  "eval_main",
  "eval_isolated",
  "dom_snapshot",
  "synthetic_input",
  "page_fetch",
  "cookies",
  "visible_screenshot",
  "tab_groups",
]);

export const BIDI_CAPABILITIES: ReadonlySet<Capability> = new Set<Capability>([
  "tabs",
  "navigate",
  "eval_main",
  "eval_isolated",
  "dom_snapshot",
  "synthetic_input",
  "trusted_input",
  "file_upload",
  "cross_origin_frame",
  "visible_screenshot",
  "full_page_screenshot",
  "network_intercept",
]);

export interface TabInfo {
  id: number | string;
  windowId?: number;
  title: string;
  url: string;
  active: boolean;
  pinned?: boolean;
  groupId?: number;
  engine: EngineKind;
}

export interface TabLease {
  leaseId: string;
  tabId: number | string;
  engine: EngineKind;
  owner: string;
  url: string;
  createdAt: string;
  expiresAt: string;
}

export interface SnapshotNode {
  ref: string;
  role: string;
  tag: string;
  name: string;
  value?: string;
  href?: string;
  disabled?: boolean;
  selector: string;
}

export interface SnapshotResult {
  url: string;
  title: string;
  engine: EngineKind;
  textPreview: string;
  nodes: SnapshotNode[];
  truncated: boolean;
}

export interface DomFieldRule {
  selector?: string;
  attr?: string;
  prop?: "innerText" | "textContent" | "href" | "src" | "value";
  multiple?: boolean;
  maxLen?: number;
}

export interface DomExtractSpec {
  authCheck?: {
    loginUrlPattern?: string;
    loginSelector?: string;
    captchaSelector?: string;
  };
  scrollSteps?: number;
  scrollDelayMs?: number;
  waitForSelector?: string;
  waitTimeoutMs?: number;
  rootSelector: string;
  limit?: number;
  fields: Record<string, DomFieldRule>;
}

export interface DomExtractResult {
  url: string;
  title: string;
  authRequired: boolean;
  captchaDetected: boolean;
  rows: Array<Record<string, string>>;
}

export interface CookieEntry {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite?: string;
  expirationDate?: number;
}

export interface ScreenshotResult {
  format: "png" | "jpeg";
  base64: string;
  fullPage: boolean;
  engine: EngineKind;
}

export interface ExtensionHello {
  type: "hello";
  extensionVersion: string;
  browserName: string;
  browserVersion?: string;
  capabilities: Capability[];
  paused?: boolean;
}

export interface RpcRequest {
  type: "rpc_request";
  id: string;
  method: string;
  params: Record<string, unknown>;
}

export interface RpcResponse {
  type: "rpc_response";
  id: string;
  ok: boolean;
  result?: unknown;
  error?: {
    code: string;
    message: string;
    hint?: string;
  };
}

export interface DaemonStatus {
  version: string;
  pid: number;
  host: string;
  port: number;
  uptimeMs: number;
  engines: {
    extension: {
      connected: boolean;
      paused: boolean;
      browserName?: string;
      extensionVersion?: string;
      capabilities: Capability[];
    };
    bidi: {
      available: boolean;
      endpoint?: string;
      sessionId?: string;
      capabilities: Capability[];
    };
  };
  activeLeases: TabLease[];
}

export interface DomainPolicy {
  mode: "allow_all_except_blocked" | "allowlist_only";
  allow: string[];
  block: string[];
}

const FORBIDDEN_PROTOCOLS = new Set([
  "about:",
  "chrome:",
  "chrome-extension:",
  "moz-extension:",
  "resource:",
  "file:",
  "javascript:",
  "data:",
  "view-source:",
]);

export function parseHttpUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }
  if (FORBIDDEN_PROTOCOLS.has(parsed.protocol) || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    throw new Error(`Disallowed URL protocol "${parsed.protocol}"; only http:// and https:// are permitted.`);
  }
  return parsed;
}

export function matchDomainPattern(hostname: string, pattern: string): boolean {
  const host = hostname.trim().toLowerCase();
  const pat = pattern.trim().toLowerCase();
  if (!host || !pat) return false;
  if (pat === "*") return true;
  if (pat.startsWith("*.")) {
    const suffix = pat.slice(2);
    return host === suffix || host.endsWith(`.${suffix}`);
  }
  return host === pat || host.endsWith(`.${pat}`);
}

export function evaluateDomainPolicy(rawUrl: string, policy: DomainPolicy): { allowed: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = parseHttpUrl(rawUrl);
  } catch (err) {
    return { allowed: false, reason: err instanceof Error ? err.message : String(err) };
  }
  const host = parsed.hostname.toLowerCase();
  for (const blocked of policy.block) {
    if (matchDomainPattern(host, blocked)) {
      return { allowed: false, reason: `Domain "${host}" matches block rule "${blocked}".` };
    }
  }
  if (policy.mode === "allowlist_only") {
    const matched = policy.allow.some((rule) => matchDomainPattern(host, rule));
    if (!matched) {
      return { allowed: false, reason: `Domain "${host}" is not in the allowlist (mode=allowlist_only).` };
    }
  }
  return { allowed: true };
}
