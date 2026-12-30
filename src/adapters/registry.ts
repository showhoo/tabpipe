import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import YAML from "yaml";
import type { TabPipeClient } from "../daemon/client.js";
import { AdapterNotFoundError, ValidationError } from "../shared/errors.js";
import type { DomExtractResult, DomExtractSpec, EnginePreference, TabLease } from "../shared/protocol.js";
import { drainCompatAdapters } from "./compat-opencli.js";
import { evalExpression } from "./expr.js";
import { runPipeline } from "./pipeline.js";
import type { AdapterContext, AdapterSpec, ArgSpec, PageSession } from "./types.js";

export class AdapterRegistry {
  private adapters = new Map<string, AdapterSpec>();

  private key(site: string, name: string): string {
    return `${site.toLowerCase()}:${name.toLowerCase()}`;
  }

  register(spec: AdapterSpec): void {
    this.adapters.set(this.key(spec.site, spec.name), spec);
  }

  registerMany(specs: AdapterSpec[]): void {
    for (const s of specs) this.register(s);
  }

  get(site: string, name: string): AdapterSpec | undefined {
    return this.adapters.get(this.key(site, name));
  }

  list(): AdapterSpec[] {
    return [...this.adapters.values()].sort((a, b) =>
      a.site === b.site ? a.name.localeCompare(b.name) : a.site.localeCompare(b.site),
    );
  }

  validateSpec(spec: AdapterSpec): { valid: boolean; errors: string[]; warnings: string[] } {
    const errors: string[] = [];
    const warnings: string[] = [];
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(spec.site)) {
      errors.push(`Invalid site namespace "${spec.site}" (expected alphanumeric/hyphen/underscore).`);
    }
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(spec.name)) {
      errors.push(`Invalid command name "${spec.name}" (expected alphanumeric/hyphen/underscore).`);
    }
    if (!spec.pipeline && !spec.run) {
      errors.push("Adapter must define either a `pipeline` array or a `run` function.");
    }
    for (const col of spec.columns ?? []) {
      if (!/^[a-z][a-z0-9_]*$/.test(col)) {
        warnings.push(`Column "${col}" is not snake_case.`);
      }
    }

    const dummyScope = { args: {}, data: [], item: {}, index: 0 };
    const checkExpressionsInValue = (val: unknown, location: string) => {
      if (typeof val === "string") {
        const matches = val.matchAll(/\$\{\{([\s\S]+?)\}\}/g);
        for (const m of matches) {
          try {
            evalExpression(m[1] ?? "", dummyScope);
          } catch (err) {
            errors.push(`Invalid expression in ${location}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      } else if (Array.isArray(val)) {
        val.forEach((v, i) => checkExpressionsInValue(v, `${location}[${i}]`));
      } else if (val && typeof val === "object") {
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          checkExpressionsInValue(v, `${location}.${k}`);
        }
      }
    };

    if (spec.pipeline) {
      spec.pipeline.forEach((step, idx) => {
        if ("filter" in step) {
          try {
            evalExpression(step.filter, dummyScope);
          } catch (err) {
            errors.push(`Invalid filter expression at pipeline[${idx}]: ${err instanceof Error ? err.message : String(err)}`);
          }
        } else if ("select" in step) {
          try {
            evalExpression(step.select, dummyScope);
          } catch (err) {
            errors.push(`Invalid select expression at pipeline[${idx}]: ${err instanceof Error ? err.message : String(err)}`);
          }
        } else {
          checkExpressionsInValue(step, `pipeline[${idx}]`);
        }
      });
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  async loadYamlFile(filePath: string): Promise<AdapterSpec> {
    const raw = YAML.parse(fs.readFileSync(filePath, "utf8")) as Partial<AdapterSpec>;
    if (!raw || typeof raw !== "object" || !raw.site || !raw.name) {
      throw new ValidationError(`Invalid YAML adapter at "${filePath}": missing required "site" or "name".`);
    }
    const spec: AdapterSpec = {
      site: String(raw.site),
      name: String(raw.name),
      description: String(raw.description ?? `${raw.site} ${raw.name}`),
      access: raw.access === "write" ? "write" : "read",
      domain: raw.domain ? String(raw.domain) : undefined,
      strategy: raw.strategy ?? (raw.browser === false ? "public" : "auto"),
      browser: raw.browser,
      args: Array.isArray(raw.args) ? raw.args : [],
      columns: Array.isArray(raw.columns) ? raw.columns.map(String) : undefined,
      pipeline: Array.isArray(raw.pipeline) ? raw.pipeline : undefined,
      sourcePath: filePath,
      compat: raw.compat ?? "tabpipe",
    };
    this.register(spec);
    return spec;
  }

  async loadJsFile(filePath: string): Promise<AdapterSpec[]> {
    drainCompatAdapters();
    const mod = (await import(pathToFileURL(path.resolve(filePath)).href)) as {
      default?: AdapterSpec | AdapterSpec[];
      adapters?: AdapterSpec[];
    };
    const loaded: AdapterSpec[] = [];
    const fromCompat = drainCompatAdapters();
    for (const s of fromCompat) {
      s.sourcePath = filePath;
      this.register(s);
      loaded.push(s);
    }
    const exported = mod.adapters ?? (Array.isArray(mod.default) ? mod.default : mod.default ? [mod.default] : []);
    for (const s of exported) {
      if (s && typeof s === "object" && s.site && s.name) {
        s.sourcePath = filePath;
        this.register(s);
        loaded.push(s);
      }
    }
    return loaded;
  }

  async loadDirectory(dir: string): Promise<number> {
    if (!fs.existsSync(dir)) return 0;
    let count = 0;
    const walk = async (cur: string) => {
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.name.endsWith(".yaml") || entry.name.endsWith(".yml")) {
          await this.loadYamlFile(full);
          count++;
        } else if (entry.name.endsWith(".mjs") || entry.name.endsWith(".js")) {
          const added = await this.loadJsFile(full);
          count += added.length;
        }
      }
    };
    await walk(dir);
    return count;
  }

  coerceArgs(specs: ArgSpec[] | undefined, rawArgs: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = { ...rawArgs };
    for (const spec of specs ?? []) {
      let val = out[spec.name];
      if (val === undefined && spec.default !== undefined) {
        val = spec.default;
      }
      if (val === undefined && spec.required) {
        throw new ValidationError(`Missing required argument "--${spec.name}"`, spec.help);
      }
      if (val !== undefined) {
        if (spec.type === "int") {
          const n = Number.parseInt(String(val), 10);
          if (!Number.isFinite(n)) throw new ValidationError(`Argument "--${spec.name}" must be an integer.`);
          val = n;
        } else if (spec.type === "number") {
          const n = Number(val);
          if (!Number.isFinite(n)) throw new ValidationError(`Argument "--${spec.name}" must be a number.`);
          val = n;
        } else if (spec.type === "boolean") {
          val = val === true || val === "true" || val === "1";
        } else {
          val = String(val);
        }
      }
      out[spec.name] = val;
    }
    return out;
  }

  async execute(
    site: string,
    name: string,
    rawArgs: Record<string, unknown>,
    client: TabPipeClient,
    enginePref: EnginePreference = "auto",
    options?: { confirmWrite?: boolean },
  ): Promise<{ spec: AdapterSpec; data: unknown }> {
    const spec = this.get(site, name);
    if (!spec) throw new AdapterNotFoundError(site, name);
    if (spec.access === "write" && !options?.confirmWrite && process.env.TABPIPE_ALLOW_WRITE !== "1") {
      throw new ValidationError(
        `Adapter "${spec.site} ${spec.name}" performs state-changing actions (access="write").`,
        "Pass `--yes` (CLI) or `confirmWrite: true` (MCP) to authorize write execution.",
      );
    }
    const args = this.coerceArgs(spec.args, rawArgs);
    const effectiveEngine: EnginePreference =
      enginePref !== "auto" ? enginePref : spec.strategy === "bidi" ? "bidi" : spec.strategy === "extension" ? "extension" : "auto";

    const ctx: AdapterContext = {
      client,
      engine: effectiveEngine,
      args,
      withPage: async <T>(url: string, fn: (page: PageSession) => Promise<T>): Promise<T> => {
        const acquired = await client.browser<TabLease>(
          "lease.acquire",
          { url, owner: `adapter:${spec.site}/${spec.name}`, reuseExisting: true },
          effectiveEngine,
        );
        const lease = acquired.data;
        const page: PageSession = {
          tabId: lease.tabId,
          lease,
          goto: async (u) => (await client.browser<{ url: string; title: string }>("navigate", { tabId: lease.tabId, url: u }, effectiveEngine)).data,
          evaluate: async <R = unknown>(expression: string, opts?: { world?: "MAIN" | "ISOLATED"; args?: unknown[] }) =>
            (await client.browser<R>("eval", { tabId: lease.tabId, expression, world: opts?.world ?? "MAIN", args: opts?.args }, effectiveEngine)).data,
          extract: async (extractSpec: DomExtractSpec) =>
            (await client.browser<DomExtractResult>("extract", { tabId: lease.tabId, spec: extractSpec }, effectiveEngine)).data,
          snapshot: async (opts) => (await client.browser("snapshot", { tabId: lease.tabId, ...opts }, effectiveEngine)).data,
          click: async (target, opts) => (await client.browser("click", { tabId: lease.tabId, target, ...opts }, effectiveEngine)).data,
          fill: async (target, value, opts) => (await client.browser("fill", { tabId: lease.tabId, target, value, ...opts }, effectiveEngine)).data,
          hover: async (target, opts) => (await client.browser("hover", { tabId: lease.tabId, target, ...opts }, effectiveEngine)).data,
          select: async (target, value) => (await client.browser("select", { tabId: lease.tabId, target, value }, effectiveEngine)).data,
          press: async (key, opts) => (await client.browser("press", { tabId: lease.tabId, key, ...opts }, effectiveEngine)).data,
          scroll: async (opts) => (await client.browser("scroll", { tabId: lease.tabId, ...opts }, effectiveEngine)).data,
          waitFor: async (opts) => (await client.browser("wait", { tabId: lease.tabId, ...opts }, effectiveEngine)).data,
          fetch: async (u, opts) =>
            (await client.browser<{ ok: boolean; status: number; body: string; json?: unknown }>("fetch", { tabId: lease.tabId, url: u, ...opts }, effectiveEngine)).data,
          cookies: async (u) => (await client.browser("cookies", { url: u ?? url }, effectiveEngine)).data,
          screenshot: async (opts) => (await client.browser("screenshot", { tabId: lease.tabId, ...opts }, effectiveEngine)).data,
          upload: async (selector, files) => (await client.browser("upload", { tabId: lease.tabId, selector, files }, effectiveEngine)).data,
        };
        try {
          return await fn(page);
        } finally {
          await client.browser("lease.release", { leaseId: lease.leaseId }, effectiveEngine).catch(() => {});
        }
      },
    };

    if (spec.run) {
      return { spec, data: await spec.run(ctx) };
    }
    if (spec.pipeline) {
      return { spec, data: await runPipeline(spec, spec.pipeline, ctx) };
    }
    throw new ValidationError(`Adapter "${site} ${name}" defines neither a pipeline nor a run handler.`);
  }
}
