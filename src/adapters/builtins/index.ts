import { defineAdapter, type AdapterSpec } from "../types.js";
import { AI_AND_KNOWLEDGE_ADAPTERS } from "./ai-workspace.js";
import { BILIBILI_ADAPTERS } from "./bilibili.js";
import { RESEARCH_ADAPTERS } from "./commerce.js";
import { GITHUB_ADAPTERS } from "./github.js";
import { INDUSTRIAL_ADAPTERS } from "./industrial.js";
import { STORE_INTEL_ADAPTERS } from "./intel.js";
import { MARKETING_ADAPTERS } from "./marketing.js";
import { REDDIT_ADAPTERS } from "./reddit.js";
import { SOCIAL_ADAPTERS } from "./social.js";

const NEWS_AND_PAGE_ADAPTERS: AdapterSpec[] = [
  // --- Hacker News ---
  defineAdapter({
    site: "hackernews",
    name: "top",
    description: "Fetch Hacker News top stories",
    domain: "news.ycombinator.com",
    strategy: "public",
    browser: false,
    args: [{ name: "limit", type: "int", default: 15, help: "Number of stories to return (1-50)" }],
    columns: ["rank", "id", "title", "score", "author", "comments", "url"],
    pipeline: [
      { fetch: { url: "https://hacker-news.firebaseio.com/v0/topstories.json" } },
      { limit: "${{ Math.min((args.limit ? args.limit : 15) + 5, 50) }}" },
      { map: { id: "${{ item }}" } },
      { fetch: { url: "https://hacker-news.firebaseio.com/v0/item/${{ item.id }}.json" } },
      { filter: "item && item.title && !item.deleted && !item.dead" },
      {
        map: {
          rank: "${{ index + 1 }}",
          id: "${{ item.id }}",
          title: "${{ item.title }}",
          score: "${{ item.score ?? 0 }}",
          author: "${{ item.by ?? '' }}",
          comments: "${{ item.descendants ?? 0 }}",
          url: "${{ item.url ?? ('https://news.ycombinator.com/item?id=' + item.id) }}",
        },
      },
      { limit: "${{ args.limit }}" },
    ],
  }),

  defineAdapter({
    site: "hackernews",
    name: "new",
    description: "Fetch Hacker News newest stories",
    domain: "news.ycombinator.com",
    strategy: "public",
    browser: false,
    args: [{ name: "limit", type: "int", default: 15, help: "Number of stories" }],
    columns: ["rank", "id", "title", "score", "author", "url"],
    pipeline: [
      { fetch: { url: "https://hacker-news.firebaseio.com/v0/newstories.json" } },
      { limit: "${{ Math.min((args.limit ? args.limit : 15) + 5, 50) }}" },
      { map: { id: "${{ item }}" } },
      { fetch: { url: "https://hacker-news.firebaseio.com/v0/item/${{ item.id }}.json" } },
      { filter: "item && item.title && !item.deleted && !item.dead" },
      {
        map: {
          rank: "${{ index + 1 }}",
          id: "${{ item.id }}",
          title: "${{ item.title }}",
          score: "${{ item.score ?? 0 }}",
          author: "${{ item.by ?? '' }}",
          url: "${{ item.url ?? ('https://news.ycombinator.com/item?id=' + item.id) }}",
        },
      },
      { limit: "${{ args.limit }}" },
    ],
  }),

  // --- V2EX ---
  defineAdapter({
    site: "v2ex",
    name: "hot",
    description: "Fetch V2EX hot topics (V2EX 热门话题)",
    domain: "www.v2ex.com",
    strategy: "public",
    browser: false,
    args: [{ name: "limit", type: "int", default: 15, help: "Number of topics" }],
    columns: ["rank", "id", "title", "node", "replies", "url"],
    pipeline: [
      { fetch: { url: "https://www.v2ex.com/api/topics/hot.json" } },
      {
        map: {
          rank: "${{ index + 1 }}",
          id: "${{ item.id }}",
          title: "${{ item.title }}",
          node: "${{ item.node.title }}",
          replies: "${{ item.replies }}",
          url: "${{ item.url }}",
        },
      },
      { limit: "${{ args.limit }}" },
    ],
  }),

  defineAdapter({
    site: "v2ex",
    name: "latest",
    description: "Fetch V2EX latest topics (V2EX 最新话题)",
    domain: "www.v2ex.com",
    strategy: "public",
    browser: false,
    args: [{ name: "limit", type: "int", default: 15, help: "Number of topics" }],
    columns: ["rank", "id", "title", "node", "replies", "url"],
    pipeline: [
      { fetch: { url: "https://www.v2ex.com/api/topics/latest.json" } },
      {
        map: {
          rank: "${{ index + 1 }}",
          id: "${{ item.id }}",
          title: "${{ item.title }}",
          node: "${{ item.node.title }}",
          replies: "${{ item.replies }}",
          url: "${{ item.url }}",
        },
      },
      { limit: "${{ args.limit }}" },
    ],
  }),

  // --- Universal Firefox Page Utilities ---
  defineAdapter({
    site: "page",
    name: "read",
    description: "Extract clean semantic Markdown (headings, lists, code blocks) from a logged-in Firefox tab or URL",
    strategy: "auto",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, help: "Target URL (defaults to active Firefox tab)" },
      { name: "max_chars", type: "int", default: 8000, help: "Maximum extracted Markdown length" },
    ],
    columns: ["title", "url", "word_count", "text"],
    run: async (ctx) => {
      const maxChars = Number(ctx.args.max_chars ?? 8000);
      const expr = `(() => {
        const root = document.querySelector('article, main, [role="main"]') || document.body;
        const skipTags = new Set(['NAV', 'HEADER', 'FOOTER', 'ASIDE', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG']);
        const toMd = (node) => {
          if (!node) return '';
          if (node.nodeType === 3) return (node.nodeValue || '').replace(/[ \\t]+/g, ' ');
          if (node.nodeType !== 1) return '';
          const el = node;
          const tag = el.tagName;
          if (skipTags.has(tag) && el !== root) return '';
          const role = el.getAttribute('role');
          if ((role === 'navigation' || role === 'banner' || role === 'contentinfo') && el !== root) return '';
          if (tag === 'PRE') return '\\n\\n\`\`\`\\n' + (el.textContent || '').replace(/\\n+$/, '') + '\\n\`\`\`\\n\\n';
          if (tag === 'BR') return '\\n';
          let inner = '';
          for (const child of el.childNodes) inner += toMd(child);
          if (/^H[1-6]$/.test(tag)) {
            const clean = inner.replace(/\\s+/g, ' ').trim();
            return clean ? '\\n\\n' + '#'.repeat(Number(tag[1])) + ' ' + clean + '\\n\\n' : '';
          }
          if (tag === 'LI') {
            const clean = inner.replace(/\\s+/g, ' ').trim();
            return clean ? '\\n- ' + clean : '';
          }
          if (tag === 'BLOCKQUOTE') {
            const clean = inner.replace(/\\s+/g, ' ').trim();
            return clean ? '\\n\\n> ' + clean + '\\n\\n' : '';
          }
          if (tag === 'CODE') return inner.trim() ? '\`' + inner.trim() + '\`' : '';
          if (tag === 'P' || tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE' || tag === 'TR') return '\\n\\n' + inner + '\\n\\n';
          return inner;
        };
        const md = toMd(root).replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
        const text = md || (root?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
        const words = text ? text.split(/\\s+/).length : 0;
        return {
          title: document.title,
          url: location.href,
          word_count: words,
          text: text.slice(0, ${maxChars}),
          truncated: text.length > ${maxChars}
        };
      })()`;
      if (ctx.args.url) {
        return ctx.withPage(String(ctx.args.url), (page) => page.evaluate(expr));
      }
      return (await ctx.client.browser("eval", { expression: expr }, ctx.engine)).data;
    },
  }),

  defineAdapter({
    site: "page",
    name: "links",
    description: "Extract links from a logged-in Firefox tab or URL",
    strategy: "auto",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, help: "Target URL (defaults to active tab)" },
      { name: "limit", type: "int", default: 50, help: "Maximum links" },
    ],
    columns: ["text", "href"],
    run: async (ctx) => {
      const limit = Number(ctx.args.limit ?? 50);
      const expr = `(() => {
        const seen = new Set();
        const rows = [];
        for (const a of document.querySelectorAll('a[href]')) {
          if (rows.length >= ${limit}) break;
          const href = a.href;
          if (!href || !/^https?:/.test(href) || seen.has(href)) continue;
          seen.add(href);
          rows.push({ text: (a.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120), href });
        }
        return rows;
      })()`;
      if (ctx.args.url) {
        return ctx.withPage(String(ctx.args.url), (page) => page.evaluate(expr));
      }
      return (await ctx.client.browser("eval", { expression: expr }, ctx.engine)).data;
    },
  }),

  defineAdapter({
    site: "page",
    name: "tables",
    description: "Extract HTML tables from the active Firefox tab or URL as structured JSON/CSV rows",
    strategy: "auto",
    browser: true,
    args: [
      { name: "url", type: "string", positional: true, help: "Target URL (defaults to active tab)" },
      { name: "table_index", type: "int", default: -1, help: "Zero-based table index (-1 auto-picks first non-empty data table)" },
    ],
    run: async (ctx) => {
      const tableIndex = Number(ctx.args.table_index ?? -1);
      const expr = `(() => {
        const tableIdx = ${tableIndex};
        const tables = Array.from(document.querySelectorAll('table'));
        const table = tableIdx >= 0 ? tables[tableIdx] : (tables.find((t) => t.querySelectorAll('tr').length >= 2) || tables[0]);
        if (!table) return [];
        const trs = Array.from(table.querySelectorAll('tr'));
        if (trs.length === 0) return [];
        const cells = (tr) => Array.from(tr.querySelectorAll('th,td')).map((c) => (c.innerText || '').replace(/\\s+/g, ' ').trim());
        const headers = cells(trs[0]);
        return trs.slice(1).map((tr) => {
          const vals = cells(tr);
          const row = {};
          headers.forEach((h, i) => { row[h || ('col_' + (i + 1))] = vals[i] ?? ''; });
          return row;
        });
      })()`;
      if (ctx.args.url) {
        return ctx.withPage(String(ctx.args.url), (page) => page.evaluate(expr));
      }
      return (await ctx.client.browser("eval", { expression: expr }, ctx.engine)).data;
    },
  }),

  defineAdapter({
    site: "page",
    name: "meta",
    description: "Audit page SEO metadata, canonical, headings and JSON-LD from a Firefox tab",
    strategy: "auto",
    browser: true,
    args: [{ name: "url", type: "string", positional: true, help: "Target URL (defaults to active tab)" }],
    run: async (ctx) => {
      const expr = `(() => {
        const meta = (name) => document.querySelector('meta[name="' + name + '"], meta[property="' + name + '"]')?.getAttribute('content') || '';
        const jsonLd = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => {
          try { return JSON.parse(s.textContent || ''); } catch { return null; }
        }).filter(Boolean);
        return {
          url: location.href,
          title: document.title,
          description: meta('description'),
          canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '',
          robots: meta('robots'),
          og_title: meta('og:title'),
          og_image: meta('og:image'),
          h1_count: document.querySelectorAll('h1').length,
          h1_first: (document.querySelector('h1')?.textContent || '').trim(),
          json_ld_types: jsonLd.map((x) => x['@type'] || (Array.isArray(x['@graph']) ? x['@graph'].map((g) => g['@type']).join(',') : 'Object'))
        };
      })()`;
      if (ctx.args.url) {
        return ctx.withPage(String(ctx.args.url), (page) => page.evaluate(expr));
      }
      return (await ctx.client.browser("eval", { expression: expr }, ctx.engine)).data;
    },
  }),
];

export const BUILTIN_ADAPTERS: AdapterSpec[] = [
  ...NEWS_AND_PAGE_ADAPTERS,
  ...GITHUB_ADAPTERS,
  ...REDDIT_ADAPTERS,
  ...BILIBILI_ADAPTERS,
  ...SOCIAL_ADAPTERS,
  ...INDUSTRIAL_ADAPTERS,
  ...MARKETING_ADAPTERS,
  ...AI_AND_KNOWLEDGE_ADAPTERS,
  ...STORE_INTEL_ADAPTERS,
  ...RESEARCH_ADAPTERS,
];
