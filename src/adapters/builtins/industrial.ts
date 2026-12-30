import { AuthRequiredError, TabPipeError } from "../../shared/errors.js";
import { defineAdapter, type AdapterSpec } from "../types.js";
import { assertNoAuthOrCaptchaGate } from "./github.js";

/**
 * Industrial sourcing, tender/bidding notices & enterprise credit verification adapters:
 *   - qcc (企查查)
 *   - tianyancha (天眼查)
 *   - cg95306 (国铁采购平台 cg.95306.cn)
 *   - cebpub (中国招标投标公共服务平台 / 全国招投标检索)
 *   - jd (京东工业/电商)
 *   - taobao (淘宝/天猫)
 *   - amazon (Amazon 跨境商品与竞品分析)
 *   - 1688 (阿里 1688 工业货源)
 */
export const INDUSTRIAL_ADAPTERS: AdapterSpec[] = [
  // --- 1688 ---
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
          scrollSteps: 1,
          scrollDelayMs: 350,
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

  // --- 企查查 (QCC) ---
  defineAdapter({
    site: "qcc",
    name: "search",
    description: "Search Chinese enterprise registry & credit records via logged-in QCC Firefox session (企查查检索)",
    domain: "www.qcc.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Company name, USCC or product keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum companies" },
    ],
    columns: ["company", "status", "legal_person", "reg_capital", "est_date", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.qcc.com/web/search?key=${kw}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/user_login|/login",
            loginSelector: ".login-panel, .qcc-login-modal",
            captchaSelector: "#nc_1_n1z, .geetest_panel_box, [id*='verify']",
          },
          waitForSelector: ".maininfo, table.ntable tr, .search-cell, .login-panel",
          waitTimeoutMs: 5500,
          rootSelector: "table.ntable tr, .search-cell, .app-search-list .item",
          limit,
          fields: {
            company: { selector: "a.title, .copy-title a" },
            status: { selector: ".nstatus, .tag-status" },
            legal_person: { selector: ".relate-info a, .legal-person" },
            reg_capital: { selector: ".relate-info span:nth-of-type(2), .reg-cap" },
            est_date: { selector: ".relate-info span:nth-of-type(3), .est-date" },
            url: { selector: "a.title, a[href*='/firm/']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "qcc.com", "https://www.qcc.com/weblogin");
        return res.rows.filter((r) => r.company);
      });
    },
  }),

  defineAdapter({
    site: "qcc",
    name: "company",
    description: "Extract enterprise registration, USCC and insured headcount from a QCC firm URL (企查查详情)",
    domain: "www.qcc.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "url", type: "string", required: true, positional: true, help: "QCC firm URL (https://www.qcc.com/firm/...)" }],
    columns: ["company", "status", "summary_table", "url"],
    run: async (ctx) => {
      const targetUrl = String(ctx.args.url ?? "").trim();
      return ctx.withPage(targetUrl, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/user_login|/weblogin",
            captchaSelector: "#nc_1_n1z, .geetest_panel_box",
          },
          waitForSelector: "h1, .company-header, #Cominfo",
          waitTimeoutMs: 5500,
          rootSelector: "body",
          limit: 1,
          fields: {
            company: { selector: "h1, .title .copy-value" },
            status: { selector: ".nstatus, .tag-status" },
            summary_table: { selector: "#Cominfo table, .cominfo-normal table", maxLen: 900 },
          },
        });
        assertNoAuthOrCaptchaGate(res, "qcc.com", "https://www.qcc.com/weblogin");
        return res.rows.map((r) => ({ ...r, url: res.url }));
      });
    },
  }),

  // --- 天眼查 (Tianyancha) ---
  defineAdapter({
    site: "tianyancha",
    name: "search",
    description: "Search Chinese enterprise records via logged-in Tianyancha Firefox session (天眼查检索)",
    domain: "www.tianyancha.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Company or product keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum companies" },
    ],
    columns: ["company", "status", "legal_person", "reg_capital", "est_date", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://www.tianyancha.com/search?key=${kw}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/login",
            loginSelector: ".tyc-login, [class*='login-modal']",
            captchaSelector: "#tyc_captcha, .geetest_panel_box, [class*='captcha']",
          },
          waitForSelector: "[class*='index_search-box'], .search-item, .tyc-login",
          waitTimeoutMs: 5500,
          rootSelector: "[class*='index_search-box'], .search-item",
          limit,
          fields: {
            company: { selector: "a[href*='/company/'] span, a.name" },
            status: { selector: "[class*='tag-common'], .statusTypeNor" },
            legal_person: { selector: "a[href*='/human/'], .legalPersonName" },
            reg_capital: { selector: "[title*='注册资本'], [class*='info-row'] span:nth-of-type(2)" },
            est_date: { selector: "[title*='成立日期'], [class*='info-row'] span:nth-of-type(3)" },
            url: { selector: "a[href*='/company/']", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "tianyancha.com", "https://www.tianyancha.com/login");
        return res.rows.filter((r) => r.company || r.url);
      });
    },
  }),

  // --- 国铁采购平台 (cg.95306.cn) ---
  defineAdapter({
    site: "cg95306",
    name: "notices",
    description: "Read China Railway procurement & tender notices from cg.95306.cn via Firefox (国铁采购平台招标/询价公告)",
    domain: "cg.95306.cn",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", positional: true, default: "", help: "Optional keyword filter (e.g., 接触网 / 绝缘子)" },
      { name: "limit", type: "int", default: 20, help: "Maximum notices" },
    ],
    columns: ["title", "date", "url"],
    run: async (ctx) => {
      const kw = String(ctx.args.keyword ?? "").trim().toLowerCase();
      const limit = Number(ctx.args.limit ?? 20);
      return ctx.withPage("https://cg.95306.cn/baseInfo/noticeQuery", async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: ".geetest_panel_box, [id*='captcha'], .verify-wrap",
          },
          waitForSelector: "table tbody tr, .el-table__row, ul.notice-list li, a[href*='notice']",
          waitTimeoutMs: 6000,
          rootSelector: ".el-table__row, table tbody tr, ul li",
          limit: limit * 2,
          fields: {
            title: { selector: "a, .cell, span[title]" },
            date: { selector: "td:last-child, .date, .time" },
            url: { selector: "a", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "cg.95306.cn", "https://cg.95306.cn");
        const filtered = res.rows.filter((r) => r.title && (!kw || r.title.toLowerCase().includes(kw)));
        return filtered.slice(0, limit);
      });
    },
  }),

  defineAdapter({
    site: "cg95306",
    name: "detail",
    description: "Extract full notice text & package table from a cg.95306.cn tender URL",
    domain: "cg.95306.cn",
    strategy: "extension",
    browser: true,
    args: [{ name: "url", type: "string", required: true, positional: true, help: "cg.95306.cn notice detail URL" }],
    columns: ["title", "date", "content", "url"],
    run: async (ctx) => {
      const targetUrl = String(ctx.args.url ?? "").trim();
      return ctx.withPage(targetUrl, async (page) => {
        const res = await page.extract({
          waitForSelector: "h1, h2, .notice-title, .detail-content, article",
          waitTimeoutMs: 5500,
          rootSelector: "body",
          limit: 1,
          fields: {
            title: { selector: "h1, h2, .notice-title, .title" },
            date: { selector: ".publish-time, .time, .info span" },
            content: { selector: ".detail-content, .notice-content, main, body", maxLen: 4000 },
          },
        });
        return res.rows.map((r) => ({ ...r, url: res.url }));
      });
    },
  }),

  // --- 全国招投标公共服务检索 (cebpub) ---
  defineAdapter({
    site: "cebpub",
    name: "search",
    description: "Search Chinese public tender & bidding bulletins via Firefox session (全国招投标公告检索)",
    domain: "bulletin.cebpubservice.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Tender keyword (e.g., 分段绝缘器 / 避雷器)" },
      { name: "limit", type: "int", default: 15, help: "Maximum bulletins" },
    ],
    columns: ["title", "region", "type", "date", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      const url = `https://bulletin.cebpubservice.com/xxfbcmses/search/bulletin.html?searchDate=1995-01-01&dates=300&word=${kw}`;
      return ctx.withPage(url, async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: "#nc_1_n1z, .geetest_panel_box, [class*='captcha']",
          },
          waitForSelector: "table tr, .search-list li",
          waitTimeoutMs: 6000,
          rootSelector: "table tbody tr, .search-list li",
          limit,
          fields: {
            title: { selector: "td:nth-child(1) a, a" },
            region: { selector: "td:nth-child(2), .region" },
            type: { selector: "td:nth-child(3), .type" },
            date: { selector: "td:nth-child(4), .date" },
            url: { selector: "a", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "cebpubservice.com", url);
        return res.rows.filter((r) => r.title);
      });
    },
  }),

  // --- 京东 (JD.com) ---
  defineAdapter({
    site: "jd",
    name: "search",
    description: "Search JD.com products & live prices via logged-in Firefox session (京东商品/工业品比价)",
    domain: "search.jd.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Product keyword or model" },
      { name: "limit", type: "int", default: 15, help: "Maximum items" },
    ],
    columns: ["title", "price", "shop", "reviews", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://search.jd.com/Search?keyword=${kw}&enc=utf-8`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "passport\\.jd\\.com",
            captchaSelector: "#JDJRV-wrap, [class*='verify']",
          },
          scrollSteps: 1,
          scrollDelayMs: 350,
          waitForSelector: "li.gl-item, [data-sku], passport",
          waitTimeoutMs: 5500,
          rootSelector: "li.gl-item",
          limit,
          fields: {
            title: { selector: ".p-name em, .p-name a" },
            price: { selector: ".p-price strong, .p-price i" },
            shop: { selector: ".p-shop a" },
            reviews: { selector: ".p-commit strong" },
            url: { selector: ".p-name a, .p-img a", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "jd.com", "https://passport.jd.com/new/login.aspx");
        return res.rows.filter((r) => r.title);
      });
    },
  }),

  // --- 淘宝 / 天猫 (Taobao) ---
  defineAdapter({
    site: "taobao",
    name: "search",
    description: "Search Taobao/Tmall listings via logged-in Firefox session (淘宝/天猫货源比价)",
    domain: "s.taobao.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Product keyword" },
      { name: "limit", type: "int", default: 15, help: "Maximum items" },
    ],
    columns: ["title", "price", "sales", "shop", "url"],
    run: async (ctx) => {
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://s.taobao.com/search?q=${kw}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "login\\.taobao\\.com|login\\.tmall\\.com",
            loginSelector: "#fm-login-id",
            captchaSelector: "#nc_1_n1z, .baxia-dialog, #baxia-punish",
          },
          waitForSelector: "a[href*='item.taobao.com'], a[href*='detail.tmall.com'], [class*='Card--doubleCardWrapper'], #fm-login-id",
          waitTimeoutMs: 6000,
          rootSelector: "[class*='Card--doubleCardWrapper'], [data-index]",
          limit,
          fields: {
            title: { selector: "[class*='Title--title'], [class*='title']" },
            price: { selector: "[class*='Price--priceInt'], [class*='priceWrapper']" },
            sales: { selector: "[class*='Price--realSales'], [class*='realSales']" },
            shop: { selector: "[class*='ShopInfo--shopName'], a[href*='store.taobao.com']" },
            url: { selector: "a[href*='item.taobao.com'], a[href*='detail.tmall.com'], a", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "taobao.com", "https://login.taobao.com");
        return res.rows.filter((r) => r.title);
      });
    },
  }),

  // --- Amazon (跨境竞品与评论调研) ---
  defineAdapter({
    site: "amazon",
    name: "search",
    description: "Search Amazon listings (ASIN, price, rating, reviews) via Firefox session",
    domain: "www.amazon.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "keyword", type: "string", required: true, positional: true, help: "Search keyword" },
      { name: "domain", type: "string", default: "www.amazon.com", help: "Marketplace domain (e.g., www.amazon.com, www.amazon.de)" },
      { name: "limit", type: "int", default: 15, help: "Maximum products" },
    ],
    columns: ["asin", "title", "price", "rating", "reviews", "url"],
    run: async (ctx) => {
      const host = String(ctx.args.domain ?? "www.amazon.com").replace(/^https?:\/\//, "").replace(/\/+$/, "");
      if (!/^www\.amazon\.[a-z.]{2,6}$/i.test(host)) {
        throw new TabPipeError(`Invalid Amazon marketplace host "${host}".`, { code: "VALIDATION_ERROR" });
      }
      const kw = encodeURIComponent(String(ctx.args.keyword ?? "").trim());
      const limit = Number(ctx.args.limit ?? 15);
      return ctx.withPage(`https://${host}/s?k=${kw}`, async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: "form[action*='validateCaptcha'], #captchacharacters",
          },
          waitForSelector: '[data-component-type="s-search-result"], form[action*="validateCaptcha"]',
          waitTimeoutMs: 5500,
          rootSelector: '[data-component-type="s-search-result"]',
          limit,
          fields: {
            asin: { attr: "data-asin" },
            title: { selector: "h2 span" },
            price: { selector: ".a-price .a-offscreen", prop: "textContent" },
            rating: { selector: ".a-icon-alt", prop: "textContent" },
            reviews: { selector: 'a[href*="#customerReviews"] span, span.s-underline-text' },
            url: { selector: "h2 a, a.a-link-normal.s-no-outline", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, host, `https://${host}`);
        return res.rows.filter((r) => r.asin && r.title);
      });
    },
  }),

  defineAdapter({
    site: "amazon",
    name: "product",
    description: "Inspect an Amazon product detail page (price, rating, review count, 5-bullet highlights)",
    domain: "www.amazon.com",
    strategy: "extension",
    browser: true,
    args: [
      { name: "target", type: "string", required: true, positional: true, help: "Amazon ASIN (e.g., B08N5WRWNW) or full product URL" },
      { name: "domain", type: "string", default: "www.amazon.com", help: "Marketplace domain when passing bare ASIN" },
    ],
    columns: ["title", "price", "rating", "reviews", "bullets", "url"],
    run: async (ctx) => {
      const raw = String(ctx.args.target ?? "").trim();
      const host = String(ctx.args.domain ?? "www.amazon.com").replace(/^https?:\/\//, "").replace(/\/+$/, "");
      const url = raw.startsWith("http") ? raw : `https://${host}/dp/${encodeURIComponent(raw)}`;
      return ctx.withPage(url, async (page) => {
        const res = await page.extract({
          authCheck: {
            captchaSelector: "form[action*='validateCaptcha'], #captchacharacters",
          },
          waitForSelector: "#productTitle, form[action*='validateCaptcha']",
          waitTimeoutMs: 5500,
          rootSelector: "body",
          limit: 1,
          fields: {
            title: { selector: "#productTitle" },
            price: { selector: "#corePrice_feature_div .a-offscreen, .a-price .a-offscreen", prop: "textContent" },
            rating: { selector: "#acrPopover", attr: "title" },
            reviews: { selector: "#acrCustomerReviewText" },
            bullets: { selector: "#feature-bullets li span.a-list-item", multiple: true, maxLen: 700 },
          },
        });
        assertNoAuthOrCaptchaGate(res, host, url);
        if (!res.rows[0]?.title) {
          throw new AuthRequiredError(host, `Open ${url} in Firefox to verify region/access.`);
        }
        return res.rows.map((r) => ({ ...r, url: res.url }));
      });
    },
  }),
];
