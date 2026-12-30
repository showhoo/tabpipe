import { TabPipeError } from "../../shared/errors.js";
import { fetchWithTimeout } from "../../shared/http.js";
import { defineAdapter, type AdapterContext, type AdapterSpec } from "../types.js";

interface RedditListing {
  data?: {
    children?: Array<{ data?: Record<string, unknown> }>;
  };
}

async function fetchRedditJson(url: string, ctx: AdapterContext): Promise<unknown> {
  try {
    const res = await fetchWithTimeout(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0",
        Accept: "application/json",
      },
      timeoutMs: 8000,
      retries: 0,
    });
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // Fall back to logged-in Firefox tab origin fetch if direct HTTP is blocked
  }

  return ctx.withPage("https://www.reddit.com/", async (page) => {
    const r = await page.fetch(url, { headers: { Accept: "application/json" } });
    if (!r || !r.ok || !r.json) {
      const st = r?.status ?? 0;
      throw new TabPipeError(`Reddit request failed (${st}) for ${url}`, {
        code: st === 401 || st === 403 ? "AUTH_REQUIRED" : "EXECUTION_ERROR",
        hint: "Open https://www.reddit.com in Firefox and verify access.",
      });
    }
    return r.json;
  });
}

function mapPosts(listing: RedditListing, limit: number): Array<Record<string, unknown>> {
  const items = listing.data?.children ?? [];
  return items.slice(0, limit).map((c, idx) => {
    const d = c.data ?? {};
    return {
      rank: idx + 1,
      id: String(d.id ?? ""),
      subreddit: String(d.subreddit_name_prefixed ?? `r/${d.subreddit ?? ""}`),
      title: String(d.title ?? ""),
      score: Number(d.score ?? 0),
      comments: Number(d.num_comments ?? 0),
      author: String(d.author ?? ""),
      url: `https://www.reddit.com${String(d.permalink ?? "")}`,
    };
  });
}

export const REDDIT_ADAPTERS: AdapterSpec[] = [
  defineAdapter({
    site: "reddit",
    name: "hot",
    description: "Fetch hot posts from Reddit frontpage or a specific subreddit (e.g., firefox)",
    domain: "www.reddit.com",
    strategy: "auto",
    browser: false,
    args: [
      { name: "subreddit", type: "string", positional: true, default: "", help: "Optional subreddit name without r/ (e.g., firefox)" },
      { name: "limit", type: "int", default: 15, help: "Maximum posts" },
    ],
    columns: ["rank", "id", "subreddit", "title", "score", "comments", "author", "url"],
    run: async (ctx) => {
      const sub = String(ctx.args.subreddit ?? "").replace(/^r\//i, "").trim();
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const url = sub
        ? `https://www.reddit.com/r/${encodeURIComponent(sub)}/hot.json?limit=${limit}&raw_json=1`
        : `https://www.reddit.com/hot.json?limit=${limit}&raw_json=1`;
      const json = (await fetchRedditJson(url, ctx)) as RedditListing;
      return mapPosts(json, limit);
    },
  }),

  defineAdapter({
    site: "reddit",
    name: "search",
    description: "Search Reddit posts globally or within a subreddit",
    domain: "www.reddit.com",
    strategy: "auto",
    browser: false,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Search keywords" },
      { name: "subreddit", type: "string", default: "", help: "Restrict search to subreddit" },
      { name: "sort", type: "string", default: "relevance", help: "Sort: relevance | hot | top | new | comments" },
      { name: "limit", type: "int", default: 15, help: "Maximum posts" },
    ],
    columns: ["rank", "id", "subreddit", "title", "score", "comments", "author", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? ""));
      const sub = String(ctx.args.subreddit ?? "").replace(/^r\//i, "").trim();
      const sort = encodeURIComponent(String(ctx.args.sort ?? "relevance"));
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const url = sub
        ? `https://www.reddit.com/r/${encodeURIComponent(sub)}/search.json?q=${q}&restrict_sr=1&sort=${sort}&limit=${limit}&raw_json=1`
        : `https://www.reddit.com/search.json?q=${q}&sort=${sort}&limit=${limit}&raw_json=1`;
      const json = (await fetchRedditJson(url, ctx)) as RedditListing;
      return mapPosts(json, limit);
    },
  }),

  defineAdapter({
    site: "reddit",
    name: "post",
    description: "Read a Reddit thread and its top comments by post ID or URL",
    domain: "www.reddit.com",
    strategy: "auto",
    browser: false,
    args: [
      { name: "target", type: "string", required: true, positional: true, help: "Reddit post ID (e.g., 1abcde) or full URL" },
      { name: "limit", type: "int", default: 10, help: "Maximum top-level comments" },
    ],
    columns: ["kind", "author", "score", "body"],
    run: async (ctx) => {
      const raw = String(ctx.args.target ?? "").trim();
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 10), 1), 50);
      const url = raw.startsWith("http")
        ? `${raw.replace(/\/+$/, "").split("?")[0]}.json?limit=${limit}&raw_json=1`
        : `https://www.reddit.com/comments/${encodeURIComponent(raw)}.json?limit=${limit}&raw_json=1`;
      const json = (await fetchRedditJson(url, ctx)) as RedditListing[];
      const rows: Array<Record<string, unknown>> = [];
      const post = json[0]?.data?.children?.[0]?.data;
      if (post) {
        rows.push({
          kind: "POST",
          author: String(post.author ?? ""),
          score: Number(post.score ?? 0),
          body: `${String(post.title ?? "")} — ${String(post.selftext ?? post.url ?? "").slice(0, 500)}`,
        });
      }
      for (const c of (json[1]?.data?.children ?? []).slice(0, limit)) {
        const d = c.data ?? {};
        if (!d.body) continue;
        rows.push({
          kind: "COMMENT",
          author: String(d.author ?? ""),
          score: Number(d.score ?? 0),
          body: String(d.body ?? "").slice(0, 400),
        });
      }
      return rows;
    },
  }),
];
