import { TabPipeError } from "../shared/errors.js";
import { fetchWithTimeout } from "../shared/http.js";
import { evalExpression, resolveTemplate } from "./expr.js";
import type { AdapterContext, AdapterSpec, PageSession, PipelineStep } from "./types.js";

async function fetchJsonOrText(
  url: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string; credentials?: "include" | "same-origin" | "omit" },
  page?: PageSession,
): Promise<unknown> {
  if (page) {
    const res = await page.fetch(url, {
      method: opts.method ?? "GET",
      headers: opts.headers,
      body: opts.body,
    });
    if (!res.ok) {
      throw new TabPipeError(`Browser fetch failed (${res.status}) for ${url}`, {
        code: res.status === 401 || res.status === 403 ? "AUTH_REQUIRED" : "EXECUTION_ERROR",
      });
    }
    return res.json !== undefined ? res.json : res.body;
  }

  const ghToken = url.startsWith("https://api.github.com/") ? process.env.GITHUB_TOKEN?.trim() : undefined;
  const res = await fetchWithTimeout(url, {
    method: opts.method ?? "GET",
    headers: {
      ...(ghToken ? { Authorization: `Bearer ${ghToken}` } : {}),
      ...(opts.headers ?? {}),
    },
    body: opts.body,
    timeoutMs: 15_000,
    retries: 1,
  });
  const text = await res.text();
  if (!res.ok) {
    const isGhRateLimit = url.startsWith("https://api.github.com/") && (res.status === 403 || res.status === 429);
    throw new TabPipeError(`HTTP fetch failed (${res.status}) for ${url}`, {
      code: res.status === 401 || res.status === 403 ? "AUTH_REQUIRED" : "EXECUTION_ERROR",
      ...(isGhRateLimit ? { hint: "GitHub public API rate limit reached; set GITHUB_TOKEN in your environment for 5,000 req/hr." } : {}),
    });
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function runPipeline(
  spec: AdapterSpec,
  steps: PipelineStep[],
  ctx: AdapterContext,
): Promise<unknown> {
  const needsBrowser =
    spec.browser === true ||
    spec.strategy === "extension" ||
    spec.strategy === "bidi" ||
    steps.some((s) => "navigate" in s || "wait" in s || "scroll" in s || "evaluate" in s || "extract" in s || ("fetch" in s && s.fetch.browser));

  const executeSteps = async (page?: PageSession): Promise<unknown> => {
    let data: unknown = undefined;

    for (const step of steps) {
      if ("navigate" in step) {
        if (!page) throw new TabPipeError("Pipeline step `navigate` requires a browser page.", { code: "EXECUTION_ERROR" });
        const url = String(resolveTemplate(step.navigate, { args: ctx.args, data }));
        await page.goto(url);
        continue;
      }

      if ("wait" in step) {
        if (!page) throw new TabPipeError("Pipeline step `wait` requires a browser page.", { code: "EXECUTION_ERROR" });
        const waitCfg = typeof step.wait === "string"
          ? { selector: String(resolveTemplate(step.wait, { args: ctx.args, data })) }
          : (resolveTemplate(step.wait, { args: ctx.args, data }) as { selector?: string; text?: string; urlIncludes?: string; timeoutMs?: number });
        await page.waitFor(waitCfg);
        continue;
      }

      if ("scroll" in step) {
        if (!page) throw new TabPipeError("Pipeline step `scroll` requires a browser page.", { code: "EXECUTION_ERROR" });
        const scrollCfg = typeof step.scroll === "number"
          ? { direction: "down" as const, pixels: step.scroll }
          : (resolveTemplate(step.scroll, { args: ctx.args, data }) as { direction?: "down" | "up" | "top" | "bottom"; pixels?: number; target?: string });
        await page.scroll(scrollCfg);
        continue;
      }

      if ("sleep" in step) {
        await new Promise((r) => setTimeout(r, Number(step.sleep) || 0));
        continue;
      }

      if ("fetch" in step) {
        const useBrowserFetch = Boolean(step.fetch.browser ?? (page !== undefined && spec.strategy !== "public"));
        const targetPage = useBrowserFetch ? page : undefined;
        // Fan-out fetch if current data is an array AND URL references `item`
        if (Array.isArray(data) && step.fetch.url.includes("item")) {
          const items = data;
          const concurrency = 6;
          const results: unknown[] = new Array(items.length);
          let cursor = 0;
          const worker = async () => {
            while (cursor < items.length) {
              const idx = cursor++;
              const item = items[idx];
              const scope = { args: ctx.args, data: items, item, index: idx };
              const url = String(resolveTemplate(step.fetch.url, scope));
              const headers = step.fetch.headers
                ? (resolveTemplate(step.fetch.headers, scope) as Record<string, string>)
                : undefined;
              const body = step.fetch.body !== undefined ? String(resolveTemplate(step.fetch.body, scope)) : undefined;
              try {
                results[idx] = await fetchJsonOrText(url, { method: step.fetch.method, headers, body }, targetPage);
              } catch {
                // Individual fan-out item failures return null rather than aborting the whole batch
                results[idx] = null;
              }
            }
          };
          await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
          data = results;
        } else {
          const scope = { args: ctx.args, data };
          const url = String(resolveTemplate(step.fetch.url, scope));
          const headers = step.fetch.headers
            ? (resolveTemplate(step.fetch.headers, scope) as Record<string, string>)
            : undefined;
          const body = step.fetch.body !== undefined ? String(resolveTemplate(step.fetch.body, scope)) : undefined;
          data = await fetchJsonOrText(url, { method: step.fetch.method, headers, body }, targetPage);
        }
        continue;
      }

      if ("select" in step) {
        data = evalExpression(step.select, { args: ctx.args, data });
        continue;
      }

      if ("evaluate" in step) {
        if (!page) throw new TabPipeError("Pipeline step `evaluate` requires a browser page.", { code: "EXECUTION_ERROR" });
        const expr = String(resolveTemplate(step.evaluate, { args: ctx.args, data }));
        data = await page.evaluate(expr);
        continue;
      }

      if ("extract" in step) {
        if (!page) throw new TabPipeError("Pipeline step `extract` requires a browser page.", { code: "EXECUTION_ERROR" });
        const limRaw = step.extract.limit !== undefined ? resolveTemplate(step.extract.limit, { args: ctx.args, data }) : 50;
        const lim = Math.max(1, Number(limRaw) || 50);
        const fields: Record<string, { selector?: string; attr?: string }> = {};
        for (const [k, rawSpec] of Object.entries(step.extract.fields)) {
          const [sel, attr] = String(rawSpec).split("@");
          fields[k] = {
            ...(sel && sel.trim() ? { selector: sel.trim() } : {}),
            ...(attr && attr.trim() ? { attr: attr.trim() } : {}),
          };
        }
        const extracted = await page.extract({
          rootSelector: step.extract.selector,
          scrollSteps: step.extract.scrollSteps,
          limit: lim,
          fields,
        });
        data = extracted.rows;
        continue;
      }

      if ("filter" in step) {
        if (!Array.isArray(data)) continue;
        data = data.filter((item, index) => Boolean(evalExpression(step.filter, { args: ctx.args, data, item, index })));
        continue;
      }

      if ("map" in step) {
        if (Array.isArray(data)) {
          data = data.map((item, index) => resolveTemplate(step.map, { args: ctx.args, data, item, index }));
        } else {
          data = resolveTemplate(step.map, { args: ctx.args, data, item: data, index: 0 });
        }
        continue;
      }

      if ("sort" in step) {
        if (!Array.isArray(data)) continue;
        const by = typeof step.sort === "string" ? step.sort : step.sort.by;
        if (!/^[a-zA-Z_$][a-zA-Z0-9_$.]*$/.test(by)) {
          throw new TabPipeError(`Invalid sort property path "${by}".`, { code: "VALIDATION_ERROR" });
        }
        const readPath = (obj: unknown): unknown => {
          let cur: unknown = obj;
          for (const part of by.split(".")) {
            if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
            if (part === "__proto__" || part === "constructor" || part === "prototype") return undefined;
            cur = (cur as Record<string, unknown>)[part];
          }
          return cur;
        };
        const desc = typeof step.sort === "string" ? false : step.sort.order === "desc";
        data = [...data].sort((a, b) => {
          const av = readPath(a);
          const bv = readPath(b);
          if (typeof av === "number" && typeof bv === "number") return desc ? bv - av : av - bv;
          return desc ? String(bv ?? "").localeCompare(String(av ?? "")) : String(av ?? "").localeCompare(String(bv ?? ""));
        });
        continue;
      }

      if ("limit" in step) {
        if (!Array.isArray(data)) continue;
        const n = Number(resolveTemplate(step.limit, { args: ctx.args, data }));
        if (Number.isFinite(n) && n >= 0) {
          data = data.slice(0, Math.floor(n));
        }
        continue;
      }

      if ("pick" in step) {
        const pickOne = (row: unknown) => {
          if (!row || typeof row !== "object") return row;
          const out: Record<string, unknown> = {};
          for (const k of step.pick) {
            out[k] = (row as Record<string, unknown>)[k];
          }
          return out;
        };
        data = Array.isArray(data) ? data.map(pickOne) : pickOne(data);
        continue;
      }
    }

    return data;
  };

  if (!needsBrowser) {
    return executeSteps();
  }

  const startUrl = spec.domain
    ? spec.domain.startsWith("http") ? spec.domain : `https://${spec.domain}`
    : "https://example.com";
  return ctx.withPage(startUrl, (page) => executeSteps(page));
}
