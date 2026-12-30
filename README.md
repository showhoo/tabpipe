<p align="center"><img src="assets/logo.svg" width="108" alt="TabPipe"></p>

<h1 align="center">TabPipe (页流)</h1>

<p align="center"><b><a href="README.md">English</a></b> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a></p>

> **Pipe any logged-in Firefox tab into your terminal, shell scripts, and AI agents.**

**TabPipe** (`tabpipe@isot.si`) is a clean-room, Firefox-first browser automation CLI, local loopback daemon, MCP server, and Mozilla AMO-compliant Manifest V3 extension powered by a **Dual-Engine Adaptive Architecture**:

| Engine | Transport | Browser Restart? | Capabilities |
|---|---|---|---|
| **Engine 1 (Default)** | Firefox MV3 Event Page + Authenticated Loopback WS (`127.0.0.1`, 20s heartbeat, DNS-rebinding guard) | **Zero restart** | 22 browser primitives (`tabs`, `open`, `close`, `focus`, `back`, `forward`, `reload`, FF 139+ `group`, `navigate`, `@e1/@e2` `snapshot` with open Shadow DOM traversal, `click`, `fill`, `hover`, `select`, `press`, `scroll`, `wait`, `text`, same-origin authenticated `fetch`, `cookies`, viewport & background-tab `screenshot`), reference-counted tab leases, semantic Markdown `page read/links/tables/meta` |
| **Engine 2 (Auto-Upgrade)** | Firefox WebDriver BiDi (`--remote-debugging-port 9223`) with automatic TabID ↔ BrowsingContext translation | Optional opt-in | True `isTrusted=true` hardware-level mouse/keyboard input (`--trusted`), native file input uploads (`upload`), full-page document screenshots (`--full-page`), unrestricted JS `eval` |

---

## Built-in Site Adapters (42 Namespaces · 83 Commands)

### 1. Industrial Sourcing, Tenders & Enterprise Credit (8 Namespaces)
| Namespace | Commands | Mode | Description |
|---|---|---|---|
| `1688` | `search`, `offer` | Firefox Session | 1688 B2B industrial supplier search (with lazy-load hydration) and tiered offer specs |
| `qcc` | `search`, `company` | Firefox Session | QCC (企查查) enterprise credit, USCC & insured headcount lookup |
| `tianyancha` | `search` | Firefox Session | Tianyancha (天眼查) enterprise registry search |
| `cg95306` | `notices`, `detail` | Firefox Session | China Railway procurement & tender bulletins (`cg.95306.cn`) |
| `cebpub` | `search` | Firefox Session | China Public Service Platform for Tendering & Bidding bulletin search |
| `jd` | `search` | Firefox Session | JD.com industrial & retail live price comparison |
| `taobao` | `search` | Firefox Session | Taobao / Tmall product and shop search |
| `amazon` | `search`, `product` | Firefox Session | Amazon marketplace ASIN, price, rating, reviews & 5-bullet specs |

### 2. Overseas Marketing & Tech Communities (12 Namespaces)
| Namespace | Commands | Mode | Description |
|---|---|---|---|
| `producthunt` | `today`, `search` | Public + Session | Product Hunt daily featured launches & product discovery |
| `youtube` | `search`, `video`, `transcript`, `comments` | Firefox Session | Video metadata, timestamped caption extraction (`transcript`), top comments |
| `linkedin` | `search`, `company` | Firefox Session | B2B content search & company profile overview |
| `tiktok` | `search`, `profile` | Firefox Session | TikTok video search & creator engagement stats |
| `x` | `timeline`, `search`, `profile` | Firefox Session | X / Twitter home timeline, search, and handle posts |
| `reddit` | `hot`, `search`, `post` | Auto (HTTP + Session) | Subreddit hot feeds, search, and post + top comments |
| `devto` | `top`, `article` | Public API | dev.to top engineering articles and full Markdown reader |
| `medium` | `tag`, `read` | Public RSS + Session | Medium topic feeds and logged-in full-article reader |
| `bluesky` | `feed` | Public AT API | Bluesky public author feed and engagement metrics |
| `pinterest` | `search` | Firefox Session | Pinterest visual pin & outbound link search |
| `gsc` | `queries` | Firefox Session | Google Search Console top search queries table |
| `hackernews` | `top`, `new` | Public API | Hacker News top and newest stories |

### 3. AI Workspaces (Chat Exporters) & Content / Knowledge (15 Namespaces)
| Namespace | Commands | Mode | Description |
|---|---|---|---|
| `chatgpt` | `export`, `conversations` | Firefox Session | Multi-turn ChatGPT conversation exporter (`turn`, `role`, `content`) |
| `claude` | `export` | Firefox Session | Multi-turn Claude.ai conversation exporter |
| `gemini` | `export` | Firefox Session | Multi-turn Google Gemini conversation exporter |
| `deepseek` | `export` | Firefox Session | DeepSeek conversation & reasoning exporter |
| `kimi` | `export` | Firefox Session | Kimi chat conversation exporter |
| `weixin` | `read`, `search` | Firefox Session | WeChat Official Account (`mp.weixin.qq.com`) clean article reader & Sogou search |
| `douyin` | `hot`, `search` | Firefox Session | Douyin real-time hot board and video search |
| `weibo` | `hot`, `search` | Public + Session | Weibo real-time Hot Search ranking and post search |
| `feishu` | `doc`, `minutes` | Firefox Session | Feishu / Lark Docs reader & speaker-timestamped Minutes transcript exporter |
| `weread` | `search`, `shelf` | Public + Session | WeRead book search and personal bookshelf reader |
| `juejin` | `hot` | Public API | Juejin popular Chinese developer articles |
| `bilibili` | `hot`, `video`, `search` | Public + Session | Bilibili popular ranking, BV stats, and logged-in video search |
| `xiaohongshu` | `feed`, `search` | Firefox Session | Xiaohongshu (RedNote) explore feed and keyword search |
| `zhihu` | `hot`, `search` | Firefox Session | Zhihu Hot List and authenticated Q&A search |
| `v2ex` | `hot`, `latest` | Public API | V2EX hot and latest developer topics |

### 4. Developer Competitor & Store Intelligence + Universal Utilities (7 Namespaces)
| Namespace | Commands | Mode | Description |
|---|---|---|---|
| `amo` | `search`, `info`, `reviews` | Public API | Mozilla Firefox Add-ons live daily users, ratings, Android parity & user reviews |
| `cws` | `search`, `info` | Public HTTP | Chrome Web Store live ratings, review counts, user scale & update dates |
| `npm` | `search`, `info` | Public API | npm package search, dependencies & 30-day download counts |
| `pypi` | `info` | Public API | Python PyPI package metadata, license & Python version constraints |
| `github` | `trending`, `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | Public + Session | GitHub Trending repos, repo/issue/PR inspection & logged-in notifications |
| `arxiv` | `search` | Public API | Latest arXiv preprints via official Atom feed |
| `page` | `read`, `links`, `tables`, `meta` | Firefox Session | Semantic DOM-to-Markdown article reader, link harvester, HTML table -> CSV/JSON, SEO/JSON-LD audit |

---

## Quick Start

Requires **Node.js >= 22.0.0**:

```bash
npm install
npm run build

# Public site adapters work immediately (no browser required)
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters search export
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# Inspect environment, Engine 1 & Engine 2 health, and security policy
node dist/cli/main.js doctor
```

---

## Connect Firefox (Engine 1 — Zero Restart)

1. Load [`extension/manifest.json`](extension/manifest.json) temporarily via `about:debugging#/runtime/this-firefox` (or install `dist-extension/tabpipe-firefox-0.2.0.xpi` built by `npm run ext:build`).
2. Run 1-click pairing (auto-opens the local loopback `/pair` handshake page in Firefox, or paste `tabpipe daemon token` into the **TabPipe** toolbar popup):
   ```bash
   tabpipe pair
   ```
3. Control and extract your logged-in Firefox tabs from the terminal (global `--out <file>` infers `.md`, `.csv`, `.json`, `.yaml`, or `.ndjson` automatically with full 16,000-char cell fidelity):
   ```bash
   tabpipe browser tabs
   tabpipe browser snapshot
   tabpipe browser text ".article-title"
   tabpipe browser wait ".loaded" --timeout 5000
   tabpipe browser select "#country" "Germany"
   tabpipe browser back
   tabpipe page read --out article.md
   tabpipe page tables --out specs.csv
   tabpipe chatgpt export --out conversation.md

   # Scaffold & lint custom declarative YAML site adapters
   tabpipe adapters init myportal notices --browser
   tabpipe adapters validate ~/.config/tabpipe/adapters/myportal-notices.yaml
   ```

---

## Unlock Engine 2 (WebDriver BiDi — Optional)

Launch Firefox with `--remote-debugging-port 9223` (or set `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session`). TabPipe's adaptive router automatically translates Tab IDs and upgrades to Engine 2 whenever an action requires BiDi privileges:

```bash
tabpipe browser click @e3 --trusted
tabpipe browser press Enter --trusted
tabpipe browser hover @e2 --trusted
tabpipe browser screenshot --full-page --out full.png
tabpipe browser upload "input[type=file]" ./report.pdf
```

---

## MCP Server (Claude Code / Codex / Cursor / Antigravity)

Start the stdio JSON-RPC 2.0 MCP server:

```bash
tabpipe mcp
```

Example `mcpServers` configuration:

```json
{
  "mcpServers": {
    "tabpipe": {
      "command": "npx",
      "args": ["-y", "tabpipe", "mcp"]
    }
  }
}
```

Exposes 4 tools: `tabpipe_status`, `tabpipe_browser` (with default cookie-secret redaction), `tabpipe_list_adapters` (supports keyword filtering), and `tabpipe_run_adapter` (with `confirmWrite` guard for mutating adapters).

---

## Build Mozilla AMO Package

```bash
npm run check
```

Runs TypeScript typechecking, full unit & regression test suites, and deterministic pure-Node packaging (`scripts/build-extension.mjs`), producing `dist-extension/tabpipe-firefox-0.2.0.xpi` and `dist-extension/tabpipe-firefox-0.2.0-source.zip`.

---

## Security & AMO Compliance

- **Hardened Loopback Transport**: Binds strictly to `127.0.0.1` with DNS-rebinding `Host` header validation, HTTP/WebSocket `Origin` verification (`moz-extension://` / `chrome-extension://`), and a constant-time 48-char hex Bearer token (`0600` permissions).
- **Domain Policy & Write Gate**: Per-domain allow/block controls (`tabpipe policy show|allow|block|mode`), HTTP(S)-only scheme enforcement across both newly navigated and pre-existing tabs, explicit `--yes` confirmation for `access: "write"` adapters, and a 1-click Pause kill switch in the Firefox popup.
- **100% AMO-Compliant MV3 Extension**: Zero `eval()`, zero `new Function()`, zero `innerHTML`, and zero remote code execution inside `extension/`. Declares `data_collection_permissions: { required: ["none"] }` for Firefox 140.0+.
- **Sandboxed Adapter Engine**: Safe recursive-descent expression evaluator (supporting optional chaining `?.` and array literals) for declarative YAML pipelines and OpenCLI-compatible (`tabpipe/compat/opencli`) TypeScript adapters.

---

## Homepage & License

- **Homepage**: [https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- **License**: [MIT License](LICENSE) © 2026 [showhoo](https://github.com/showhoo)

## Maintainer

<p>
  <a href="https://isot.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://isot.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://isot.si/assets/brand/badge-maintained-light.svg">
      <img alt="Powered by isot.si" src="https://isot.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
