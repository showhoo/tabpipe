import { TabPipeError } from "../../shared/errors.js";
import { defineAdapter, type AdapterSpec } from "../types.js";
import { assertNoAuthOrCaptchaGate } from "./github.js";

export const COMMERCE_AND_RESEARCH_ADAPTERS: AdapterSpec[] = [
  // --- 1688 (阿里 1688 工业与跨境供应链寻源) ---
  defineAdapter({
    site: "1688",
    name: "search",
    description: "Search 1688.com suppliers & industrial offers via logged-in Firefox session (1688 货源检索)",
    domain: "s.1688.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Product or specification keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum offers" },
    ],
    columns: ["title", "price", "sales_or_moq", "supplier", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      const url = `https://s.1688.com/selloffer/offer_search.htm?keywords=${kw}`;
      return ctx.withPage(url, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "login\\.1688\\.com|passport\\.1688\\.com|login\\.taobao\\.com",
            loginSelector: "#fm-login-id, .login-box",
            captchaSelector: "#nc_1_n1z, .baxia-dialog, #baxia-punish",
          },
          waitForSelector: ".search-offer-wrapper, .sm-offer-item, [class*='offer-item'], #fm-login-id, .baxia-dialog",
          waitTimeoutMs: 6000,
          rootSelector: ".search-offer-wrapper, .sm-offer-item, .space-offer-card-box",
          limit,
          fields: {
            title: { selector: ".title-text, .mojar-element-title, a[title]" },
            price: { selector: ".price-item, .mojar-element-price, [class*='price']" },
            sales_or_moq: { selector: ".sale-quantity, .desc-text, [class*='sale']" },
            supplier: { selector: ".company-name, .mojar-element-company a, a[href*='1688.com/page/creditdetail']" },
            url: { selector: "a[href*='detail.1688.com/offer/']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "1688.com", "https://login.1688.com");
        return res.rows.filter((r) => r.title || r.url);
      });
    },
  }),

  defineAdapter({
    site: "1688",
    name: "offer",
    description: "Inspect a 1688.com product detail page (price tiers, supplier, specs preview)",
    domain: "detail.1688.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "url", type: "string", required: true, positional: true, help: "1688 offer URL (https://detail.1688.com/offer/...)" }],
    columns: ["title", "price", "supplier", "specs_preview", "url"],
    run: async (ctx) => {
      const targetUrl = String(ctx.args.url ?? "").trim();
      return ctx.withPage(targetUrl, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "login\\.1688\\.com|passport\\.1688\\.com|login\\.taobao\\.com",
            captchaSelector: "#nc_1_n1z, .baxia-dialog, #baxia-punish",
          },
          waitForSelector: "h1, .title-text, .baxia-dialog",
          waitTimeoutMs: 5500,
          rootSelector: "body",
          limit: 1,
          fields: {
            title: { selector: "h1, .title-text" },
            price: { selector: ".price-text, .step-price-wrapper, [class*='price-box']", maxLen: 120 },
            supplier: { selector: ".company-name, [class*='companyName'], a[href*='creditdetail']" },
            specs_preview: { selector: ".offer-attr-list, #mod-detail-attributes, table", maxLen: 400 },
          },
        });
        assertNoAuthOrCaptchaGate(res, "1688.com", "https://login.1688.com");
        return res.rows.map((r) => ({ ...r, url: res.url }));
      });
    },
  }),

  // --- arXiv (Public scientific & engineering preprints) ---
  defineAdapter({
    site: "arxiv",
    name: "search",
    description: "Search arXiv papers via official public Atom API",
    domain: "arxiv.org",
    strategy: "public",
    browser: false,
    args: [
      { name: "query", type: "string", required: true, positional: true, help: "Search query (e.g., pantograph OR browser agent)" },
      { name: "limit", type: "int", default: 10, help: "Maximum papers (1-30)" },
    ],
    columns: ["id", "published", "title", "authors", "url"],
    run: async (ctx) => {
      const q = encodeURIComponent(String(ctx.args.query ?? "").trim());
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 10), 1), 30);
      const res = await fetch(`https://export.arxiv.org/api/query?search_query=all:${q}&start=0&max_results=${limit}&sortBy=submittedDate&sortOrder=descending`);
      if (!res.ok) {
        throw new TabPipeError(`arXiv API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      }
      const xml = await res.text();
      const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
      const tag = (block: string, name: string) => {
        const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
        return m?.[1]?.replace(/\s+/g, " ").trim() ?? "";
      };
      return entries.map((m) => {
        const block = m[1] ?? "";
        const rawId = tag(block, "id");
        const shortId = rawId.split("/abs/")[1] ?? rawId;
        const authors = [...block.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((a) => a[1]?.trim()).filter(Boolean).slice(0, 3).join(", ");
        return {
          id: shortId,
          published: tag(block, "published").slice(0, 10),
          title: tag(block, "title"),
          authors,
          url: rawId,
        };
      });
    },
  }),
];
