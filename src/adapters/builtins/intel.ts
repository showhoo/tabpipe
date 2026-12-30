import { TabPipeError } from "../../shared/errors.js";
import { fetchWithTimeout } from "../../shared/http.js";
import { defineAdapter, type AdapterSpec } from "../types.js";
import { decodeHtmlEntities } from "./marketing.js";

const CWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function parseCwsDetail(cwsId: string): Promise<Record<string, unknown>> {
  const cleanId = cwsId.trim();
  if (!/^[a-p]{32}$/.test(cleanId)) {
    throw new TabPipeError(`Invalid 32-char Chrome Web Store extension ID: "${cleanId}"`, { code: "VALIDATION_ERROR" });
  }
  const url = `https://chromewebstore.google.com/detail/${cleanId}`;
  const res = await fetchWithTimeout(url, { headers: { "User-Agent": CWS_UA, "Accept-Language": "en-US,en;q=0.9" } });
  if (!res.ok) throw new TabPipeError(`Chrome Web Store returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
  const html = await res.text();
  const rawTitle = (html.match(/<title>(.*?)<\/title>/s)?.[1] ?? "").replace(" - Chrome Web Store", "").trim();
  const title = decodeHtmlEntities(rawTitle);
  const rating = html.match(/([0-9]\.[0-9]|[0-9])\s+out of 5/)?.[1] ?? "";
  const ratingsCount = html.match(/>([0-9.,KMB]+)\s*ratings?<\/a>/)?.[1] ?? "";
  const users = html.match(/<span[^>]*>([^<]+)<\/span>\s*<span[^>]*>users<\/span>/)?.[1]?.trim() ?? "";
  const updated = html.match(/<span[^>]*>([^<]+)<\/span>\s*<span[^>]*>latest update<\/span>/i)?.[1]?.trim() ?? "";
  const version = html.match(/Version<\/div>\s*<div[^>]*>([^<]+)</)?.[1]?.trim() ?? "";
  return {
    id: cleanId,
    title,
    rating,
    ratings: ratingsCount,
    users,
    version,
    updated,
    url: res.url.split("?")[0] ?? url,
  };
}

/**
 * Developer Competitor & Extension/Package Store Intelligence Adapters:
 *   - amo (Mozilla Firefox Add-ons v5 API: search / info / reviews 竞品差评挖掘)
 *   - cws (Chrome Web Store 实时用户数/星级/更新核查: search / info)
 *   - npm (npm Registry 搜索与近 30 天真实下载量情报)
 *   - pypi (PyPI 包元数据与版本核查)
 */
export const STORE_INTEL_ADAPTERS: AdapterSpec[] = [
  // --- Mozilla AMO (Firefox Add-ons Store Intelligence) ---
  defineAdapter({
    site: "amo",
    name: "search",
    description: "Search Mozilla Firefox Add-ons (AMO) with live daily users, ratings, Android parity & last update",
    domain: "addons.mozilla.org",
    strategy: "public",
    browser: false,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Keyword or extension name" },
      { name: "sort", type: "string", default: "users", help: "Sort: users | rating | updated | relevance" },
      { name: "limit", type: "int", default: 15, help: "Maximum add-ons (1-50)" },
    ],
    columns: ["slug", "name", "daily_users", "rating", "reviews", "android", "updated", "author", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? "").trim());
      const sort = encodeURIComponent(String(ctx.args.sort ?? "users"));
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const res = await fetchWithTimeout(
        `https://addons.mozilla.org/api/v5/addons/search/?q=${q}&type=extension&sort=${sort}&page_size=${limit}`,
      );
      if (!res.ok) throw new TabPipeError(`AMO API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
      return (data.results ?? []).map((r) => {
        const nm = (r.name ?? {}) as Record<string, string>;
        const ratings = (r.ratings ?? {}) as Record<string, number>;
        const authors = (r.authors ?? []) as Array<{ name?: string }>;
        const compat = (((r.current_version as Record<string, unknown> | undefined)?.compatibility) ?? {}) as Record<string, unknown>;
        return {
          slug: String(r.slug ?? ""),
          name: nm["en-US"] ?? Object.values(nm)[0] ?? "",
          daily_users: Number(r.average_daily_users ?? 0),
          rating: Number((ratings.average ?? 0).toFixed(2)),
          reviews: Number(ratings.count ?? 0),
          android: "android" in compat ? "yes" : "no",
          updated: String(r.last_updated ?? "").slice(0, 10),
          author: authors.map((a) => a.name ?? "").filter(Boolean).join(", "),
          url: String(r.url ?? ""),
        };
      });
    },
  }),

  defineAdapter({
    site: "amo",
    name: "info",
    description: "Inspect full metadata for a single Firefox AMO extension by slug",
    domain: "addons.mozilla.org",
    strategy: "public",
    browser: false,
    args: [{ name: "slug", type: "string", required: true, positional: true, help: "AMO extension slug (e.g., ublock-origin)" }],
    columns: ["slug", "name", "version", "daily_users", "rating", "reviews", "license", "updated", "homepage", "url"],
    run: async (ctx) => {
      const slug = encodeURIComponent(String(ctx.args.slug ?? "").trim());
      const res = await fetchWithTimeout(`https://addons.mozilla.org/api/v5/addons/addon/${slug}/`);
      if (!res.ok) throw new TabPipeError(`AMO addon "${slug}" returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const r = (await res.json()) as Record<string, unknown>;
      const nm = (r.name ?? {}) as Record<string, string>;
      const ratings = (r.ratings ?? {}) as Record<string, number>;
      const curVer = (r.current_version ?? {}) as Record<string, unknown>;
      const lic = ((curVer.license ?? {}) as Record<string, unknown>).slug ?? "";
      const hpObj = (((r.homepage ?? {}) as Record<string, unknown>).url ?? {}) as Record<string, string>;
      return [
        {
          slug: String(r.slug ?? ""),
          name: nm["en-US"] ?? Object.values(nm)[0] ?? "",
          version: String(curVer.version ?? ""),
          daily_users: Number(r.average_daily_users ?? 0),
          rating: Number((ratings.average ?? 0).toFixed(2)),
          reviews: Number(ratings.count ?? 0),
          license: String(lic ?? ""),
          updated: String(r.last_updated ?? "").slice(0, 10),
          homepage: hpObj["en-US"] ?? Object.values(hpObj)[0] ?? "",
          url: String(r.url ?? ""),
        },
      ];
    },
  }),

  defineAdapter({
    site: "amo",
    name: "reviews",
    description: "Fetch user reviews & pain points for a Firefox AMO extension (竞品差评痛点挖掘)",
    domain: "addons.mozilla.org",
    strategy: "public",
    browser: false,
    args: [
      { name: "slug", type: "string", required: true, positional: true, help: "AMO extension slug" },
      { name: "score", type: "int", default: 0, help: "Optional filter by star score (1-5, 0=all)" },
      { name: "limit", type: "int", default: 15, help: "Maximum reviews" },
    ],
    columns: ["score", "date", "user", "version", "body"],
    run: async (ctx) => {
      const slug = encodeURIComponent(String(ctx.args.slug ?? "").trim());
      const score = Number(ctx.args.score ?? 0);
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const scoreParam = score >= 1 && score <= 5 ? `&score=${score}` : "";
      const res = await fetchWithTimeout(
        `https://addons.mozilla.org/api/v5/ratings/rating/?addon=${slug}&page_size=${limit}${scoreParam}`,
      );
      if (!res.ok) throw new TabPipeError(`AMO ratings API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
      return (data.results ?? []).map((rv) => ({
        score: Number(rv.score ?? 0),
        date: String(rv.created ?? "").slice(0, 10),
        user: String(((rv.user as Record<string, unknown> | undefined)?.name) ?? ""),
        version: String(((rv.version as Record<string, unknown> | undefined)?.version) ?? ""),
        body: String(rv.body ?? "").replace(/\s+/g, " ").trim().slice(0, 260),
      }));
    },
  }),

  // --- Chrome Web Store Live Intelligence ---
  defineAdapter({
    site: "cws",
    name: "search",
    description: "Search Chrome Web Store extensions with live ratings, user counts & latest update dates",
    domain: "chromewebstore.google.com",
    strategy: "public",
    browser: false,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Search keyword" },
      { name: "limit", type: "int", default: 8, help: "Maximum extensions to hydrate (1-15)" },
    ],
    columns: ["id", "title", "rating", "ratings", "users", "updated", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? "").trim());
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 8), 1), 15);
      const res = await fetchWithTimeout(`https://chromewebstore.google.com/search/${q}`, {
        headers: { "User-Agent": CWS_UA, "Accept-Language": "en-US,en;q=0.9" },
      });
      if (!res.ok) throw new TabPipeError(`CWS search returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const html = await res.text();
      const matches = [...html.matchAll(/detail\/[^/"?\\]+\/([a-p]{32})/g)];
      const ids: string[] = [];
      for (const m of matches) {
        const id = m[1];
        if (id && !ids.includes(id)) ids.push(id);
        if (ids.length >= limit) break;
      }
      return Promise.all(ids.map((id) => parseCwsDetail(id)));
    },
  }),

  defineAdapter({
    site: "cws",
    name: "info",
    description: "Inspect live Chrome Web Store rating, review count, user scale & version by 32-char ID",
    domain: "chromewebstore.google.com",
    strategy: "public",
    browser: false,
    args: [{ name: "id", type: "string", required: true, positional: true, help: "32-char Chrome extension ID ([a-p]{32})" }],
    columns: ["id", "title", "rating", "ratings", "users", "version", "updated", "url"],
    run: async (ctx) => [await parseCwsDetail(String(ctx.args.id ?? ""))],
  }),

  // --- npm Registry Intelligence ---
  defineAdapter({
    site: "npm",
    name: "search",
    description: "Search npm packages with monthly download counts & latest versions",
    domain: "registry.npmjs.org",
    strategy: "public",
    browser: false,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Package keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum packages" },
    ],
    columns: ["name", "version", "downloads_monthly", "updated", "description", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? "").trim());
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const res = await fetchWithTimeout(`https://registry.npmjs.org/-/v1/search?text=${q}&size=${limit}`);
      if (!res.ok) throw new TabPipeError(`npm search returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const data = (await res.json()) as {
        objects?: Array<{ package?: Record<string, unknown>; downloads?: { monthly?: number } }>;
      };
      return (data.objects ?? []).map((o) => {
        const p = o.package ?? {};
        const name = String(p.name ?? "");
        return {
          name,
          version: String(p.version ?? ""),
          downloads_monthly: Number(o.downloads?.monthly ?? 0),
          updated: String(p.date ?? "").slice(0, 10),
          description: String(p.description ?? "").slice(0, 120),
          url: `https://www.npmjs.com/package/${name}`,
        };
      });
    },
  }),

  defineAdapter({
    site: "npm",
    name: "info",
    description: "Inspect an npm package (latest version, license, dependency count & 30-day downloads)",
    domain: "registry.npmjs.org",
    strategy: "public",
    browser: false,
    args: [{ name: "pkg", type: "string", required: true, positional: true, help: "Exact npm package name" }],
    columns: ["name", "latest", "license", "deps", "downloads_30d", "updated", "homepage"],
    run: async (ctx) => {
      const pkg = String(ctx.args.pkg ?? "").trim();
      const [metaRes, dlRes] = await Promise.all([
        fetchWithTimeout(`https://registry.npmjs.org/${encodeURIComponent(pkg)}`),
        fetchWithTimeout(`https://api.npmjs.org/downloads/point/last-month/${encodeURIComponent(pkg)}`),
      ]);
      if (metaRes.status === 404) {
        return [{ name: pkg, latest: "(UNCLAIMED)", license: "-", deps: 0, downloads_30d: 0, updated: "-", homepage: "" }];
      }
      if (!metaRes.ok) throw new TabPipeError(`npm registry returned HTTP ${metaRes.status}`, { code: "EXECUTION_ERROR" });
      const meta = (await metaRes.json()) as Record<string, unknown>;
      const dl = dlRes.ok ? ((await dlRes.json()) as { downloads?: number }) : { downloads: 0 };
      const latest = String(((meta["dist-tags"] as Record<string, unknown> | undefined)?.latest) ?? "");
      const latestObj = (((meta.versions as Record<string, unknown> | undefined)?.[latest]) ?? {}) as Record<string, unknown>;
      const deps = Object.keys((latestObj.dependencies as Record<string, unknown> | undefined) ?? {}).length;
      const times = (meta.time ?? {}) as Record<string, string>;
      return [
        {
          name: String(meta.name ?? pkg),
          latest,
          license: String(meta.license ?? ""),
          deps,
          downloads_30d: Number(dl.downloads ?? 0),
          updated: (times[latest] ?? times.modified ?? "").slice(0, 10),
          homepage: String(meta.homepage ?? ""),
        },
      ];
    },
  }),

  // --- PyPI Package Intelligence ---
  defineAdapter({
    site: "pypi",
    name: "info",
    description: "Inspect a Python PyPI package (latest version, license, requires_python & release date)",
    domain: "pypi.org",
    strategy: "public",
    browser: false,
    args: [{ name: "pkg", type: "string", required: true, positional: true, help: "Exact PyPI package name" }],
    columns: ["name", "latest", "license", "requires_python", "updated", "summary", "url"],
    run: async (ctx) => {
      const pkg = String(ctx.args.pkg ?? "").trim();
      const res = await fetchWithTimeout(`https://pypi.org/pypi/${encodeURIComponent(pkg)}/json`);
      if (res.status === 404) {
        return [{ name: pkg, latest: "(UNCLAIMED)", license: "-", requires_python: "-", updated: "-", summary: "", url: "" }];
      }
      if (!res.ok) throw new TabPipeError(`PyPI returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const data = (await res.json()) as { info?: Record<string, unknown>; urls?: Array<{ upload_time_iso_8601?: string }> };
      const info = data.info ?? {};
      return [
        {
          name: String(info.name ?? pkg),
          latest: String(info.version ?? ""),
          license: String(info.license ?? "").slice(0, 40),
          requires_python: String(info.requires_python ?? ""),
          updated: String(data.urls?.[0]?.upload_time_iso_8601 ?? "").slice(0, 10),
          summary: String(info.summary ?? "").slice(0, 120),
          url: String(info.package_url ?? `https://pypi.org/project/${pkg}/`),
        },
      ];
    },
  }),
];
