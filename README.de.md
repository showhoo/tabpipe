<p align="center"><img src="assets/logo.svg" width="108" alt="TabPipe"></p>

<h1 align="center">TabPipe (页流)</h1>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <b><a href="README.de.md">Deutsch</a></b> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a></p>

> **Verbinden Sie jeden eingeloggten Firefox-Tab sicher mit Ihrem Terminal, Ihren Shell-Skripten und KI-Agenten.**

**TabPipe** (`tabpipe@isot.si`) ist eine in Clean-Room-Architektur entwickelte, Firefox-zentrierte Browser-Automatisierungs-CLI mit lokalem Loopback-Daemon, MCP-Server und einer vollständig Mozilla-AMO-konformen Manifest-V3-Erweiterung auf Basis einer **adaptiven Dual-Engine-Architektur**:

| Engine | Transport | Browser-Neustart? | Funktionen |
|---|---|---|---|
| **Engine 1 (Standard)** | Firefox MV3 Event Page + Authentifiziertes Loopback-WS (`127.0.0.1`, 20s-Heartbeat, DNS-Rebinding-Schutz) | **Kein Neustart** | 22 Browser-Primitive (`tabs`, `open`, `close`, `focus`, `back`, `forward`, `reload`, FF 139+ `group`, `navigate`, `@e1/@e2` `snapshot` inkl. Open-Shadow-DOM-Traversierung, `click`, `fill`, `hover`, `select`, `press`, `scroll`, `wait`, `text`, authentifiziertes Same-Origin-`fetch`, `cookies`, Vorder-/Hintergrund-Tab-`screenshot`), referenzgezählte Tab-Leases, semantisches Markdown `page read/links/tables/meta` |
| **Engine 2 (Auto-Upgrade)** | Firefox WebDriver BiDi (`--remote-debugging-port 9223`) mit automatischer TabID-↔-BrowsingContext-Übersetzung | Optional (Opt-in) | Echte Hardware-nahe `isTrusted=true` Maus-/Tastatureingaben (`--trusted`), native Datei-Uploads (`upload`), ganzseitige Dokument-Screenshots (`--full-page`), uneingeschränktes JS `eval` |

---

## Integrierte Website-Adapter (42 Namensräume · 83 Befehle)

### 1. Industrielle Beschaffung, Ausschreibungen & Unternehmensregister (8 Namensräume)
| Namensraum | Befehle | Modus | Beschreibung |
|---|---|---|---|
| `1688` | `search`, `offer` | Firefox-Sitzung | 1688 B2B-Lieferantensuche (inkl. Lazy-Load-Scroll-Hydrierung) und Staffelpreis-/MOQ-Extraktion |
| `qcc` | `search`, `company` | Firefox-Sitzung | QCC (企查查) Unternehmensbonität, USCC-Kennung & Sozialversicherungs-Mitarbeiterzahl |
| `tianyancha` | `search` | Firefox-Sitzung | Tianyancha (天眼查) Handelsregistersuche |
| `cg95306` | `notices`, `detail` | Firefox-Sitzung | China Railway Beschaffungs- & Ausschreibungsbekanntmachungen (`cg.95306.cn`) |
| `cebpub` | `search` | Firefox-Sitzung | Nationale Plattform für öffentliche Ausschreibungen und Vergaben |
| `jd` | `search` | Firefox-Sitzung | JD.com Industrie- & Einzelhandels-Preisvergleich in Echtzeit |
| `taobao` | `search` | Firefox-Sitzung | Taobao / Tmall Produkt- und Shop-Suche |
| `amazon` | `search`, `product` | Firefox-Sitzung | Amazon ASIN, Preis, Bewertung, Rezensionsanzahl & 5-Punkte-Spezifikationen |

### 2. Internationales Marketing & Tech-Communities (12 Namensräume)
| Namensraum | Befehle | Modus | Beschreibung |
|---|---|---|---|
| `producthunt` | `today`, `search` | Öffentlich + Sitzung | Tägliche Product-Hunt-Launches & Produktsuche |
| `youtube` | `search`, `video`, `transcript`, `comments` | Firefox-Sitzung | Video-Metadaten, zeitcodierte Untertitel-Extraktion (`transcript`), Top-Kommentare |
| `linkedin` | `search`, `company` | Firefox-Sitzung | B2B-Content-Suche & Unternehmensprofil-Übersicht |
| `tiktok` | `search`, `profile` | Firefox-Sitzung | TikTok-Videosuche & Creator-Engagement-Metriken |
| `x` | `timeline`, `search`, `profile` | Firefox-Sitzung | X / Twitter Home-Timeline, Suche und Profil-Beiträge |
| `reddit` | `hot`, `search`, `post` | Auto (HTTP + Sitzung) | Subreddit-Hot-Feeds, Suche sowie Beitrag + Top-Kommentare |
| `devto` | `top`, `article` | Öffentliche API | Beliebte dev.to-Fachartikel und vollständiger Markdown-Reader |
| `medium` | `tag`, `read` | Öffentliches RSS + Sitzung | Medium-Themenfeeds und eingeloggter Volltext-Reader |
| `bluesky` | `feed` | Öffentliche AT-API | Öffentlicher Bluesky-Autorenfeed und Interaktionsdaten |
| `pinterest` | `search` | Firefox-Sitzung | Visuelle Pinterest-Pins & Suche nach ausgehenden Links |
| `gsc` | `queries` | Firefox-Sitzung | Export der Top-Suchanfragen aus der Google Search Console |
| `hackernews` | `top`, `new` | Öffentliche API | Top- und neueste Beiträge auf Hacker News |

### 3. KI-Arbeitsbereiche (Chat-Export) & Content / Wissensmanagement (15 Namensräume)
| Namensraum | Befehle | Modus | Beschreibung |
|---|---|---|---|
| `chatgpt` | `export`, `conversations` | Firefox-Sitzung | Mehrstufiger ChatGPT-Konversationsexport (`turn`, `role`, `content`) |
| `claude` | `export` | Firefox-Sitzung | Mehrstufiger Claude.ai-Konversationsexport |
| `gemini` | `export` | Firefox-Sitzung | Mehrstufiger Google-Gemini-Konversationsexport |
| `deepseek` | `export` | Firefox-Sitzung | DeepSeek-Konversations- & Reasoning-Export |
| `kimi` | `export` | Firefox-Sitzung | Kimi-Chat-Konversationsexport |
| `weixin` | `read`, `search` | Firefox-Sitzung | WeChat Official Account (`mp.weixin.qq.com`) Artikel-Reader & Suche |
| `douyin` | `hot`, `search` | Firefox-Sitzung | Douyin Echtzeit-Trends und Videosuche |
| `weibo` | `hot`, `search` | Öffentlich + Sitzung | Weibo Echtzeit-Trends und Beitragssuche |
| `feishu` | `doc`, `minutes` | Firefox-Sitzung | Feishu / Lark Dokument-Reader & Protokollexport mit Sprecher-Zeitstempeln |
| `weread` | `search`, `shelf` | Öffentlich + Sitzung | WeRead Buchsuche und persönliches Bücherregal |
| `juejin` | `hot` | Öffentliche API | Beliebte Entwicklerartikel auf Juejin |
| `bilibili` | `hot`, `video`, `search` | Öffentlich + Sitzung | Bilibili-Trends, BV-Statistiken und eingeloggte Videosuche |
| `xiaohongshu` | `feed`, `search` | Firefox-Sitzung | Xiaohongshu (RedNote) Explore-Feed und Schlagwortsuche |
| `zhihu` | `hot`, `search` | Firefox-Sitzung | Zhihu-Trendliste und Q&A-Suche |
| `v2ex` | `hot`, `latest` | Öffentliche API | Beliebte und neueste Entwicklerthemen auf V2EX |

### 4. Store-Intelligence für Entwickler & Universelle Web-Utilities (7 Namensräume)
| Namensraum | Befehle | Modus | Beschreibung |
|---|---|---|---|
| `amo` | `search`, `info`, `reviews` | Öffentliche API | Mozilla Firefox Add-ons tägliche Nutzer, Bewertungen, Android-Parität & Rezensionen |
| `cws` | `search`, `info` | Öffentliches HTTP | Chrome Web Store Bewertungen, Rezensionsanzahl, Nutzerbasis & Update-Daten |
| `npm` | `search`, `info` | Öffentliche API | npm-Paketsuche, Abhängigkeiten & 30-Tage-Downloadzahlen |
| `pypi` | `info` | Öffentliche API | Python-PyPI-Metadaten, Lizenz & Versionsanforderungen |
| `github` | `trending`, `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | Öffentlich + Sitzung | GitHub Trending, Repo-/Issue-/PR-Inspektion & eingeloggte Benachrichtigungen |
| `arxiv` | `search` | Öffentliche API | Aktuelle arXiv-Preprints über den offiziellen Atom-Feed |
| `page` | `read`, `links`, `tables`, `meta` | Firefox-Sitzung | Semantischer DOM-zu-Markdown-Reader, Link-Extraktor, HTML-Tabellen -> CSV/JSON, SEO/JSON-LD-Audit |

---

## Schnellstart

Erfordert **Node.js >= 22.0.0**:

```bash
npm install
npm run build

# Öffentliche Website-Adapter funktionieren sofort (kein Browser erforderlich)
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters search export
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# Umgebung, Engine 1 & Engine 2 sowie Sicherheitsrichtlinien prüfen
node dist/cli/main.js doctor
```

---

## Firefox verbinden (Engine 1 — Kein Neustart)

1. Laden Sie [`extension/manifest.json`](extension/manifest.json) temporär über `about:debugging#/runtime/this-firefox` (oder installieren Sie `dist-extension/tabpipe-firefox-0.2.0.xpi` aus `npm run ext:build`).
2. Starten Sie das 1-Klick-Pairing (öffnet automatisch die lokale `/pair`-Handshake-Seite in Firefox; alternativ `tabpipe daemon token` in das **TabPipe**-Popup einfügen):
   ```bash
   tabpipe pair
   ```
3. Steuern und extrahieren Sie eingeloggte Firefox-Tabs direkt im Terminal (`--out <Datei>` erkennt `.md`, `.csv`, `.json`, `.yaml` oder `.ndjson` automatisch mit bis zu 16.000 Zeichen pro Zelle):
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

   # Eigene deklarative YAML-Adapter erstellen und statisch prüfen
   tabpipe adapters init myportal notices --browser
   tabpipe adapters validate ~/.config/tabpipe/adapters/myportal-notices.yaml
   ```

---

## Engine 2 freischalten (WebDriver BiDi — Optional)

Starten Sie Firefox mit `--remote-debugging-port 9223` (oder setzen Sie `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session`). Der adaptive Router von TabPipe übersetzt Tab-IDs automatisch und wechselt nahtlos auf Engine 2:

```bash
tabpipe browser click @e3 --trusted
tabpipe browser press Enter --trusted
tabpipe browser hover @e2 --trusted
tabpipe browser screenshot --full-page --out full.png
tabpipe browser upload "input[type=file]" ./report.pdf
```

---

## MCP-Server (Claude Code / Codex / Cursor / Antigravity)

Starten Sie den stdio JSON-RPC 2.0 MCP-Server:

```bash
tabpipe mcp
```

Beispiel für `mcpServers`:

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

Stellt 4 Tools bereit: `tabpipe_status`, `tabpipe_browser` (mit standardmäßiger Schwärzung von Cookie-Geheimnissen), `tabpipe_list_adapters` (inkl. Schlagwortfilter) und `tabpipe_run_adapter` (mit `confirmWrite`-Schutz für schreibende Adapter).

---

## Mozilla-AMO-Paket bauen

```bash
npm run check
```

Führt TypeScript-Typprüfung, sämtliche Unit- und Regressionstests sowie den deterministischen Node-Packager (`scripts/build-extension.mjs`) aus und erzeugt `dist-extension/tabpipe-firefox-0.2.0.xpi` sowie `dist-extension/tabpipe-firefox-0.2.0-source.zip`.

---

## Sicherheit & AMO-Konformität

- **Gehärteter Loopback-Transport**: Bindet strikt an `127.0.0.1` mit `Host`-Header-Prüfung gegen DNS-Rebinding, HTTP/WebSocket-`Origin`-Verifikation (`moz-extension://` / `chrome-extension://`) und zeitkonstantem 48-Zeichen-Hex-Bearer-Token (`0600`-Dateirechte).
- **Domain-Richtlinien & Schreibschutz**: Domain-Allow/Block-Regeln (`tabpipe policy show|allow|block|mode`), strikte HTTP(S)-Prüfung auch für bereits geöffnete Tabs, explizite `--yes`-Bestätigung für `access: "write"`-Adapter und 1-Klick-Pause-Schalter im Firefox-Popup.
- **100 % AMO-konforme MV3-Erweiterung**: Kein `eval()`, kein `new Function()`, kein `innerHTML` und kein Nachladen von Remote-Code in `extension/`. Deklariert `data_collection_permissions: { required: ["none"] }` für Firefox 140.0+.
- **Sandboxed Expression Engine**: Sicherer Recursive-Descent-Auswerter (inkl. Optional Chaining `?.` und Array-Literalen) für deklarative YAML-Pipelines und OpenCLI-kompatible (`tabpipe/compat/opencli`) Adapter.

---

## Homepage & Lizenz

- **Homepage**: [https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- **Lizenz**: [MIT License](LICENSE) © 2026 [showhoo](https://github.com/showhoo)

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
