import { AuthRequiredError, TabPipeError } from "../../shared/errors.js";
import { fetchWithTimeout } from "../../shared/http.js";
import { defineAdapter, type AdapterSpec } from "../types.js";
import { assertNoAuthOrCaptchaGate } from "./github.js";

const BILI_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0",
  Referer: "https://www.bilibili.com/",
  Accept: "application/json",
};

export const BILIBILI_ADAPTERS: AdapterSpec[] = [
  defineAdapter({
    site: "bilibili",
    name: "hot",
    description: "Fetch Bilibili popular videos (B站综合热门榜)",
    domain: "www.bilibili.com",
    strategy: "public",
    browser: false,
    args: [{ name: "limit", type: "int", default: 15, help: "Number of videos (1-50)" }],
    columns: ["rank", "bvid", "title", "up", "views", "danmaku", "likes", "url"],
    run: async (ctx) => {
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const res = await fetchWithTimeout(`https://api.bilibili.com/x/web-interface/popular?ps=${limit}&pn=1`, { headers: BILI_HEADERS });
      const payload = (await res.json()) as { code?: number; message?: string; data?: { list?: Array<Record<string, unknown>> } };
      if (payload.code !== 0) {
        throw new TabPipeError(`Bilibili API error (${payload.code}): ${payload.message ?? "unknown"}`, {
          code: "EXECUTION_ERROR",
        });
      }
      return (payload.data?.list ?? []).slice(0, limit).map((v, idx) => {
        const owner = (v.owner ?? {}) as Record<string, unknown>;
        const stat = (v.stat ?? {}) as Record<string, unknown>;
        const bvid = String(v.bvid ?? "");
        return {
          rank: idx + 1,
          bvid,
          title: String(v.title ?? ""),
          up: String(owner.name ?? ""),
          views: Number(stat.view ?? 0),
          danmaku: Number(stat.danmaku ?? 0),
          likes: Number(stat.like ?? 0),
          url: `https://www.bilibili.com/video/${bvid}`,
        };
      });
    },
  }),

  defineAdapter({
    site: "bilibili",
    name: "video",
    description: "Inspect Bilibili video details & engagement stats by BV ID",
    domain: "www.bilibili.com",
    strategy: "public",
    browser: false,
    args: [{ name: "bvid", type: "string", required: true, positional: true, help: "Video BV ID (e.g., BV1xx411c7mD)" }],
    columns: ["bvid", "title", "up", "views", "likes", "coins", "favorites", "shares", "replies", "url"],
    run: async (ctx) => {
      const bvid = String(ctx.args.bvid ?? "").trim();
      const res = await fetchWithTimeout(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, { headers: BILI_HEADERS });
      const payload = (await res.json()) as { code?: number; message?: string; data?: Record<string, unknown> };
      if (payload.code !== 0 || !payload.data) {
        throw new TabPipeError(`Bilibili video lookup failed (${payload.code}): ${payload.message ?? "not found"}`, {
          code: "EXECUTION_ERROR",
        });
      }
      const v = payload.data;
      const owner = (v.owner ?? {}) as Record<string, unknown>;
      const stat = (v.stat ?? {}) as Record<string, unknown>;
      return [
        {
          bvid: String(v.bvid ?? bvid),
          title: String(v.title ?? ""),
          up: String(owner.name ?? ""),
          views: Number(stat.view ?? 0),
          likes: Number(stat.like ?? 0),
          coins: Number(stat.coin ?? 0),
          favorites: Number(stat.favorite ?? 0),
          shares: Number(stat.share ?? 0),
          replies: Number(stat.reply ?? 0),
          url: `https://www.bilibili.com/video/${String(v.bvid ?? bvid)}`,
        },
      ];
    },
  }),

  defineAdapter({
    site: "bilibili",
    name: "search",
    description: "Search Bilibili videos via logged-in Firefox session (绕过未登录 WBI 风控)",
    domain: "search.bilibili.com",
    strategy: "auto",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Search keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum videos" },
    ],
    columns: ["title", "up", "views", "duration", "url"],
    run: async (ctx) => {
      const kw = String(ctx.args.keyword ?? "").trim();
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 40);
      const searchUrl = `https://search.bilibili.com/all?keyword=${encodeURIComponent(kw)}`;
      return ctx.withPage(searchUrl, async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: ".geetest_panel_box, .v-voucher",
          },
          waitForSelector: ".bili-video-card, .video-list-item",
          waitTimeoutMs: 5000,
          rootSelector: ".bili-video-card",
          limit,
          fields: {
            title: { selector: ".bili-video-card__info--tit" },
            up: { selector: ".bili-video-card__info--author" },
            views: { selector: ".bili-video-card__stats--item" },
            duration: { selector: ".bili-video-card__stats__duration" },
            url: { selector: "a[href*='/video/']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "bilibili.com", "https://passport.bilibili.com/login");
        if (res.rows.length === 0) {
          throw new AuthRequiredError("bilibili.com", "Open https://www.bilibili.com in Firefox (ensure page loads normally without verification), then re-run.");
        }
        return res.rows;
      });
    },
  }),
];
