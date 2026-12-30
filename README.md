# TabPipe (页流)

> **Pipe any logged-in Firefox tab into your terminal, shell scripts, and AI agents.**

TabPipe is a clean-room, Firefox-first browser automation CLI, local loopback daemon, MCP server, and AMO-compliant MV3 extension powered by a **Dual-Engine Adaptive Architecture**:

| Engine | Transport | Browser Restart? | Capabilities |
|---|---|---|---|
| **Engine 1 (Default)** | Firefox MV3 Event Page + Authenticated Loopback WS (`127.0.0.1`) | **Zero restart** | Tabs, tab groups (FF 139+), navigation, `@e1/@e2` DOM snapshots, synthetic click/fill, authenticated same-origin `fetch`, cookies, viewport screenshots, static `page read/links/tables/meta` |
| **Engine 2 (Auto-Upgrade)** | Firefox WebDriver BiDi (`--remote-debugging-port 9223`) | Optional opt-in | True `isTrusted=true` mouse/keyboard input (`--trusted`), native file uploads (`upload`), full-page document screenshots (`--full-page`), unrestricted JS `eval` |

## Built-in Site Adapters (12 Namespaces · 28 Commands)

| Namespace | Commands | Mode | Description |
|---|---|---|---|
| `github` | `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | Public + Firefox Session | Repo metadata, issue/PR lists & diff stats, logged-in notifications |
| `x` | `timeline`, `search`, `profile` | Firefox Session | Logged-in X / Twitter home timeline, search, and handle posts |
| `reddit` | `hot`, `search`, `post` | Auto (HTTP + Session) | Subreddit hot feeds, keyword search, and post + top comments |
| `bilibili` | `hot`, `video`, `search` | Public + Firefox Session | Bilibili popular ranking, BV video engagement stats, logged-in search |
| `xiaohongshu` | `feed`, `search` | Firefox Session | Xiaohongshu (RedNote) explore feed and keyword note discovery |
| `zhihu` | `hot`, `search` | Firefox Session | Zhihu Hot List and authenticated Q&A / column search |
| `1688` | `search`, `offer` | Firefox Session | 1688 B2B industrial supplier search and product offer details |
| `youtube` | `search` | Firefox Session | YouTube video search via live browser DOM |
| `arxiv` | `search` | Public API | Latest arXiv preprints via official Atom feed |
| `hackernews` | `top`, `new` | Public API | Hacker News top and newest stories |
| `v2ex` | `hot`, `latest` | Public API | V2EX hot and latest developer topics |
| `page` | `read`, `links`, `tables`, `meta` | Firefox Session | Clean article reader, link harvester, HTML table -> CSV/JSON, SEO/JSON-LD audit |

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

1. Start the local daemon and copy the per-install pairing token:
   ```bash
   tabpipe daemon start
   tabpipe daemon token
   ```
2. Load `extension/manifest.json` temporarily via `about:debugging#/runtime/this-firefox` (or install the built `.xpi` from `npm run ext:build`).
3. Click the **TabPipe** toolbar icon, paste the token, and click **Connect**.
4. Pipe your logged-in Firefox tabs from the terminal:
   ```bash
   tabpipe browser tabs
   tabpipe browser snapshot
   tabpipe page meta
   tabpipe page tables --format csv
   tabpipe github notifications
   ```

## Unlock Engine 2 (WebDriver BiDi — Optional)

Launch Firefox with `--remote-debugging-port 9223` (or set `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session`). TabPipe's adaptive router automatically upgrades when you run:

```bash
tabpipe browser click @e3 --trusted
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
