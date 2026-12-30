# Mozilla AMO Reviewer Notes — TabPipe v0.2.0 (`tabpipe@isot.si`)

Thank you for reviewing **TabPipe — Browser CLI Bridge**! This document details our zero-build unminified extension architecture, byte-for-byte `.xpi` reproduction steps, 30-second end-to-end local testing commands, and permission justifications.

---

## 1. Zero-Transpilation Extension Source & Byte-Identical Build Reproduction

All JavaScript files inside `extension/` (`extension/background.js`, `extension/popup.js`, `extension/pair-content.js`) are **100% hand-authored, unminified, human-readable ES2022 files** with zero bundler, zero minifier, and zero external runtime libraries.

### Environment Requirements
- **Operating System**: Linux, macOS, or Windows
- **Node.js**: `>= 22.0.0` (uses Node's built-in `node:zlib` only; zero native C++, Python, or system `zip` binaries required)

### Exact Reproduction Command (Works Completely Offline)
Unpack `tabpipe-firefox-0.2.0-source.zip` into an empty directory and run:

```bash
node scripts/build-extension.mjs
```

This runs the static AMO compliance verifier and packages `extension/` deterministically (fixed DOS timestamp `1980-01-01 00:00:00`, sorted entries, raw DEFLATE level 9) into:
- `dist-extension/tabpipe-firefox-0.2.0.xpi` (byte-for-byte identical to the uploaded `.xpi`)

---

## 2. End-to-End Functional Testing Steps for Reviewers

TabPipe bridges a user's logged-in desktop Firefox 140+ session to the local `tabpipe` CLI / MCP daemon running exclusively on `127.0.0.1` (`ws://127.0.0.1:19480/ws/extension`).

### Option A — Quick Test via Published npm Package (`tabpipe@0.2.0`)
1. Install `tabpipe-firefox-0.2.0.xpi` in Firefox 140+.
2. In a terminal with Node.js 22+, run:
   ```bash
   npx -y tabpipe@0.2.0 pair
   ```
   This starts the local loopback daemon on `127.0.0.1:19480` and opens a single-use nonce-protected `http://127.0.0.1:19480/pair?nonce=...` tab in Firefox. `extension/pair-content.js` completes the handshake automatically (you can also click the **TabPipe** toolbar icon to inspect live connection telemetry, active tab scope, 1-click **Pause Bridge**, or **Disconnect**).
3. Test live browser commands from your terminal:
   ```bash
   npx -y tabpipe@0.2.0 browser tabs
   npx -y tabpipe@0.2.0 page read
   ```

### Option B — Test Completely From Git Source Repository
```bash
git clone https://github.com/showhoo/tabpipe.git
cd tabpipe
npm ci && npm run build
node dist/cli/main.js pair
node dist/cli/main.js browser tabs
```

---

## 3. Security, Privacy & `data_collection_permissions: { required: ["none"] }`

- **100% Local Loopback Only**: The extension only connects to `ws://127.0.0.1:<port>/ws/extension` (strictly validated as `127.0.0.1` in both `background.js` and `popup.js` — external hosts are rejected).
- **Zero Telemetry / Zero Cloud**: No analytics, crash reporting, remote configuration, or third-party servers exist anywhere in the codebase.
- **Zero Dynamic Code Execution**: Zero `eval()`, zero `new Function()`, zero `innerHTML` assignments, and zero remote scripts (`content_security_policy.extension_pages` is locked to `"script-src 'self'; object-src 'self'"`).
- **Mutual Local Authentication**: Requires a 48-character random hex Bearer token (`0600` local file permissions) plus daemon-side `Host` header DNS-rebinding guards and `Origin: moz-extension://...` validation.

---

## 4. Permission Justifications

- `tabs`: Lists open tabs, navigates/focuses user-requested tabs, and captures viewport/tab screenshots when explicitly invoked from the local CLI or MCP client.
- `tabGroups`: Isolates automated leased background tabs inside a dedicated `"TabPipe"` Firefox tab group (Firefox 139+) and releases them automatically when the CLI command finishes.
- `scripting`: Executes static, predefined DOM inspection functions (`@e1/@e2` accessibility snapshots, open Shadow DOM selectors, semantic Markdown extraction, HTML table parsing, synthetic form interaction, and same-origin `fetch`) on user-targeted HTTP(S) tabs. Never evaluates arbitrary dynamic script strings.
- `cookies`: Reads domain-scoped cookies only when explicitly requested by the local user (MCP mode redacts secret values to `<redacted>` by default).
- `storage`: Stores only local bridge settings (`port`, `token`, `paused` state, and `en`/`zh` UI language) in `browser.storage.local`.
- `alarms`: Schedules a periodic 30-second local alarm so the MV3 Event Page cleanly reconnects to the local `127.0.0.1` daemon after idle suspension.
- `host_permissions` (`http://*/*`, `https://*/*`): Required because TabPipe is a general-purpose user-driven browser CLI & MCP bridge (shipping 42 site adapters plus universal `tabpipe page read/tables/links/meta` across arbitrary HTTP/HTTPS sites chosen by the user, gated by local `DomainPolicy` allow/block controls and a 1-click Pause kill switch).
