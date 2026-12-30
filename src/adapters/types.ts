import type { TabPipeClient } from "../daemon/client.js";
import type { DomExtractResult, DomExtractSpec, EnginePreference, TabLease } from "../shared/protocol.js";

export type AdapterStrategy = "public" | "extension" | "bidi" | "auto";
export type AdapterAccess = "read" | "write";

export interface ArgSpec {
  name: string;
  type?: "string" | "int" | "number" | "boolean";
  default?: string | number | boolean;
  required?: boolean;
  positional?: boolean;
  help?: string;
}

export type PipelineStep =
  | { fetch: { url: string; method?: string; headers?: Record<string, string>; body?: string; browser?: boolean; credentials?: "include" | "same-origin" | "omit" } }
  | { navigate: string }
  | { wait: { selector?: string; text?: string; urlIncludes?: string; timeoutMs?: number } | string }
  | { scroll: { direction?: "down" | "up" | "top" | "bottom"; pixels?: number; target?: string } | number }
  | { evaluate: string }
  | { extract: { selector: string; fields: Record<string, string>; limit?: number | string; scrollSteps?: number } }
  | { map: Record<string, unknown> }
  | { filter: string }
  | { sort: { by: string; order?: "asc" | "desc" } | string }
  | { limit: number | string }
  | { pick: string[] }
  | { select: string }
  | { sleep: number };

export interface PageSession {
  readonly tabId: number | string;
  readonly lease: TabLease;
  goto(url: string): Promise<{ url: string; title: string }>;
  evaluate<T = unknown>(expression: string, opts?: { world?: "MAIN" | "ISOLATED"; args?: unknown[] }): Promise<T>;
  extract(spec: DomExtractSpec): Promise<DomExtractResult>;
  snapshot(opts?: { maxNodes?: number; maxTextChars?: number }): Promise<unknown>;
  click(target: string, opts?: { trusted?: boolean }): Promise<unknown>;
  fill(target: string, value: string, opts?: { trusted?: boolean; clear?: boolean; submit?: boolean }): Promise<unknown>;
  hover(target: string, opts?: { trusted?: boolean }): Promise<unknown>;
  select(target: string, value: string): Promise<unknown>;
  press(key: string, opts?: { trusted?: boolean; target?: string }): Promise<unknown>;
  scroll(opts?: { direction?: "down" | "up" | "top" | "bottom"; pixels?: number; target?: string }): Promise<unknown>;
  waitFor(opts: { selector?: string; text?: string; urlIncludes?: string; timeoutMs?: number }): Promise<unknown>;
  fetch(url: string, opts?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<{ ok: boolean; status: number; body: string; json?: unknown }>;
  cookies(url?: string): Promise<unknown>;
  screenshot(opts?: { fullPage?: boolean; format?: "png" | "jpeg" }): Promise<unknown>;
  upload(selector: string, files: string[]): Promise<unknown>;
}

export interface AdapterContext {
  client: TabPipeClient;
  engine: EnginePreference;
  args: Record<string, unknown>;
  withPage<T>(url: string, fn: (page: PageSession) => Promise<T>): Promise<T>;
}

export interface AdapterSpec {
  site: string;
  name: string;
  description: string;
  access?: AdapterAccess;
  domain?: string;
  strategy?: AdapterStrategy;
  browser?: boolean;
  args?: ArgSpec[];
  columns?: string[];
  pipeline?: PipelineStep[];
  run?: (ctx: AdapterContext) => Promise<unknown>;
  sourcePath?: string;
  compat?: "tabpipe" | "opencli";
}

export function defineAdapter(spec: AdapterSpec): AdapterSpec {
  return {
    access: "read",
    strategy: spec.browser === false ? "public" : (spec.strategy ?? "auto"),
    compat: "tabpipe",
    ...spec,
  };
}
