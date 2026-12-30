/**
 * Clean-room OpenCLI-compatible adapter registration shim (`tabpipe/compat/opencli`).
 * Allows authors to write or reuse OpenCLI-style declarative `cli({ site, name, pipeline, func })`
 * definitions directly on TabPipe's Firefox dual-engine runtime.
 */
import type { AdapterAccess, AdapterSpec, AdapterStrategy, ArgSpec, PageSession, PipelineStep } from "./types.js";

export const Strategy = Object.freeze({
  PUBLIC: "public" as AdapterStrategy,
  COOKIE: "extension" as AdapterStrategy,
  SESSION: "extension" as AdapterStrategy,
  BROWSER: "auto" as AdapterStrategy,
  INTERACTIVE: "bidi" as AdapterStrategy,
});

export interface OpenCliCompatDefinition {
  site: string;
  name: string;
  description?: string;
  access?: AdapterAccess;
  domain?: string;
  strategy?: AdapterStrategy;
  browser?: boolean;
  args?: ArgSpec[];
  columns?: string[];
  pipeline?: PipelineStep[];
  func?: (page: PageSession | null, args: Record<string, unknown>) => Promise<unknown>;
}

const collected: AdapterSpec[] = [];

export function cli(def: OpenCliCompatDefinition): AdapterSpec {
  const spec: AdapterSpec = {
    site: def.site,
    name: def.name,
    description: def.description ?? `${def.site} ${def.name}`,
    access: def.access ?? "read",
    domain: def.domain,
    strategy: def.strategy ?? (def.browser === false ? "public" : "auto"),
    browser: def.browser,
    args: def.args ?? [],
    columns: def.columns,
    pipeline: def.pipeline,
    compat: "opencli",
    ...(def.func
      ? {
          run: async (ctx) => {
            if (def.browser === false || def.strategy === "public") {
              return def.func!(null, ctx.args);
            }
            const url = def.domain
              ? def.domain.startsWith("http") ? def.domain : `https://${def.domain}`
              : "https://example.com";
            return ctx.withPage(url, (page) => def.func!(page, ctx.args));
          },
        }
      : {}),
  };
  collected.push(spec);
  return spec;
}

export function drainCompatAdapters(): AdapterSpec[] {
  return collected.splice(0, collected.length);
}
