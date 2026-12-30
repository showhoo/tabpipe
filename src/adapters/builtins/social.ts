import { defineAdapter, type AdapterSpec } from "../types.js";
import { assertNoAuthOrCaptchaGate } from "./github.js";

const X_TWEET_FIELDS = {
  author: { selector: '[data-testid="User-Name"]' },
  text: { selector: '[data-testid="tweetText"]', maxLen: 280 },
  time: { selector: "time", attr: "datetime" },
  replies: { selector: '[data-testid="reply"]' },
  reposts: { selector: '[data-testid="retweet"]' },
  likes: { selector: '[data-testid="like"]' },
  url: { selector: 'a[href*="/status/"]', attr: "href" },
};

export const SOCIAL_ADAPTERS: AdapterSpec[] = [
  // --- X / Twitter ---
  defineAdapter({
    site: "x",
    name: "timeline",
    description: "Read your logged-in X (Twitter) home timeline from Firefox",
    domain: "x.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "limit", type: "int", default: 15, help: "Maximum tweets" }],
    columns: ["author", "text", "time", "replies", "reposts", "likes", "url"],
    run: async (ctx) => {
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage("https://x.com/home", async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/i/flow/login|/login",
            loginSelector: 'input[autocomplete="username"]',
          },
          waitForSelector: 'article[data-testid="tweet"], input[autocomplete="username"]',
          waitTimeoutMs: 6000,
          rootSelector: 'article[data-testid="tweet"]',
          limit,
          fields: X_TWEET_FIELDS,
        });
        assertNoAuthOrCaptchaGate(res, "x.com", "https://x.com/i/flow/login");
        return res.rows;
      });
    },
  }),

  defineAdapter({
    site: "x",
    name: "search",
    description: "Search posts on X (Twitter) using your logged-in Firefox session",
    domain: "x.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Search query" },
      { name: "tab", type: "string", default: "top", help: "Search tab: top | live" },
      { name: "limit", type: "int", default: 15, help: "Maximum tweets" },
    ],
    columns: ["author", "text", "time", "replies", "reposts", "likes", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? ""));
      const f = ctx.args.tab === "live" ? "&f=live" : "";
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://x.com/search?q=${q}&src=typed_query${f}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/i/flow/login|/login",
            loginSelector: 'input[autocomplete="username"]',
          },
          waitForSelector: 'article[data-testid="tweet"], input[autocomplete="username"]',
          waitTimeoutMs: 6000,
          rootSelector: 'article[data-testid="tweet"]',
          limit,
          fields: X_TWEET_FIELDS,
        });
        assertNoAuthOrCaptchaGate(res, "x.com", "https://x.com/i/flow/login");
        return res.rows;
      });
    },
  }),

  defineAdapter({
    site: "x",
    name: "profile",
    description: "Read latest posts from an X (Twitter) handle (@username)",
    domain: "x.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "handle", type: "string", required: true, positional: true, help: "Handle without @ (e.g., mozilla)" },
      { name: "limit", type: "int", default: 10, help: "Maximum tweets" },
    ],
    columns: ["author", "text", "time", "replies", "reposts", "likes", "url"],
    run: async (ctx) => {
      const handle = String(ctx.args.handle ?? "").replace(/^@/, "").trim();
      const limit = Number(ctx.args.limit ?? 10);
      return ctx.withPage(`https://x.com/${encodeURIComponent(handle)}`, async (page) => {
        const res = await page.extract({
          authCheck: { loginUrlPattern: "/i/flow/login|/login" },
          waitForSelector: 'article[data-testid="tweet"]',
          waitTimeoutMs: 6000,
          rootSelector: 'article[data-testid="tweet"]',
          limit,
          fields: X_TWEET_FIELDS,
        });
        assertNoAuthOrCaptchaGate(res, "x.com", "https://x.com/i/flow/login");
        return res.rows;
      });
    },
  }),

  // --- 小红书 (Xiaohongshu / RedNote) ---
  defineAdapter({
    site: "xiaohongshu",
    name: "feed",
    description: "Read Xiaohongshu explore feed from your logged-in Firefox session (小红书发现流)",
    domain: "www.xiaohongshu.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "limit", type: "int", default: 15, help: "Maximum notes" }],
    columns: ["title", "author", "likes", "url"],
    run: async (ctx) => {
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage("https://www.xiaohongshu.com/explore", async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/login",
            loginSelector: ".login-container, .reds-modal-open .login-modal",
            captchaSelector: ".red-captcha, [class*='captcha']",
          },
          waitForSelector: "section.note-item, .login-container",
          waitTimeoutMs: 5000,
          rootSelector: "section.note-item",
          limit,
          fields: {
            title: { selector: "a.title, .footer .title span" },
            author: { selector: ".author-wrapper .name, .name" },
            likes: { selector: ".like-wrapper .count, .count" },
            url: { selector: "a.cover, a[href*='/explore/']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "xiaohongshu.com", "https://www.xiaohongshu.com");
        return res.rows;
      });
    },
  }),

  defineAdapter({
    site: "xiaohongshu",
    name: "search",
    description: "Search Xiaohongshu notes from your logged-in Firefox session (小红书搜索)",
    domain: "www.xiaohongshu.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Search keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum notes" },
    ],
    columns: ["title", "author", "likes", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.xiaohongshu.com/search_result?keyword=${kw}&source=web_explore_feed`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/login",
            loginSelector: ".login-container",
            captchaSelector: ".red-captcha, [class*='captcha']",
          },
          waitForSelector: "section.note-item, .login-container",
          waitTimeoutMs: 5500,
          rootSelector: "section.note-item",
          limit,
          fields: {
            title: { selector: "a.title, .footer .title span" },
            author: { selector: ".author-wrapper .name, .name" },
            likes: { selector: ".like-wrapper .count, .count" },
            url: { selector: "a.cover, a[href*='/search_result/'], a[href*='/explore/']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "xiaohongshu.com", "https://www.xiaohongshu.com");
        return res.rows;
      });
    },
  }),

  // --- 知乎 (Zhihu) ---
  defineAdapter({
    site: "zhihu",
    name: "hot",
    description: "Read Zhihu Hot List from your logged-in Firefox session (知乎热榜)",
    domain: "www.zhihu.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "limit", type: "int", default: 20, help: "Maximum hot topics" }],
    columns: ["rank", "title", "heat", "url"],
    run: async (ctx) => {
      const limit = Number(ctx.args.limit ?? 20);
      return ctx.withPage("https://www.zhihu.com/hot", async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/signin",
            loginSelector: ".SignFlow, .signFlowModal",
            captchaSelector: ".Unhuman, [class*='Captcha']",
          },
          waitForSelector: "section.HotItem, .HotList-list section, .SignFlow",
          waitTimeoutMs: 5000,
          rootSelector: "section.HotItem",
          limit,
          fields: {
            rank: { selector: ".HotItem-rank" },
            title: { selector: ".HotItem-title, h2" },
            heat: { selector: ".HotItem-metrics" },
            url: { selector: "a.HotItem-content, a[href*='/question/']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "zhihu.com", "https://www.zhihu.com/signin");
        return res.rows;
      });
    },
  }),

  defineAdapter({
    site: "zhihu",
    name: "search",
    description: "Search Zhihu Q&A and articles from your logged-in Firefox session (知乎搜索)",
    domain: "www.zhihu.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Search query" },
      { name: "limit", type: "int", default: 15, help: "Maximum results" },
    ],
    columns: ["title", "excerpt", "votes", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.zhihu.com/search?type=content&q=${q}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/signin",
            loginSelector: ".SignFlow",
            captchaSelector: ".Unhuman",
          },
          waitForSelector: ".SearchResult-Card, .List-item, .SignFlow",
          waitTimeoutMs: 5000,
          rootSelector: ".SearchResult-Card, .List-item",
          limit,
          fields: {
            title: { selector: "h2.ContentItem-title, [data-za-detail-view-element_name='Title']" },
            excerpt: { selector: ".RichContent-inner", maxLen: 220 },
            votes: { selector: ".VoteButton--up" },
            url: { selector: "h2.ContentItem-title a, a[href*='/question/'], a[href*='zhuanlan.zhihu.com']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "zhihu.com", "https://www.zhihu.com/signin");
        return res.rows.filter((r) => r.title);
      });
    },
  }),

  // --- YouTube ---
  defineAdapter({
    site: "youtube",
    name: "search",
    description: "Search YouTube videos via Firefox session",
    domain: "www.youtube.com",
    strategy: "auto",
    browser: true,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Search query" },
      { name: "limit", type: "int", default: 15, help: "Maximum videos" },
    ],
    columns: ["title", "channel", "meta", "duration", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.youtube.com/results?search_query=${q}`, async (page) => {
        const res = await page.extract({
          waitForSelector: "ytd-video-renderer",
          waitTimeoutMs: 5500,
          rootSelector: "ytd-video-renderer",
          limit,
          fields: {
            title: { selector: "#video-title" },
            channel: { selector: "ytd-channel-name #text, #channel-info #text" },
            meta: { selector: "#metadata-line", multiple: true },
            duration: { selector: "ytd-thumbnail-overlay-time-status-renderer #text, badge-shape" },
            url: { selector: "a#video-title", attr: "href" },
          },
        });
        return res.rows;
      });
    },
  }),
];
