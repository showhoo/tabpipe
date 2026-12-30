import { AuthRequiredError, TabPipeError } from "../../shared/errors.js";
import { defineAdapter, type AdapterSpec } from "../types.js";
import { assertNoAuthOrCaptchaGate } from "./github.js";

function extractYoutubeVideoId(raw: string): string {
  const trimmed = raw.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes("youtu.be")) return u.pathname.replace(/^\//, "").slice(0, 11);
    const v = u.searchParams.get("v");
    if (v) return v;
    const shorts = u.pathname.match(/\/shorts\/([A-Za-z0-9_-]{11})/);
    if (shorts?.[1]) return shorts[1];
  } catch {
    // ignore
  }
  throw new TabPipeError(`Invalid YouTube video ID or URL: "${raw}"`, { code: "VALIDATION_ERROR" });
}

export function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

export function extractJsonArrayAfterKey(source: string, keyMarker: string): string | null {
  const startKey = source.indexOf(keyMarker);
  if (startKey === -1) return null;
  let i = startKey + keyMarker.length;
  while (i < source.length && /\s/.test(source[i]!)) i++;
  if (source[i] !== "[") return null;
  const openIdx = i;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (; i < source.length; i++) {
    const ch = source[i]!;
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === "[") {
      depth++;
    } else if (ch === "]") {
      depth--;
      if (depth === 0) {
        return source.slice(openIdx, i + 1);
      }
    }
  }
  return null;
}

function parseRssItems(xml: string, limit: number): Array<{ title: string; link: string; pubDate: string; creator: string }> {
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
  const read = (block: string, tag: string) => {
    const m = block.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))</${tag}>`, "i"));
    return decodeHtmlEntities(m?.[1] ?? m?.[2] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  };
  return items.slice(0, limit).map((m) => {
    const b = m[1] ?? "";
    return {
      title: read(b, "title"),
      link: read(b, "link"),
      pubDate: read(b, "pubDate").slice(0, 22),
      creator: read(b, "dc:creator") || read(b, "author"),
    };
  });
}

function parseAtomEntries(xml: string, limit: number): Array<{ title: string; link: string; published: string; author: string; summary: string }> {
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
  const read = (block: string, tag: string) => {
    const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
    const raw = (m?.[1] ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
    return decodeHtmlEntities(raw).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  };
  return entries.slice(0, limit).map((m) => {
    const b = m[1] ?? "";
    const linkMatch = b.match(/<link[^>]+href="([^"]+)"/i);
    return {
      title: read(b, "title"),
      link: linkMatch?.[1] ?? "",
      published: (read(b, "published") || read(b, "updated")).slice(0, 10),
      author: read(b, "name"),
      summary: read(b, "content").slice(0, 160),
    };
  });
}

/**
 * Overseas marketing, growth & tech community matrix adapters:
 *   - producthunt (Product Hunt 每日新品榜 & 搜索)
 *   - linkedin (LinkedIn 动态检索 & 公司主页)
 *   - tiktok (TikTok 视频搜索 & 创作者档案)
 *   - youtube (video / transcript 双语字幕提取 / comments 评论)
 *   - devto (dev.to 热门技术长文 & 正文)
 *   - medium (Medium 话题精选 RSS & 登录态长文阅读)
 *   - bluesky (Bluesky AT Protocol 实时搜索 & 账号流)
 *   - pinterest (Pinterest 灵感图卡检索)
 *   - gsc (Google Search Console 登录态搜索词报表抽取)
 */
export const MARKETING_ADAPTERS: AdapterSpec[] = [
  // --- Product Hunt ---
  defineAdapter({
    site: "producthunt",
    name: "today",
    description: "Fetch today's featured launches on Product Hunt (Product Hunt 今日新品)",
    domain: "www.producthunt.com",
    strategy: "public",
    browser: false,
    args: [{ name: "limit", type: "int", default: 15, help: "Maximum products" }],
    columns: ["rank", "name", "tagline", "maker", "published", "url"],
    run: async (ctx) => {
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 40);
      const res = await fetch("https://www.producthunt.com/feed", {
        headers: { "User-Agent": "TabPipe/0.2.0 (+https://isot.si/tabpipe/)" },
      });
      if (!res.ok) {
        throw new TabPipeError(`Product Hunt feed returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      }
      const xml = await res.text();
      const entries = parseAtomEntries(xml, limit);
      return entries.map((e, i) => ({
        rank: i + 1,
        name: e.title,
        tagline: e.summary,
        maker: e.author,
        published: e.published,
        url: e.link,
      }));
    },
  }),

  defineAdapter({
    site: "producthunt",
    name: "search",
    description: "Search Product Hunt launches via Firefox session",
    domain: "www.producthunt.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Product search query" },
      { name: "limit", type: "int", default: 15, help: "Maximum results" },
    ],
    columns: ["name", "tagline", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.producthunt.com/search?q=${q}`, async (page) => {
        const res = await page.extract({
          waitForSelector: 'a[href*="/products/"], a[href*="/posts/"]',
          waitTimeoutMs: 5500,
          rootSelector: '[data-test*="product-item"], [class*="styles_item"], div:has(> a[href*="/products/"])',
          limit,
          fields: {
            name: { selector: 'a[href*="/products/"], a[href*="/posts/"], strong' },
            tagline: { selector: "p, span:nth-of-type(2)", maxLen: 160 },
            url: { selector: 'a[href*="/products/"], a[href*="/posts/"]', attr: "href" },
          },
        });
        return res.rows.filter((r) => r.name);
      });
    },
  }),

  // --- LinkedIn ---
  defineAdapter({
    site: "linkedin",
    name: "search",
    description: "Search LinkedIn posts & B2B discussions via logged-in Firefox session",
    domain: "www.linkedin.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keywords", type: "string", required: true, positional: true, help: "B2B or industry keywords" },
      { name: "limit", type: "int", default: 12, help: "Maximum posts" },
    ],
    columns: ["author", "headline", "reactions", "text", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keywords ?? "").trim());
      const limit = Number(ctx.args.limit ?? 12);
      return ctx.withPage(`https://www.linkedin.com/search/results/content/?keywords=${kw}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/login|/authwall|/checkpoint/",
            loginSelector: "form.login__form, #username",
          },
          waitForSelector: ".feed-shared-update-v2, [data-urn*='urn:li:activity'], form.login__form",
          waitTimeoutMs: 6000,
          rootSelector: ".feed-shared-update-v2, [data-urn*='urn:li:activity']",
          limit,
          fields: {
            author: { selector: ".update-components-actor__title span[aria-hidden='true'], .update-components-actor__name" },
            headline: { selector: ".update-components-actor__description span[aria-hidden='true']" },
            reactions: { selector: ".social-details-social-counts__reactions-count" },
            text: { selector: ".feed-shared-inline-show-more-text, .update-components-text", maxLen: 280 },
            url: { selector: "a[href*='/feed/update/']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "linkedin.com", "https://www.linkedin.com/login");
        return res.rows.filter((r) => r.author || r.text);
      });
    },
  }),

  defineAdapter({
    site: "linkedin",
    name: "company",
    description: "Inspect a LinkedIn company page overview via logged-in Firefox session",
    domain: "www.linkedin.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "slug", type: "string", required: true, positional: true, help: "Company slug (e.g., mozilla)" }],
    columns: ["company", "tagline", "meta", "about", "url"],
    run: async (ctx) => {
      const slug = encodeURIComponent(String(ctx.args.slug ?? "").trim());
      return ctx.withPage(`https://www.linkedin.com/company/${slug}/about/`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/login|/authwall|/checkpoint/",
            loginSelector: "form.login__form",
          },
          waitForSelector: "h1, form.login__form",
          waitTimeoutMs: 5500,
          rootSelector: "body",
          limit: 1,
          fields: {
            company: { selector: "h1" },
            tagline: { selector: ".org-top-card-summary__tagline" },
            meta: { selector: ".org-top-card-summary-info-list", maxLen: 180 },
            about: { selector: "section.artdeco-card p.break-words", maxLen: 500 },
          },
        });
        assertNoAuthOrCaptchaGate(res, "linkedin.com", "https://www.linkedin.com/login");
        return res.rows.map((r) => ({ ...r, url: res.url }));
      });
    },
  }),

  // --- TikTok ---
  defineAdapter({
    site: "tiktok",
    name: "search",
    description: "Search TikTok videos via Firefox session",
    domain: "www.tiktok.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Search keyword or hashtag" },
      { name: "limit", type: "int", default: 15, help: "Maximum videos" },
    ],
    columns: ["author", "caption", "views", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.tiktok.com/search?q=${kw}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: "#captcha-verify-image, .secsdk-captcha-drag-icon, [id*='tiktok-verify']",
          },
          waitForSelector: '[data-e2e="search_top-item"], [data-e2e="search-card-desc"], #captcha-verify-image',
          waitTimeoutMs: 6000,
          rootSelector: '[data-e2e="search_top-item-list"] > div, div:has(> [data-e2e="search_top-item"])',
          limit,
          fields: {
            author: { selector: '[data-e2e="search-card-user-unique-id"], p[data-e2e*="user"]' },
            caption: { selector: '[data-e2e="search-card-desc"], [data-e2e="search-card-video-caption"]', maxLen: 200 },
            views: { selector: '[data-e2e="video-views"], strong[data-e2e="video-views"]' },
            url: { selector: 'a[href*="/video/"]', attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "tiktok.com", "https://www.tiktok.com");
        return res.rows.filter((r) => r.url || r.caption);
      });
    },
  }),

  defineAdapter({
    site: "tiktok",
    name: "profile",
    description: "Inspect a TikTok creator handle (@username) stats and recent videos",
    domain: "www.tiktok.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "handle", type: "string", required: true, positional: true, help: "Handle with or without @ (e.g., 9fastoy)" }],
    columns: ["handle", "following", "followers", "likes", "bio", "url"],
    run: async (ctx) => {
      const h = String(ctx.args.handle ?? "").replace(/^@/, "").trim();
      return ctx.withPage(`https://www.tiktok.com/@${encodeURIComponent(h)}`, async (page) => {
        const res = await page.extract({
          authCheck: { captchaSelector: "#captcha-verify-image, [id*='tiktok-verify']" },
          waitForSelector: '[data-e2e="user-title"], h1',
          waitTimeoutMs: 5500,
          rootSelector: "body",
          limit: 1,
          fields: {
            handle: { selector: '[data-e2e="user-title"], h1' },
            following: { selector: '[data-e2e="following-count"]' },
            followers: { selector: '[data-e2e="followers-count"]' },
            likes: { selector: '[data-e2e="likes-count"]' },
            bio: { selector: '[data-e2e="user-bio"]', maxLen: 240 },
          },
        });
        assertNoAuthOrCaptchaGate(res, "tiktok.com", `https://www.tiktok.com/@${h}`);
        return res.rows.map((r) => ({ ...r, url: res.url }));
      });
    },
  }),

  // --- YouTube Deep Suite (transcript + video + comments) ---
  defineAdapter({
    site: "youtube",
    name: "video",
    description: "Inspect YouTube video metadata, channel, views and description via Firefox",
    domain: "www.youtube.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "target", type: "string", required: true, positional: true, help: "YouTube video ID or URL" }],
    columns: ["id", "title", "channel", "views_meta", "likes", "url"],
    run: async (ctx) => {
      const id = extractYoutubeVideoId(String(ctx.args.target ?? ""));
      const url = `https://www.youtube.com/watch?v=${id}`;
      return ctx.withPage(url, async (page) => {
        const res = await page.extract({
          waitForSelector: "ytd-watch-metadata h1, #title h1",
          waitTimeoutMs: 6000,
          rootSelector: "ytd-watch-metadata, #above-the-fold, body",
          limit: 1,
          fields: {
            title: { selector: "h1 yt-formatted-string, h1" },
            channel: { selector: "ytd-channel-name a, #owner #channel-name a" },
            views_meta: { selector: "#info-container, ytd-watch-info-text" },
            likes: { selector: "like-button-view-model button, #segmented-like-button button", attr: "aria-label" },
          },
        });
        return res.rows.map((r) => ({ id, ...r, url }));
      });
    },
  }),

  defineAdapter({
    site: "youtube",
    name: "transcript",
    description: "Extract timestamped YouTube video captions/subtitles via your Firefox session (免第三方 API 抽字幕)",
    domain: "www.youtube.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "target", type: "string", required: true, positional: true, help: "YouTube video ID or URL" },
      { name: "lang", type: "string", default: "en", help: "Preferred language prefix (e.g., en, zh)" },
    ],
    columns: ["start", "text"],
    run: async (ctx) => {
      const id = extractYoutubeVideoId(String(ctx.args.target ?? ""));
      const lang = String(ctx.args.lang ?? "en").toLowerCase();
      const watchUrl = `https://www.youtube.com/watch?v=${id}`;

      return ctx.withPage(watchUrl, async (page) => {
        const htmlRes = await page.fetch(watchUrl);
        if (!htmlRes.ok || !htmlRes.body) {
          throw new TabPipeError(`Failed to fetch YouTube watch page (${htmlRes.status})`, { code: "EXECUTION_ERROR" });
        }
        const rawTracks = extractJsonArrayAfterKey(htmlRes.body, '"captionTracks":');
        if (!rawTracks) {
          throw new TabPipeError(`No caption tracks found on YouTube video ${id}.`, {
            code: "EXECUTION_ERROR",
            hint: "Verify the video has CC/subtitles enabled on YouTube.",
          });
        }
        const tracks = JSON.parse(rawTracks) as Array<{ baseUrl: string; languageCode: string }>;
        const chosen =
          tracks.find((t) => t.languageCode.toLowerCase() === lang) ??
          tracks.find((t) => t.languageCode.toLowerCase().startsWith(lang)) ??
          tracks[0];
        if (!chosen?.baseUrl) {
          throw new TabPipeError(`No usable caption track URL on video ${id}.`, { code: "EXECUTION_ERROR" });
        }

        const capRes = await page.fetch(`${chosen.baseUrl}&fmt=json3`);
        if (!capRes.ok || !capRes.json) {
          throw new TabPipeError(`Failed to load YouTube caption track (${capRes.status}).`, { code: "EXECUTION_ERROR" });
        }
        const events = ((capRes.json as { events?: Array<{ tStartMs?: number; segs?: Array<{ utf8?: string }> }> }).events) ?? [];
        const rows: Array<{ start: string; text: string }> = [];
        for (const ev of events) {
          const text = (ev.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(/\s+/g, " ").trim();
          if (!text) continue;
          const totalSec = Math.floor((ev.tStartMs ?? 0) / 1000);
          const mm = String(Math.floor(totalSec / 60)).padStart(2, "0");
          const ss = String(totalSec % 60).padStart(2, "0");
          rows.push({ start: `${mm}:${ss}`, text });
        }
        return rows;
      });
    },
  }),

  defineAdapter({
    site: "youtube",
    name: "comments",
    description: "Extract top comments from a YouTube video via Firefox session",
    domain: "www.youtube.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "target", type: "string", required: true, positional: true, help: "YouTube video ID or URL" },
      { name: "limit", type: "int", default: 15, help: "Maximum comments" },
    ],
    columns: ["author", "likes", "time", "text"],
    run: async (ctx) => {
      const id = extractYoutubeVideoId(String(ctx.args.target ?? ""));
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.youtube.com/watch?v=${id}`, async (page) => {
        const res = await page.extract({
          waitForSelector: "ytd-comment-thread-renderer, #comments",
          waitTimeoutMs: 6000,
          rootSelector: "ytd-comment-thread-renderer",
          limit,
          fields: {
            author: { selector: "#author-text" },
            likes: { selector: "#vote-count-middle" },
            time: { selector: "#published-time-text" },
            text: { selector: "#content-text", maxLen: 300 },
          },
        });
        return res.rows;
      });
    },
  }),

  // --- dev.to (Public API) ---
  defineAdapter({
    site: "devto",
    name: "top",
    description: "Fetch top articles from dev.to by tag or time window (public API)",
    domain: "dev.to",
    strategy: "public",
    browser: false,
    args: [
      { name: "tag", type: "string", positional: true, default: "", help: "Optional tag (e.g., firefox, ai, webdev)" },
      { name: "top", type: "int", default: 7, help: "Top articles over N days" },
      { name: "limit", type: "int", default: 15, help: "Maximum articles" },
    ],
    columns: ["id", "title", "author", "reactions", "comments", "reading_min", "url"],
    run: async (ctx) => {
      const tag = String(ctx.args.tag ?? "").trim();
      const top = Number(ctx.args.top ?? 7);
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const qs = new URLSearchParams({ per_page: String(limit), top: String(top) });
      if (tag) qs.set("tag", tag);
      const res = await fetch(`https://dev.to/api/articles?${qs.toString()}`);
      if (!res.ok) throw new TabPipeError(`dev.to API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const items = (await res.json()) as Array<Record<string, unknown>>;
      return items.map((a) => ({
        id: Number(a.id ?? 0),
        title: String(a.title ?? ""),
        author: String(((a.user as Record<string, unknown> | undefined)?.username) ?? ""),
        reactions: Number(a.public_reactions_count ?? 0),
        comments: Number(a.comments_count ?? 0),
        reading_min: Number(a.reading_time_minutes ?? 0),
        url: String(a.url ?? ""),
      }));
    },
  }),

  defineAdapter({
    site: "devto",
    name: "article",
    description: "Read full Markdown body of a dev.to article by numeric ID",
    domain: "dev.to",
    strategy: "public",
    browser: false,
    args: [{ name: "id", type: "int", required: true, positional: true, help: "dev.to article ID" }],
    columns: ["id", "title", "author", "published_at", "url", "body_markdown"],
    pipeline: [
      { fetch: { url: "https://dev.to/api/articles/${{ args.id }}" } },
      {
        map: {
          id: "${{ item.id }}",
          title: "${{ item.title }}",
          author: "${{ item.user ? item.user.username : '' }}",
          published_at: "${{ item.published_at }}",
          url: "${{ item.url }}",
          body_markdown: "${{ slice(item.body_markdown ?? '', 0, 4000) }}",
        },
      },
    ],
  }),

  // --- Medium ---
  defineAdapter({
    site: "medium",
    name: "tag",
    description: "Fetch latest stories for a Medium topic tag via RSS feed",
    domain: "medium.com",
    strategy: "public",
    browser: false,
    args: [
      { name: "tag", type: "string", required: true, positional: true, help: "Topic slug (e.g., artificial-intelligence, seo)" },
      { name: "limit", type: "int", default: 15, help: "Maximum stories" },
    ],
    columns: ["rank", "title", "author", "published", "url"],
    run: async (ctx) => {
      const tag = encodeURIComponent(String(ctx.args.tag ?? "").trim());
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 30);
      const res = await fetch(`https://medium.com/feed/tag/${tag}`, {
        headers: { "User-Agent": "TabPipe/0.2.0 (+https://isot.si/tabpipe/)" },
      });
      if (!res.ok) throw new TabPipeError(`Medium RSS returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const items = parseRssItems(await res.text(), limit);
      return items.map((it, idx) => ({
        rank: idx + 1,
        title: it.title,
        author: it.creator,
        published: it.pubDate,
        url: it.link.split("?")[0] ?? it.link,
      }));
    },
  }),

  defineAdapter({
    site: "medium",
    name: "read",
    description: "Read a Medium article cleanly using your logged-in Firefox session",
    domain: "medium.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "url", type: "string", required: true, positional: true, help: "Medium article URL" }],
    columns: ["title", "author", "content", "url"],
    run: async (ctx) => {
      const targetUrl = String(ctx.args.url ?? "").trim();
      return ctx.withPage(targetUrl, async (page) => {
        const res = await page.extract({
          waitForSelector: "article",
          waitTimeoutMs: 5000,
          rootSelector: "article",
          limit: 1,
          fields: {
            title: { selector: "h1" },
            author: { selector: '[data-testid="authorName"], a[rel="author"]' },
            content: { selector: "article", maxLen: 6000 },
          },
        });
        return res.rows.map((r) => ({ ...r, url: res.url }));
      });
    },
  }),

  // --- Bluesky (AT Protocol Public API) ---
  defineAdapter({
    site: "bluesky",
    name: "feed",
    description: "Fetch public posts from a Bluesky handle (e.g., bsky.app) via AT Protocol API",
    domain: "bsky.app",
    strategy: "public",
    browser: false,
    args: [
      { name: "actor", type: "string", required: true, positional: true, help: "Bluesky handle (e.g., bsky.app)" },
      { name: "limit", type: "int", default: 15, help: "Maximum posts" },
    ],
    columns: ["author", "created_at", "likes", "reposts", "replies", "text", "url"],
    run: async (ctx) => {
      const actor = String(ctx.args.actor ?? "").replace(/^@/, "").trim();
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const res = await fetch(
        `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&limit=${limit}`,
      );
      if (!res.ok) throw new TabPipeError(`Bluesky API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const data = (await res.json()) as { feed?: Array<{ post?: Record<string, unknown> }> };
      return (data.feed ?? []).map((entry) => {
        const p = entry.post ?? {};
        const author = (p.author ?? {}) as Record<string, unknown>;
        const record = (p.record ?? {}) as Record<string, unknown>;
        const uri = String(p.uri ?? "");
        const rkey = uri.split("/").pop() ?? "";
        const handle = String(author.handle ?? actor);
        return {
          author: handle,
          created_at: String(record.createdAt ?? "").slice(0, 19),
          likes: Number(p.likeCount ?? 0),
          reposts: Number(p.repostCount ?? 0),
          replies: Number(p.replyCount ?? 0),
          text: String(record.text ?? "").replace(/\s+/g, " ").trim().slice(0, 280),
          url: rkey ? `https://bsky.app/profile/${handle}/post/${rkey}` : `https://bsky.app/profile/${handle}`,
        };
      });
    },
  }),

  // --- Pinterest ---
  defineAdapter({
    site: "pinterest",
    name: "search",
    description: "Search Pinterest visual pins & outbound URLs via logged-in Firefox session",
    domain: "www.pinterest.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Visual or design keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum pins" },
    ],
    columns: ["title", "image", "pin_url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.pinterest.com/search/pins/?q=${q}`, async (page) => {
        const res = await page.extract({
          waitForSelector: '[data-test-id="pin"], a[href*="/pin/"]',
          waitTimeoutMs: 5500,
          rootSelector: '[data-test-id="pin"], div:has(> a[href*="/pin/"])',
          limit,
          fields: {
            title: { selector: "img", attr: "alt", maxLen: 160 },
            image: { selector: "img", attr: "src" },
            pin_url: { selector: 'a[href*="/pin/"]', attr: "href" },
          },
        });
        return res.rows.filter((r) => r.pin_url);
      });
    },
  }),

  // --- Google Search Console (GSC) ---
  defineAdapter({
    site: "gsc",
    name: "queries",
    description: "Extract top search queries table from your logged-in Google Search Console tab",
    domain: "search.google.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "resource_id", type: "string", required: true, positional: true, help: "GSC property (e.g., sc-domain:goodesign.io or https://www.chinarailgrid.com/)" },
      { name: "limit", type: "int", default: 25, help: "Maximum query rows" },
    ],
    columns: ["query", "clicks", "impressions", "ctr", "position"],
    run: async (ctx) => {
      const resId = encodeURIComponent(String(ctx.args.resource_id ?? "").trim());
      const limit = Number(ctx.args.limit ?? 25);
      const url = `https://search.google.com/search-console/performance/search-analytics?resource_id=${resId}`;
      return ctx.withPage(url, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "accounts\\.google\\.com",
          },
          waitForSelector: "table tbody tr, [role='row']",
          waitTimeoutMs: 6500,
          rootSelector: "table tbody tr",
          limit,
          fields: {
            query: { selector: "td:nth-child(1)" },
            clicks: { selector: "td:nth-child(2)" },
            impressions: { selector: "td:nth-child(3)" },
            ctr: { selector: "td:nth-child(4)" },
            position: { selector: "td:nth-child(5)" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "Google Search Console", "https://search.google.com/search-console");
        return res.rows.filter((r) => r.query);
      });
    },
  }),
];
