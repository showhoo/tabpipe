import { AuthRequiredError, TabPipeError } from "../../shared/errors.js";
import { fetchWithTimeout } from "../../shared/http.js";
import type { DomExtractResult } from "../../shared/protocol.js";
import { defineAdapter, type AdapterSpec } from "../types.js";
import { decodeHtmlEntities } from "./marketing.js";

export function assertNoAuthOrCaptchaGate(res: DomExtractResult, site: string, loginUrl: string): void {
  if (res.captchaDetected) {
    throw new TabPipeError(`Security/CAPTCHA challenge detected on ${site}.`, {
      code: "AUTH_REQUIRED",
      hint: `Complete the verification manually in your Firefox tab (${loginUrl}), then re-run the command.`,
    });
  }
  if (res.authRequired) {
    throw new AuthRequiredError(site, `Sign in to ${loginUrl} in your Firefox browser, then re-run.`);
  }
}

export const GITHUB_ADAPTERS: AdapterSpec[] = [
  defineAdapter({
    site: "github",
    name: "repo",
    description: "Inspect a GitHub repository summary (owner/name)",
    domain: "github.com",
    strategy: "public",
    browser: false,
    args: [{ name: "repo", type: "string", required: true, positional: true, help: "Repository slug like owner/name" }],
    columns: ["full_name", "stars", "forks", "open_issues", "license", "pushed_at", "url"],
    pipeline: [
      {
        fetch: {
          url: "https://api.github.com/repos/${{ args.repo }}",
          headers: { Accept: "application/vnd.github+json" },
        },
      },
      {
        map: {
          full_name: "${{ item.full_name }}",
          stars: "${{ item.stargazers_count }}",
          forks: "${{ item.forks_count }}",
          open_issues: "${{ item.open_issues_count }}",
          license: "${{ item.license ? item.license.spdx_id : '' }}",
          pushed_at: "${{ item.pushed_at }}",
          url: "${{ item.html_url }}",
        },
      },
    ],
  }),

  defineAdapter({
    site: "github",
    name: "issues",
    description: "List GitHub issues for a repository (excludes pull requests)",
    domain: "github.com",
    strategy: "public",
    browser: false,
    args: [
      { name: "repo", type: "string", required: true, positional: true, help: "Repository slug like owner/name" },
      { name: "state", type: "string", default: "open", help: "Issue state: open | closed | all" },
      { name: "limit", type: "int", default: 15, help: "Maximum issues to return" },
    ],
    columns: ["number", "state", "title", "author", "comments", "updated_at", "url"],
    pipeline: [
      {
        fetch: {
          url: "https://api.github.com/repos/${{ args.repo }}/issues?state=${{ args.state }}&per_page=50",
          headers: { Accept: "application/vnd.github+json" },
        },
      },
      { filter: "!item.pull_request" },
      {
        map: {
          number: "${{ item.number }}",
          state: "${{ item.state }}",
          title: "${{ item.title }}",
          author: "${{ item.user ? item.user.login : '' }}",
          comments: "${{ item.comments }}",
          updated_at: "${{ item.updated_at }}",
          url: "${{ item.html_url }}",
        },
      },
      { limit: "${{ args.limit }}" },
    ],
  }),

  defineAdapter({
    site: "github",
    name: "issue",
    description: "Read a single GitHub issue by number",
    domain: "github.com",
    strategy: "public",
    browser: false,
    args: [
      { name: "repo", type: "string", required: true, positional: true, help: "Repository slug like owner/name" },
      { name: "number", type: "int", required: true, positional: true, help: "Issue number" },
    ],
    columns: ["number", "state", "title", "author", "comments", "created_at", "url", "body"],
    pipeline: [
      {
        fetch: {
          url: "https://api.github.com/repos/${{ args.repo }}/issues/${{ args.number }}",
          headers: { Accept: "application/vnd.github+json" },
        },
      },
      {
        map: {
          number: "${{ item.number }}",
          state: "${{ item.state }}",
          title: "${{ item.title }}",
          author: "${{ item.user ? item.user.login : '' }}",
          comments: "${{ item.comments }}",
          created_at: "${{ item.created_at }}",
          url: "${{ item.html_url }}",
          body: "${{ slice(item.body ?? '', 0, 1200) }}",
        },
      },
    ],
  }),

  defineAdapter({
    site: "github",
    name: "prs",
    description: "List GitHub pull requests for a repository",
    domain: "github.com",
    strategy: "public",
    browser: false,
    args: [
      { name: "repo", type: "string", required: true, positional: true, help: "Repository slug like owner/name" },
      { name: "state", type: "string", default: "open", help: "PR state: open | closed | all" },
      { name: "limit", type: "int", default: 15, help: "Maximum pull requests" },
    ],
    columns: ["number", "state", "draft", "title", "author", "head", "base", "updated_at", "url"],
    pipeline: [
      {
        fetch: {
          url: "https://api.github.com/repos/${{ args.repo }}/pulls?state=${{ args.state }}&per_page=${{ Math.min(args.limit, 50) }}",
          headers: { Accept: "application/vnd.github+json" },
        },
      },
      {
        map: {
          number: "${{ item.number }}",
          state: "${{ item.state }}",
          draft: "${{ item.draft ? 'yes' : 'no' }}",
          title: "${{ item.title }}",
          author: "${{ item.user ? item.user.login : '' }}",
          head: "${{ item.head ? item.head.ref : '' }}",
          base: "${{ item.base ? item.base.ref : '' }}",
          updated_at: "${{ item.updated_at }}",
          url: "${{ item.html_url }}",
        },
      },
      { limit: "${{ args.limit }}" },
    ],
  }),

  defineAdapter({
    site: "github",
    name: "pr",
    description: "Read a single GitHub pull request with diff stats",
    domain: "github.com",
    strategy: "public",
    browser: false,
    args: [
      { name: "repo", type: "string", required: true, positional: true, help: "Repository slug like owner/name" },
      { name: "number", type: "int", required: true, positional: true, help: "Pull request number" },
    ],
    columns: ["number", "state", "merged", "title", "author", "additions", "deletions", "changed_files", "url", "body"],
    pipeline: [
      {
        fetch: {
          url: "https://api.github.com/repos/${{ args.repo }}/pulls/${{ args.number }}",
          headers: { Accept: "application/vnd.github+json" },
        },
      },
      {
        map: {
          number: "${{ item.number }}",
          state: "${{ item.state }}",
          merged: "${{ item.merged ? 'yes' : 'no' }}",
          title: "${{ item.title }}",
          author: "${{ item.user ? item.user.login : '' }}",
          additions: "${{ item.additions }}",
          deletions: "${{ item.deletions }}",
          changed_files: "${{ item.changed_files }}",
          url: "${{ item.html_url }}",
          body: "${{ slice(item.body ?? '', 0, 1200) }}",
        },
      },
    ],
  }),

  defineAdapter({
    site: "github",
    name: "notifications",
    description: "Read logged-in GitHub notifications from your Firefox session",
    domain: "github.com",
    strategy: "extension",
    browser: true,
    args: [{ name: "limit", type: "int", default: 20, help: "Maximum notifications" }],
    columns: ["repo", "title", "reason", "updated", "url"],
    run: async (ctx) => {
      const limit = Number(ctx.args.limit ?? 20);
      return ctx.withPage("https://github.com/notifications", async (page) => {
        const res = await page.extract({
          authCheck: {
            loginUrlPattern: "/login",
            loginSelector: 'form[action="/session"]',
          },
          waitForSelector: "li.notifications-list-item, .blankslate",
          waitTimeoutMs: 4000,
          rootSelector: "li.notifications-list-item",
          limit,
          fields: {
            repo: { selector: "p.m-0" },
            title: { selector: "a.notification-list-item-link" },
            reason: { selector: '.Label, [data-testid="notification-reason"]' },
            updated: { selector: "relative-time", attr: "datetime" },
            url: { selector: "a.notification-list-item-link", attr: "href" },
          },
        });
        assertNoAuthOrCaptchaGate(res, "github.com", "https://github.com/login");
        return res.rows;
      });
    },
  }),

  defineAdapter({
    site: "github",
    name: "trending",
    description: "Fetch trending open-source repositories from github.com/trending",
    domain: "github.com",
    strategy: "public",
    browser: false,
    args: [
      { name: "lang", type: "string", positional: true, default: "", help: "Optional language slug (e.g., typescript, python, rust)" },
      { name: "since", type: "string", default: "daily", help: "Time range: daily | weekly | monthly" },
      { name: "limit", type: "int", default: 15, help: "Maximum repositories" },
    ],
    columns: ["rank", "repo", "lang", "stars_total", "stars_period", "description", "url"],
    run: async (ctx) => {
      const lang = String(ctx.args.lang ?? "").trim().toLowerCase();
      const since = encodeURIComponent(String(ctx.args.since ?? "daily"));
      const limit = Math.min(Math.max(Number(ctx.args.limit ?? 15), 1), 30);
      const pathPart = lang ? `/trending/${encodeURIComponent(lang)}` : "/trending";
      const res = await fetchWithTimeout(`https://github.com${pathPart}?since=${since}`, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0" },
      });
      if (!res.ok) throw new TabPipeError(`GitHub Trending returned HTTP ${res.status}`, { code: "EXECUTION_ERROR" });
      const html = await res.text();
      const articles = [...html.matchAll(/<article class="Box-row">([\s\S]*?)<\/article>/g)];
      return articles.slice(0, limit).map((m, idx) => {
        const b = m[1] ?? "";
        const repoHref = b.match(/<h2[^>]*>[\s\S]*?<a[^>]+href="\/([^"?#]+)"/)?.[1]?.trim() ?? "";
        const desc = decodeHtmlEntities((b.match(/<p class="col-9[^"]*">([\s\S]*?)<\/p>/)?.[1] ?? "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
        const progLang = (b.match(/itemprop="programmingLanguage">([^<]+)</)?.[1] ?? "").trim();
        const starsTotal = (b.match(/href="\/[^"]+\/stargazers"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, "").trim();
        const starsPeriod = (b.match(/([0-9,]+\s+stars\s+(?:today|this week|this month))/i)?.[1] ?? "").trim();
        return {
          rank: idx + 1,
          repo: repoHref,
          lang: progLang,
          stars_total: starsTotal,
          stars_period: starsPeriod,
          description: desc.slice(0, 140),
          url: `https://github.com/${repoHref}`,
        };
      });
    },
  }),
];
