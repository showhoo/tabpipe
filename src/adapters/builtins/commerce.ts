import { TabPipeError } from "../../shared/errors.js";
import { fetchWithTimeout } from "../../shared/http.js";
import { defineAdapter, type AdapterSpec } from "../types.js";
import { decodeHtmlEntities } from "./marketing.js";

export const RESEARCH_ADAPTERS: AdapterSpec[] = [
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
      const res = await fetchWithTimeout(`https://export.arxiv.org/api/query?search_query=all:${q}&start=0&max_results=${limit}&sortBy=submittedDate&sortOrder=descending`);
      if (!res.ok) {
        throw new TabPipeError(`arXiv API returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      }
      const xml = await res.text();
      const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
      const tag = (block: string, name: string) => {
        const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
        return decodeHtmlEntities(m?.[1] ?? "").replace(/\s+/g, " ").trim();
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
