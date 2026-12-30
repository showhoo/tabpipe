# TabPipe (页流)

> **Pipe any logged-in Firefox tab into your terminal, shell scripts, and AI agents.**

TabPipe is a clean-room, Firefox-first browser automation CLI, local loopback daemon, MCP server, and AMO-compliant MV3 extension powered by a **Dual-Engine Adaptive Architecture**:

| Engine | Transport | Browser Restart? | Capabilities |
|---|---|---|---|
| **Engine 1 (Default)** | Firefox MV3 Event Page + Authenticated Loopback WS (`127.0.0.1`) | **Zero restart** | Tabs, tab groups (FF 139+), navigation, `@e1/@e2` DOM snapshots, synthetic click/fill, authenticated same-origin `fetch`, cookies, viewport screenshots, static `page read/links/tables/meta` |
| **Engine 2 (Auto-Upgrade)** | Firefox WebDriver BiDi (`--remote-debugging-port 9223`) | Optional opt-in | True `isTrusted=true` mouse/keyboard input (`--trusted`), native file uploads (`upload`), full-page document screenshots (`--full-page`), unrestricted JS `eval` |

## Built-in Site Adapters (42 Namespaces · 83 Commands)

### 1. Industrial Sourcing, Tenders & Enterprise Credit
| Namespace | Commands | Mode | Description |
|---|---|---|---|
| `1688` | `search`, `offer` | Firefox Session | 1688 B2B industrial supplier search and tiered offer specs |
| `qcc` | `search`, `company` | Firefox Session | QCC (企查查) enterprise credit, USCC & insured headcount lookup |
| `tianyancha` | `search` | Firefox Session | Tianyancha (天眼查) enterprise registry search |
| `cg95306` | `notices`, `detail` | Firefox Session | China Railway procurement & tender bulletins (`cg.95306.cn`) |
| `cebpub` | `search` | Firefox Session | National public tender & bidding bulletin search |
| `jd` | `search` | Firefox Session | JD.com industrial & retail live price comparison |
| `taobao` | `search` | Firefox Session | Taobao / Tmall product and shop search |
| `amazon` | `search`, `product` | Firefox Session | Amazon marketplace ASIN, price, rating, reviews & 5-bullet specs |

### 2. Overseas Marketing & Tech Communities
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

### 3. AI Workspaces (Chat Exporters) & Chinese Content / Knowledge
| Namespace | Commands | Mode | Description |
|---|---|---|---|
| `chatgpt` | `export`, `conversations` | Firefox Session | Multi-turn ChatGPT conversation exporter (active tab or URL) |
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

### 4. Developer Competitor & Store Intelligence + Universal Utilities
| Namespace | Commands | Mode | Description |
|---|---|---|---|
| `amo` | `search`, `info`, `reviews` | Public API | Mozilla Firefox Add-ons live daily users, ratings, Android parity & user reviews |
| `cws` | `search`, `info` | Public HTTP | Chrome Web Store live ratings, review counts, user scale & update dates |
| `npm` | `search`, `info` | Public API | npm package search, dependencies & 30-day download counts |
| `pypi` | `info` | Public API | Python PyPI package metadata, license & Python version constraints |
| `github` | `trending`, `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | Public + Session | GitHub Trending repos, repo/issue/PR inspection & logged-in notifications |
| `arxiv` | `search` | Public API | Latest arXiv preprints via official Atom feed |
| `page` | `read`, `links`, `tables`, `meta` | Firefox Session | Universal article reader, link harvester, HTML table -> CSV/JSON, SEO/JSON-LD audit |

## Quick Start

```bash
npm install
npm run build

# Works immediately for public site adapters (no browser required)
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# Inspect environment, Engine 1 & Engine 2 status
node dist/cli/main.js doctor
```

## Connect Firefox (Engine 1 — Zero Restart)

1. Load `extension/manifest.json` temporarily via `about:debugging#/runtime/this-firefox` (or install the built `.xpi` from `npm run ext:build`).
2. Run 1-click pairing (or paste `tabpipe daemon token` into the **TabPipe** toolbar popup):
   ```bash
   tabpipe pair
   ```
3. Pipe your logged-in Firefox tabs from the terminal:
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
   tabpipe adapters init myportal notices --browser
   tabpipe adapters validate ~/.config/tabpipe/adapters/myportal-notices.yaml
   ```

## Unlock Engine 2 (WebDriver BiDi — Optional)

Launch Firefox with `--remote-debugging-port 9223` (or set `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session`). TabPipe's adaptive router automatically upgrades when you run:

```bash
tabpipe browser click @e3 --trusted
tabpipe browser press Enter --trusted
tabpipe browser hover @e2 --trusted
tabpipe browser screenshot --full-page --out full.png
tabpipe browser upload "input[type=file]" ./report.pdf
```

## MCP Server (Claude Code / Codex / Cursor / Antigravity)

```bash
tabpipe mcp
```

Exposes `tabpipe_status`, `tabpipe_browser`, `tabpipe_list_adapters`, and `tabpipe_run_adapter` over JSON-RPC 2.0 stdio.

## Security & AMO Compliance

- Loopback-only binding (`127.0.0.1`) with constant-time 48-char hex Bearer token (`0600` file permissions) and WebSocket `Origin` check (`moz-extension://` / `chrome-extension://`).
- Domain policy controls (`tabpipe policy show|allow|block|mode`), HTTP(S)-only scheme enforcement, and a 1-click Pause kill switch in the Firefox toolbar popup.
- Zero `eval()`, zero `new Function()`, and zero remote code execution inside `extension/`. Declares `data_collection_permissions: { required: ["none"] }` for Mozilla AMO.
- Sandboxed declarative expression engine for YAML and OpenCLI-compatible (`tabpipe/compat/opencli`) site adapters.

## Homepage & License

- Homepage: [https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- License: MIT
