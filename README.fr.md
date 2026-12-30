<p align="center"><img src="assets/logo.svg" width="108" alt="TabPipe"></p>

<h1 align="center">TabPipe (页流)</h1>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <b><a href="README.fr.md">Français</a></b> · <a href="README.es.md">Español</a></p>

> **Connectez en toute sécurité n’importe quel onglet Firefox authentifié à votre terminal, vos scripts shell et vos agents IA.**

**TabPipe** (`tabpipe@isot.si`) est une CLI d’automatisation de navigateur pensée pour Firefox (conception clean-room), accompagnée d’un démon loopback local, d’un serveur MCP et d’une extension Manifest V3 entièrement conforme aux règles Mozilla AMO, propulsée par une **architecture adaptative à double moteur** :

| Moteur | Transport | Redémarrage requis ? | Capacités |
|---|---|---|---|
| **Engine 1 (Par défaut)** | Event Page Firefox MV3 + WebSocket loopback authentifié (`127.0.0.1`, heartbeat 20 s, protection DNS-rebinding) | **Zéro redémarrage** | 22 primitives navigateur (`tabs`, `open`, `close`, `focus`, `back`, `forward`, `reload`, `group` FF 139+, `navigate`, `snapshot` `@e1/@e2` avec traversée Open Shadow DOM, `click`, `fill`, `hover`, `select`, `press`, `scroll`, `wait`, `text`, `fetch` authentifié même origine, `cookies`, `screenshot` d’onglet actif ou d’arrière-plan), baux d’onglets à comptage de références, extraction Markdown sémantique `page read/links/tables/meta` |
| **Engine 2 (Auto-Upgrade)** | Firefox WebDriver BiDi (`--remote-debugging-port 9223`) avec traduction bidirectionnelle TabID ↔ BrowsingContext | Optionnel (opt-in) | Entrées souris/clavier matérielles `isTrusted=true` (`--trusted`), téléversement natif de fichiers (`upload`), captures pleine page (`--full-page`), `eval` JS sans restriction |

---

## Adaptateurs de sites intégrés (42 espaces de noms · 83 commandes)

### 1. Sourcing industriel, appels d’offres & vérification d’entreprises (8 espaces de noms)
| Espace de noms | Commandes | Mode | Description |
|---|---|---|---|
| `1688` | `search`, `offer` | Session Firefox | Recherche de fournisseurs B2B 1688 (avec défilement lazy-load) et paliers tarifaires / MOQ |
| `qcc` | `search`, `company` | Session Firefox | Crédit d’entreprise QCC (企查查), code USCC et effectifs assurés |
| `tianyancha` | `search` | Session Firefox | Recherche au registre des entreprises Tianyancha (天眼查) |
| `cg95306` | `notices`, `detail` | Session Firefox | Avis d’appels d’offres ferroviaires China Railway (`cg.95306.cn`) |
| `cebpub` | `search` | Session Firefox | Plateforme nationale chinoise d’appels d’offres publics |
| `jd` | `search` | Session Firefox | Comparaison de prix industriels et retail en direct sur JD.com |
| `taobao` | `search` | Session Firefox | Recherche de produits et boutiques Taobao / Tmall |
| `amazon` | `search`, `product` | Session Firefox | ASIN Amazon, prix, note, nombre d’avis et fiche 5 points |

### 2. Marketing international & communautés tech (12 espaces de noms)
| Espace de noms | Commandes | Mode | Description |
|---|---|---|---|
| `producthunt` | `today`, `search` | Public + Session | Lancements quotidiens Product Hunt et recherche de produits |
| `youtube` | `search`, `video`, `transcript`, `comments` | Session Firefox | Métadonnées vidéo, sous-titres horodatés (`transcript`) et meilleurs commentaires |
| `linkedin` | `search`, `company` | Session Firefox | Recherche B2B LinkedIn et synthèse de page entreprise |
| `tiktok` | `search`, `profile` | Session Firefox | Recherche vidéo TikTok et statistiques d’engagement créateur |
| `x` | `timeline`, `search`, `profile` | Session Firefox | Fil d’accueil X / Twitter, recherche et publications d’un compte |
| `reddit` | `hot`, `search`, `post` | Auto (HTTP + Session) | Fils populaires Subreddit, recherche et publication + meilleurs commentaires |
| `devto` | `top`, `article` | API publique | Articles techniques populaires dev.to et lecteur Markdown complet |
| `medium` | `tag`, `read` | RSS public + Session | Flux thématiques Medium et lecture intégrale connectée |
| `bluesky` | `feed` | API AT publique | Flux public d’auteur Bluesky et métriques d’engagement |
| `pinterest` | `search` | Session Firefox | Recherche d’épingles visuelles Pinterest et liens sortants |
| `gsc` | `queries` | Session Firefox | Export des requêtes de recherche Google Search Console |
| `hackernews` | `top`, `new` | API publique | Articles populaires et récents sur Hacker News |

### 3. Espaces IA (export de conversations) & contenu / productivité (15 espaces de noms)
| Espace de noms | Commandes | Mode | Description |
|---|---|---|---|
| `chatgpt` | `export`, `conversations` | Session Firefox | Export complet de conversations ChatGPT (`turn`, `role`, `content`) |
| `claude` | `export` | Session Firefox | Export de conversations multi-tours Claude.ai |
| `gemini` | `export` | Session Firefox | Export de conversations multi-tours Google Gemini |
| `deepseek` | `export` | Session Firefox | Export des conversations et chaînes de raisonnement DeepSeek |
| `kimi` | `export` | Session Firefox | Export de conversations Kimi |
| `weixin` | `read`, `search` | Session Firefox | Lecteur d’articles WeChat Official Account (`mp.weixin.qq.com`) et recherche |
| `douyin` | `hot`, `search` | Session Firefox | Tendances Douyin en temps réel et recherche vidéo |
| `weibo` | `hot`, `search` | Public + Session | Classement des tendances Weibo et recherche de billets |
| `feishu` | `doc`, `minutes` | Session Firefox | Lecteur Feishu / Lark Docs et export de transcriptions horodatées Minutes |
| `weread` | `search`, `shelf` | Public + Session | Recherche de livres WeRead et bibliothèque personnelle |
| `juejin` | `hot` | API publique | Articles développeurs populaires sur Juejin |
| `bilibili` | `hot`, `video`, `search` | Public + Session | Classement Bilibili, statistiques BV et recherche connectée |
| `xiaohongshu` | `feed`, `search` | Session Firefox | Fil d’exploration Xiaohongshu (RedNote) et recherche par mot-clé |
| `zhihu` | `hot`, `search` | Session Firefox | Tendances Zhihu et recherche Q&R authentifiée |
| `v2ex` | `hot`, `latest` | API publique | Sujets développeurs populaires et récents sur V2EX |

### 4. Veille concurrentielle des stores & utilitaires universels (7 espaces de noms)
| Espace de noms | Commandes | Mode | Description |
|---|---|---|---|
| `amo` | `search`, `info`, `reviews` | API publique | Utilisateurs quotidiens Mozilla AMO, notes, compatibilité Android et avis utilisateurs |
| `cws` | `search`, `info` | HTTP public | Notes Chrome Web Store, nombre d’avis, volume d’utilisateurs et dates de mise à jour |
| `npm` | `search`, `info` | API publique | Recherche de paquets npm, dépendances et téléchargements sur 30 jours |
| `pypi` | `info` | API publique | Métadonnées Python PyPI, licence et contraintes de version Python |
| `github` | `trending`, `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | Public + Session | Dépôts GitHub Trending, inspection repo/issue/PR et notifications connectées |
| `arxiv` | `search` | API publique | Dernières prépublications arXiv via le flux officiel Atom |
| `page` | `read`, `links`, `tables`, `meta` | Session Firefox | Lecteur sémantique DOM vers Markdown, extracteur de liens, tableaux HTML -> CSV/JSON, audit SEO/JSON-LD |

---

## Démarrage rapide

Prérequis : **Node.js >= 22.0.0**

```bash
npm install
npm run build

# Les adaptateurs publics fonctionnent immédiatement (sans navigateur)
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters search export
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# Vérifier l’environnement, l’état des moteurs 1 & 2 et la politique de sécurité
node dist/cli/main.js doctor
```

---

## Connecter Firefox (Engine 1 — Zéro redémarrage)

1. Chargez [`extension/manifest.json`](extension/manifest.json) temporairement via `about:debugging#/runtime/this-firefox` (ou installez `dist-extension/tabpipe-firefox-0.2.0.xpi` généré par `npm run ext:build`).
2. Lancez l’appairage en un clic (ouvre automatiquement la page locale `/pair` dans Firefox, ou collez `tabpipe daemon token` dans le popup **TabPipe**) :
   ```bash
   tabpipe pair
   ```
3. Pilotez et extrayez vos onglets Firefox connectés depuis le terminal (`--out <fichier>` déduit automatiquement `.md`, `.csv`, `.json`, `.yaml` ou `.ndjson` jusqu’à 16 000 caractères par cellule) :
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

   # Générer et valider statiquement vos propres adaptateurs YAML déclaratifs
   tabpipe adapters init myportal notices --browser
   tabpipe adapters validate ~/.config/tabpipe/adapters/myportal-notices.yaml
   ```

---

## Activer Engine 2 (WebDriver BiDi — Optionnel)

Lancez Firefox avec `--remote-debugging-port 9223` (ou définissez `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session`). Le routeur adaptatif de TabPipe traduit automatiquement les identifiants d’onglets et bascule vers Engine 2 dès que nécessaire :

```bash
tabpipe browser click @e3 --trusted
tabpipe browser press Enter --trusted
tabpipe browser hover @e2 --trusted
tabpipe browser screenshot --full-page --out full.png
tabpipe browser upload "input[type=file]" ./report.pdf
```

---

## Serveur MCP (Claude Code / Codex / Cursor / Antigravity)

Démarrez le serveur MCP JSON-RPC 2.0 sur stdio :

```bash
tabpipe mcp
```

Exemple de configuration `mcpServers` :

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

Expose 4 outils : `tabpipe_status`, `tabpipe_browser` (avec masquage par défaut des valeurs secrètes de cookies), `tabpipe_list_adapters` (filtrage par mot-clé) et `tabpipe_run_adapter` (avec garde `confirmWrite` pour les actions d’écriture).

---

## Construire le paquet Mozilla AMO

```bash
npm run check
```

Exécute la vérification TypeScript, la suite complète de tests unitaires et de régression, ainsi que le constructeur déterministe pur Node (`scripts/build-extension.mjs`) générant `dist-extension/tabpipe-firefox-0.2.0.xpi` et `dist-extension/tabpipe-firefox-0.2.0-source.zip`.

---

## Sécurité & conformité AMO

- **Transport loopback durci** : Écoute exclusivement sur `127.0.0.1` avec validation de l’en-tête `Host` anti-DNS-rebinding, vérification `Origin` HTTP/WebSocket (`moz-extension://` / `chrome-extension://`) et jeton Bearer hexadécimal de 48 caractères comparé en temps constant (permissions `0600`).
- **Politique de domaines & garde d’écriture** : Listes d’autorisation/blocage par domaine (`tabpipe policy show|allow|block|mode`), contrôle strict du schéma HTTP(S) y compris sur les onglets déjà ouverts, confirmation `--yes` obligatoire pour les adaptateurs `access: "write"` et bouton Pause instantané dans le popup Firefox.
- **Extension MV3 100 % conforme AMO** : Zéro `eval()`, zéro `new Function()`, zéro `innerHTML` et zéro code distant dans `extension/`. Déclare `data_collection_permissions: { required: ["none"] }` pour Firefox 140.0+.
- **Moteur d’expressions isolé (Sandbox)** : Évaluateur récursif sécurisé (supportant le chaînage optionnel `?.` et les littéraux de tableaux) pour les pipelines YAML déclaratifs et les adaptateurs compatibles OpenCLI (`tabpipe/compat/opencli`).

---

## Site officiel & licence

- **Site officiel** : [https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- **Licence** : [MIT License](LICENSE) © 2026 [showhoo](https://github.com/showhoo)

## Mainteneur

<p>
  <a href="https://isot.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://isot.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://isot.si/assets/brand/badge-maintained-light.svg">
      <img alt="Powered by isot.si" src="https://isot.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
