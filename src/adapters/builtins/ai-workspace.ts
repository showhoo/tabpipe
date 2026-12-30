import { TabPipeError } from "../../shared/errors.js";
import type { DomExtractResult, DomExtractSpec } from "../../shared/protocol.js";
import { defineAdapter, type AdapterContext, type AdapterSpec } from "../types.js";
import { assertNoAuthOrCaptchaGate } from "./github.js";

async function extractFromUrlOrActiveTab(
  ctx: AdapterContext,
  urlArg: unknown,
  siteName: string,
  loginUrl: string,
  spec: DomExtractSpec,
): Promise<DomExtractResult> {
  const url = typeof urlArg === "string" ? urlArg.trim() : "";
  if (url) {
    return ctx.withPage(url, async (page) => {
      const res = await page.extract(spec);
      assertNoAuthOrCaptchaGate(res, siteName, loginUrl);
      return res;
    });
  }
  const res = (await ctx.client.browser<DomExtractResult>("extract", { spec }, ctx.engine)).data;
  assertNoAuthOrCaptchaGate(res, siteName, loginUrl);
  return res;
}

/**
 * AI Workspaces (Chat Exporters), Chinese Social/Content & PKM Knowledge Adapters:
 *   - chatgpt (ChatGPT 对话无损导出 & 历史列表)
 *   - claude (Claude 对话无损导出)
 *   - gemini (Google Gemini 对话无损导出)
 *   - deepseek (DeepSeek 对话与思考链导出)
 *   - kimi (Kimi 对话导出)
 *   - weixin (微信公众号文章干净抽提 & 搜狗微信检索)
 *   - douyin (抖音热榜 & 登录态视频检索)
 *   - weibo (微博实时热搜榜 & 话题检索)
 *   - feishu (飞书云文档 & 飞书妙记会议逐字稿抽提)
 *   - weread (微信读书公开书目检索 & 个人书架)
 *   - juejin (稀土掘金技术热榜)
 */
export const AI_AND_KNOWLEDGE_ADAPTERS: AdapterSpec[] = [
  // --- ChatGPT Conversation Exporter ---
  defineAdapter({
    site: "chatgpt",
    name: "export",
    description: "Export multi-turn conversation from active or specified ChatGPT tab (ChatGPT 对话导出)",
    domain: "chatgpt.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, default: "", help: "Optional chatgpt.com/c/... URL (defaults to active Firefox tab)" },
      { name: "limit", type: "int", default: 200, help: "Maximum turns" },
    ],
    columns: ["turn", "role", "content"],
    run: async (ctx) => {
      const res = await extractFromUrlOrActiveTab(
        ctx,
        ctx.args.url,
        "chatgpt.com",
        "https://chatgpt.com/auth/login",
        {
          authCheck: { loginUrlPattern: "/auth/login" },
          waitForSelector: "[data-message-author-role]",
          waitTimeoutMs: 5000,
          rootSelector: "[data-message-author-role]",
          limit: Number(ctx.args.limit ?? 200),
          fields: {
            role: { attr: "data-message-author-role" },
            content: { selector: ".markdown, .whitespace-pre-wrap", maxLen: 12000 },
          },
        },
      );
      return res.rows
        .filter((r) => r.content)
        .map((r, i) => ({
          turn: i + 1,
          role: r.role || (i % 2 === 0 ? "user" : "assistant"),
          content: r.content ?? "",
        }));
    },
  }),

  defineAdapter({
    site: "chatgpt",
    name: "conversations",
    description: "List recent ChatGPT sidebar conversation titles & links from Firefox",
    domain: "chatgpt.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "limit", type: "int", default: 25, help: "Maximum conversations" }],
    columns: ["title", "url"],
    run: async (ctx) => {
      return ctx.withPage("https://chatgpt.com/", async (page) => {
        const res = await page.extract({
          authCheck: { loginUrlPattern: "/auth/login" },
          waitForSelector: 'nav a[href*="/c/"]',
          waitTimeoutMs: 5500,
          rootSelector: 'nav a[href*="/c/"]',
          limit: Number(ctx.args.limit ?? 25),
          fields: {
            title: {},
            url: { attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "chatgpt.com", "https://chatgpt.com/auth/login");
        return res.rows;
      });
    },
  }),

  // --- Claude Conversation Exporter ---
  defineAdapter({
    site: "claude",
    name: "export",
    description: "Export multi-turn conversation from active or specified Claude.ai tab (Claude 对话导出)",
    domain: "claude.ai",
    strategy: "extension",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, default: "", help: "Optional claude.ai/chat/... URL (defaults to active tab)" },
      { name: "limit", type: "int", default: 200, help: "Maximum turns" },
    ],
    columns: ["turn", "role", "content"],
    run: async (ctx) => {
      const res = await extractFromUrlOrActiveTab(
        ctx,
        ctx.args.url,
        "claude.ai",
        "https://claude.ai/login",
        {
          authCheck: { loginUrlPattern: "/login" },
          waitForSelector: '[data-testid="user-message"], .font-claude-message, [data-is-streaming]',
          waitTimeoutMs: 5000,
          rootSelector: '[data-testid="user-message"], .font-claude-message, .font-claude-response',
          limit: Number(ctx.args.limit ?? 200),
          fields: {
            test_id: { attr: "data-testid" },
            content: { maxLen: 12000 },
          },
        },
      );
      return res.rows
        .filter((r) => r.content)
        .map((r, i) => ({
          turn: i + 1,
          role: r.test_id === "user-message" ? "user" : "assistant",
          content: r.content ?? "",
        }));
    },
  }),

  // --- Google Gemini Conversation Exporter ---
  defineAdapter({
    site: "gemini",
    name: "export",
    description: "Export multi-turn conversation from active or specified Gemini tab (Gemini 对话导出)",
    domain: "gemini.google.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, default: "", help: "Optional gemini.google.com/app/... URL (defaults to active tab)" },
      { name: "limit", type: "int", default: 200, help: "Maximum turns" },
    ],
    columns: ["turn", "role", "content"],
    run: async (ctx) => {
      const res = await extractFromUrlOrActiveTab(
        ctx,
        ctx.args.url,
        "gemini.google.com",
        "https://accounts.google.com",
        {
          authCheck: { loginUrlPattern: "accounts\\.google\\.com" },
          waitForSelector: "user-query, model-response",
          waitTimeoutMs: 5000,
          rootSelector: "user-query, model-response",
          limit: Number(ctx.args.limit ?? 200),
          fields: {
            user_text: { selector: ".query-text" },
            content: { maxLen: 12000 },
          },
        },
      );
      return res.rows
        .filter((r) => r.content)
        .map((r, i) => ({
          turn: i + 1,
          role: r.user_text ? "user" : i % 2 === 0 ? "user" : "assistant",
          content: r.content ?? "",
        }));
    },
  }),

  // --- DeepSeek Conversation Exporter ---
  defineAdapter({
    site: "deepseek",
    name: "export",
    description: "Export multi-turn chat & reasoning from active or specified chat.deepseek.com tab",
    domain: "chat.deepseek.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, default: "", help: "Optional chat.deepseek.com URL (defaults to active tab)" },
      { name: "limit", type: "int", default: 200, help: "Maximum messages" },
    ],
    columns: ["turn", "role", "content"],
    run: async (ctx) => {
      const res = await extractFromUrlOrActiveTab(
        ctx,
        ctx.args.url,
        "chat.deepseek.com",
        "https://chat.deepseek.com/sign_in",
        {
          authCheck: { loginUrlPattern: "/sign_in" },
          waitForSelector: ".ds-markdown, [class*='fbb737a4']",
          waitTimeoutMs: 5000,
          rootSelector: ".ds-markdown, [class*='fbb737a4'], [class*='message'] > div",
          limit: Number(ctx.args.limit ?? 200),
          fields: {
            cls: { attr: "class" },
            content: { maxLen: 12000 },
          },
        },
      );
      return res.rows
        .filter((r) => r.content)
        .map((r, i) => ({
          turn: i + 1,
          role: (r.cls || "").includes("ds-markdown") ? "assistant" : i % 2 === 0 ? "user" : "assistant",
          content: r.content ?? "",
        }));
    },
  }),

  // --- Kimi Conversation Exporter ---
  defineAdapter({
    site: "kimi",
    name: "export",
    description: "Export multi-turn conversation from active or specified Kimi tab (Kimi 对话导出)",
    domain: "www.kimi.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, default: "", help: "Optional kimi.com/chat/... URL (defaults to active tab)" },
      { name: "limit", type: "int", default: 200, help: "Maximum messages" },
    ],
    columns: ["turn", "role", "content"],
    run: async (ctx) => {
      const res = await extractFromUrlOrActiveTab(
        ctx,
        ctx.args.url,
        "kimi.com",
        "https://www.kimi.com",
        {
          waitForSelector: ".markdown, [class*='chat-content-item'], [class*='segment-content']",
          waitTimeoutMs: 5000,
          rootSelector: "[class*='chat-content-item'], .markdown",
          limit: Number(ctx.args.limit ?? 200),
          fields: {
            cls: { attr: "class" },
            content: { maxLen: 12000 },
          },
        },
      );
      return res.rows
        .filter((r) => r.content)
        .map((r, i) => ({
          turn: i + 1,
          role: (r.cls || "").includes("user") ? "user" : (r.cls || "").includes("assistant") ? "assistant" : i % 2 === 0 ? "user" : "assistant",
          content: r.content ?? "",
        }));
    },
  }),

  // --- 微信公众号 (mp.weixin.qq.com & Sogou Weixin) ---
  defineAdapter({
    site: "weixin",
    name: "read",
    description: "Extract clean title, Official Account name, date & body from a WeChat Official Account article (微信公众号文章提取)",
    domain: "mp.weixin.qq.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "url", type: "string", required: true, positional: true, help: "https://mp.weixin.qq.com/s/... URL" }],
    columns: ["title", "account", "publish_time", "content", "url"],
    run: async (ctx) => {
      const targetUrl = String(ctx.args.url ?? "").trim();
      return ctx.withPage(targetUrl, async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: "#verify_result, .weui-msg__title",
          },
          waitForSelector: "#activity-name, #js_content, .weui-msg__title",
          waitTimeoutMs: 5500,
          rootSelector: "#img-content, #page-content, body",
          limit: 1,
          fields: {
            title: { selector: "#activity-name, h1.rich_media_title" },
            account: { selector: "#js_name, .rich_media_meta_nickname" },
            publish_time: { selector: "#publish_time" },
            content: { selector: "#js_content", maxLen: 10000 },
          },
        });
        assertNoAuthOrCaptchaGate(res, "mp.weixin.qq.com", targetUrl);
        return res.rows.map((r) => ({ ...r, url: res.url }));
      });
    },
  }),

  defineAdapter({
    site: "weixin",
    name: "search",
    description: "Search WeChat Official Account articles via Sogou Weixin in Firefox (微信公众号文章搜索)",
    domain: "weixin.sogou.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Article search keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum articles" },
    ],
    columns: ["title", "account", "summary", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      const url = `https://weixin.sogou.com/weixin?type=2&query=${kw}`;
      return ctx.withPage(url, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/antispider/",
            captchaSelector: "#seccodeImage, .p404",
          },
          waitForSelector: "ul.news-list li, #seccodeImage",
          waitTimeoutMs: 5000,
          rootSelector: "ul.news-list li",
          limit,
          fields: {
            title: { selector: "h3 a" },
            account: { selector: ".s-p a.account, .all-time-y2" },
            summary: { selector: "p.txt-info", maxLen: 220 },
            url: { selector: "h3 a", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "weixin.sogou.com", url);
        return res.rows.filter((r) => r.title);
      });
    },
  }),

  // --- 抖音 (Douyin Web) ---
  defineAdapter({
    site: "douyin",
    name: "hot",
    description: "Fetch Douyin real-time trending board via Firefox session (抖音实时热榜)",
    domain: "www.douyin.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "limit", type: "int", default: 20, help: "Maximum hot topics" }],
    columns: ["rank", "title", "hot_value", "url"],
    run: async (ctx) => {
      const limit = Number(ctx.args.limit ?? 20);
      return ctx.withPage("https://www.douyin.com/hot", async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: "#captcha_container, .secsdk-captcha-drag-icon",
          },
          waitForSelector: 'a[href*="/hot/"], ul li',
          waitTimeoutMs: 6000,
          rootSelector: 'li:has(a[href*="/hot/"])',
          limit,
          fields: {
            rank: { selector: "span:first-child" },
            title: { selector: 'a[href*="/hot/"]' },
            hot_value: { selector: "span:last-child" },
            url: { selector: 'a[href*="/hot/"]', attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "douyin.com", "https://www.douyin.com");
        return res.rows.filter((r) => r.title);
      });
    },
  }),

  defineAdapter({
    site: "douyin",
    name: "search",
    description: "Search Douyin videos via logged-in Firefox session (抖音视频搜索)",
    domain: "www.douyin.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Search keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum videos" },
    ],
    columns: ["author", "title", "likes", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.douyin.com/search/${kw}?type=video`, async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: "#captcha_container, .secsdk-captcha-drag-icon",
            loginSelector: "#douyin-login-new-id",
          },
          waitForSelector: 'a[href*="/video/"], #captcha_container',
          waitTimeoutMs: 6000,
          rootSelector: 'li:has(a[href*="/video/"]), div:has(> a[href*="/video/"])',
          limit,
          fields: {
            author: { selector: 'span[class*="author"], a[href*="/user/"]' },
            title: { selector: 'a[href*="/video/"]', maxLen: 180 },
            likes: { selector: 'span[class*="like"], span[class*="count"]' },
            url: { selector: 'a[href*="/video/"]', attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "douyin.com", "https://www.douyin.com");
        return res.rows.filter((r) => r.url || r.title);
      });
    },
  }),

  // --- 微博 (Weibo Hot Search & Search) ---
  defineAdapter({
    site: "weibo",
    name: "hot",
    description: "Fetch Weibo real-time Hot Search ranking (微博实时热搜榜)",
    domain: "weibo.com",
    strategy: "public",
    browser: false,
    args: [{ name: "limit", type: "int", default: 25, help: "Maximum hot topics (1-50)" }],
    columns: ["rank", "word", "category", "raw_hot", "url"],
    run: async (ctx) => {
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 25), 1), 50);
      const res = await fetch("https://weibo.com/ajax/side/hotSearch", {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0",
          Accept: "application/json",
          Referer: "https://weibo.com/",
        },
      });
      if (!res.ok) throw new TabPipeError(`Weibo hotSearch API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const data = (await res.json()) as { data?: { realtime?: Array<Record<string, unknown>> } };
      return (data.data?.realtime ?? []).slice(0, limit).map((it, idx) => {
        const word = String(it.word ?? "");
        return {
          rank: idx + 1,
          word,
          category: String(it.category ?? ""),
          raw_hot: Number(it.num ?? it.raw_hot ?? 0),
          url: `https://s.weibo.com/weibo?q=${encodeURIComponent(`#${word}#`)}`,
        };
      });
    },
  }),

  defineAdapter({
    site: "weibo",
    name: "search",
    description: "Search Weibo posts via logged-in Firefox session (微博话题/关键词检索)",
    domain: "s.weibo.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Search keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum posts" },
    ],
    columns: ["author", "time", "reposts", "comments", "likes", "text"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://s.weibo.com/weibo?q=${kw}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "passport\\.weibo\\.com|/login\\.php",
          },
          waitForSelector: 'div.card-wrap[action-type="feed_list_item"]',
          waitTimeoutMs: 5500,
          rootSelector: 'div.card-wrap[action-type="feed_list_item"]',
          limit,
          fields: {
            author: { selector: "a.name" },
            time: { selector: "div.from a:first-child" },
            reposts: { selector: "div.card-act li:nth-child(1)" },
            comments: { selector: "div.card-act li:nth-child(2)" },
            likes: { selector: "div.card-act li:nth-child(3)" },
            text: { selector: 'p.txt[node-type="feed_list_content"]', maxLen: 300 },
          },
        });
        assertNoAuthOrCaptchaGate(res, "weibo.com", "https://weibo.com/login.php");
        return res.rows.filter((r) => r.text);
      });
    },
  }),

  // --- 飞书云文档 & 妙记 (Feishu / Lark) ---
  defineAdapter({
    site: "feishu",
    name: "doc",
    description: "Extract document title & text blocks from active or specified Feishu/Lark Doc or Wiki tab (飞书文档提取)",
    domain: "feishu.cn",
    strategy: "extension",
    browser: true,
    args: [{ name: "url", type: "string", positional: true, default: "", help: "Optional *.feishu.cn/docx/... URL (defaults to active tab)" }],
    columns: ["title", "content", "url"],
    run: async (ctx) => {
      const res = await extractFromUrlOrActiveTab(
        ctx,
        ctx.args.url,
        "feishu.cn",
        "https://accounts.feishu.cn",
        {
          authCheck: { loginUrlPattern: "accounts\\.feishu\\.cn|accounts\\.larksuite\\.com|/login" },
          waitForSelector: ".page-main, .render-unit-wrapper, [data-record-id], article",
          waitTimeoutMs: 6000,
          rootSelector: "body",
          limit: 1,
          fields: {
            title: { selector: ".page-block-header, h1, title" },
            content: { selector: ".page-main, .doc-content, main, body", maxLen: 12000 },
          },
        },
      );
      return res.rows.map((r) => ({ ...r, url: res.url }));
    },
  }),

  defineAdapter({
    site: "feishu",
    name: "minutes",
    description: "Extract speaker-timestamped meeting transcript from a logged-in Feishu Minutes tab (飞书妙记转写导出)",
    domain: "feishu.cn",
    strategy: "extension",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, default: "", help: "Optional *.feishu.cn/minutes/... URL (defaults to active tab)" },
      { name: "limit", type: "int", default: 300, help: "Maximum transcript paragraphs" },
    ],
    columns: ["speaker", "timestamp", "text"],
    run: async (ctx) => {
      const res = await extractFromUrlOrActiveTab(
        ctx,
        ctx.args.url,
        "feishu.cn",
        "https://accounts.feishu.cn",
        {
          authCheck: { loginUrlPattern: "accounts\\.feishu\\.cn|accounts\\.larksuite\\.com" },
          waitForSelector: "[class*='paragraph-item'], [class*='transcript-item']",
          waitTimeoutMs: 6000,
          rootSelector: "[class*='paragraph-item'], [class*='transcript-item']",
          limit: Number(ctx.args.limit ?? 300),
          fields: {
            speaker: { selector: "[class*='speaker-name'], [class*='user-name']" },
            timestamp: { selector: "[class*='time']" },
            text: { selector: "[class*='paragraph-text'], [class*='content']", maxLen: 1000 },
          },
        },
      );
      return res.rows.filter((r) => r.text);
    },
  }),

  // --- 微信读书 (WeRead) ---
  defineAdapter({
    site: "weread",
    name: "search",
    description: "Search books on WeRead via public web search API (微信读书搜书)",
    domain: "weread.qq.com",
    strategy: "public",
    browser: false,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Book title or author" },
      { name: "limit", type: "int", default: 15, help: "Maximum books" },
    ],
    columns: ["book_id", "title", "author", "category", "reading_count", "info"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 30);
      const res = await fetch(`https://weread.qq.com/web/search/global?keyword=${kw}&maxIdx=0&count=${limit}`, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0" },
      });
      if (!res.ok) throw new TabPipeError(`WeRead API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const data = (await res.json()) as { books?: Array<{ bookInfo?: Record<string, unknown>; readingCount?: number }> };
      return (data.books ?? []).slice(0, limit).map((b) => {
        const info = b.bookInfo ?? {};
        return {
          book_id: String(info.bookId ?? ""),
          title: String(info.title ?? ""),
          author: String(info.author ?? ""),
          category: String(info.category ?? ""),
          reading_count: Number(b.readingCount ?? 0),
          info: String(info.intro ?? "").replace(/\s+/g, " ").trim().slice(0, 140),
        };
      });
    },
  }),

  defineAdapter({
    site: "weread",
    name: "shelf",
    description: "Read personal WeRead bookshelf from your logged-in Firefox session (微信读书个人书架)",
    domain: "weread.qq.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "limit", type: "int", default: 30, help: "Maximum books" }],
    columns: ["title", "author", "url"],
    run: async (ctx) => {
      return ctx.withPage("https://weread.qq.com/web/shelf", async (page) => {
        const res = await page.extract({
          authCheck: { loginSelector: ".navBar_link_Login, .wr_login_modal" },
          waitForSelector: ".shelfBook, .navBar_link_Login",
          waitTimeoutMs: 5000,
          rootSelector: ".shelfBook, a[href*='/web/reader/']",
          limit: Number(ctx.args.limit ?? 30),
          fields: {
            title: { selector: ".title" },
            author: { selector: ".author" },
            url: { attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "weread.qq.com", "https://weread.qq.com");
        return res.rows.filter((r) => r.title);
      });
    },
  }),

  // --- 稀土掘金 (Juejin Public API) ---
  defineAdapter({
    site: "juejin",
    name: "hot",
    description: "Fetch Juejin popular Chinese developer articles via public API (稀土掘金热榜)",
    domain: "juejin.cn",
    strategy: "public",
    browser: false,
    args: [{ name: "limit", type: "int", default: 15, help: "Maximum articles" }],
    columns: ["rank", "title", "author", "views", "diggs", "comments", "url"],
    run: async (ctx) => {
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 50);
      const res = await fetch("https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot", {
        headers: { "User-Agent": "TabPipe/0.2.0 (+https://isot.si/tabpipe/)" },
      });
      if (!res.ok) throw new TabPipeError(`Juejin API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const payload = (await res.json()) as {
        data?: Array<{
          content?: Record<string, unknown>;
          author?: Record<string, unknown>;
          content_counter?: Record<string, unknown>;
        }>;
      };
      return (payload.data ?? []).slice(0, limit).map((row, idx) => {
        const c = row.content ?? {};
        const a = row.author ?? {};
        const cnt = row.content_counter ?? {};
        const id = String(c.content_id ?? "");
        return {
          rank: idx + 1,
          title: String(c.title ?? ""),
          author: String(a.name ?? ""),
          views: Number(cnt.view ?? 0),
          diggs: Number(cnt.like ?? 0),
          comments: Number(cnt.comment_count ?? 0),
          url: `https://juejin.cn/post/${id}`,
        };
      });
    },
  }),
];
