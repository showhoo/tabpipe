<p align="center"><img src="assets/logo.svg" width="108" alt="TabPipe"></p>

<h1 align="center">TabPipe (页流)</h1>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <b><a href="README.ja.md">日本語</a></b> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a></p>

> **ログイン済みの Firefox タブを、ターミナル・シェルスクリプト・AI エージェントへ安全にパイプ接続。**

**TabPipe**（`tabpipe@isot.si`）は、Firefox ファーストでクリーンルーム設計されたブラウザ自動化 CLI、ローカルループバックデーモン、MCP サーバー、および Mozilla AMO 審査基準に完全準拠した Manifest V3 拡張機能です。中核には **デュアルエンジン適応型アーキテクチャ** を採用しています。

| エンジン | トランスポート | ブラウザ再起動 | 主な機能 |
|---|---|---|---|
| **Engine 1（デフォルト）** | Firefox MV3 Event Page + 認証付きループバック WS（`127.0.0.1`、20 秒ハートビート、DNS リバインディング防御） | **再起動不要** | 22 種類のブラウザ操作プリミティブ（`tabs`、`open`、`close`、`focus`、`back`、`forward`、`reload`、FF 139+ `group`、`navigate`、Open Shadow DOM 透過 `@e1/@e2` `snapshot`、`click`、`fill`、`hover`、`select`、`press`、`scroll`、`wait`、`text`、同一オリジン認証付き `fetch`、`cookies`、前面/背面タブ `screenshot`）、参照カウント付きタブリース、セマンティック Markdown `page read/links/tables/meta` |
| **Engine 2（自動アップグレード）** | Firefox WebDriver BiDi（`--remote-debugging-port 9223`、TabID ↔ BrowsingContext 双方向自動変換） | 任意（オプトイン） | ハードウェアレベルの `isTrusted=true` マウス・キーボード入力（`--trusted`）、ネイティブファイルアップロード（`upload`）、ページ全体のスクリーンショット（`--full-page`）、制約なし JS `eval` |

---

## 組み込みサイトアダプター（42 名前空間 · 83 コマンド）

### 1. 産業調達・入札情報・企業信用調査（8 名前空間）
| 名前空間 | コマンド | モード | 説明 |
|---|---|---|---|
| `1688` | `search`, `offer` | Firefox セッション | 1688 B2B サプライヤー検索（遅延読み込み自動スクロール対応）と段階価格・仕様抽出 |
| `qcc` | `search`, `company` | Firefox セッション | QCC（企査査）企業信用情報・統一社会信用コード・社会保険加入者数の照会 |
| `tianyancha` | `search` | Firefox セッション | Tianyancha（天眼査）企業登記検索 |
| `cg95306` | `notices`, `detail` | Firefox セッション | 中国鉄道調達プラットフォーム（`cg.95306.cn`）入札公告検索と詳細抽出 |
| `cebpub` | `search` | Firefox セッション | 中国公共入札サービスプラットフォーム公告検索 |
| `jd` | `search` | Firefox セッション | JD.com（京東）産業・小売リアルタイム価格比較 |
| `taobao` | `search` | Firefox セッション | Taobao / Tmall 商品・ショップ検索 |
| `amazon` | `search`, `product` | Firefox セッション | Amazon ASIN・価格・評価・レビュー数・5 項目仕様の抽出 |

### 2. グローバルマーケティング & 技術コミュニティ（12 名前空間）
| 名前空間 | コマンド | モード | 説明 |
|---|---|---|---|
| `producthunt` | `today`, `search` | 公開 + セッション | Product Hunt デイリー注目プロダクト & 検索 |
| `youtube` | `search`, `video`, `transcript`, `comments` | Firefox セッション | 動画メタデータ、タイムスタンプ付き字幕抽出（`transcript`）、人気コメント |
| `linkedin` | `search`, `company` | Firefox セッション | B2B コンテンツ検索 & 企業プロフィール概要 |
| `tiktok` | `search`, `profile` | Firefox セッション | TikTok 動画検索 & クリエイター統計 |
| `x` | `timeline`, `search`, `profile` | Firefox セッション | X / Twitter ホームタイムライン、検索、ユーザー投稿 |
| `reddit` | `hot`, `search`, `post` | 自動（HTTP + セッション） | Subreddit 人気投稿、検索、スレッド本文 + 上位コメント |
| `devto` | `top`, `article` | 公開 API | dev.to 人気技術記事と全文 Markdown リーダー |
| `medium` | `tag`, `read` | 公開 RSS + セッション | Medium トピックフィードとログイン済み全文リーダー |
| `bluesky` | `feed` | 公開 AT API | Bluesky 公開フィードとエンゲージメント指標 |
| `pinterest` | `search` | Firefox セッション | Pinterest ビジュアルピン & 外部リンク検索 |
| `gsc` | `queries` | Firefox セッション | Google Search Console 上位検索クエリ表の抽出 |
| `hackernews` | `top`, `new` | 公開 API | Hacker News トップ & 新着ストーリー |

### 3. AI ワークスペース（チャット履歴エクスポート）& コンテンツ / ナレッジ（15 名前空間）
| 名前空間 | コマンド | モード | 説明 |
|---|---|---|---|
| `chatgpt` | `export`, `conversations` | Firefox セッション | ChatGPT マルチターン会話エクスポーター（`turn`, `role`, `content`） |
| `claude` | `export` | Firefox セッション | Claude.ai マルチターン会話エクスポーター |
| `gemini` | `export` | Firefox セッション | Google Gemini マルチターン会話エクスポーター |
| `deepseek` | `export` | Firefox セッション | DeepSeek 会話 & 推論プロセスエクスポーター |
| `kimi` | `export` | Firefox セッション | Kimi チャット会話エクスポーター |
| `weixin` | `read`, `search` | Firefox セッション | WeChat 公式アカウント（`mp.weixin.qq.com`）記事リーダー & 検索 |
| `douyin` | `hot`, `search` | Firefox セッション | Douyin リアルタイム急上昇ランキング & 動画検索 |
| `weibo` | `hot`, `search` | 公開 + セッション | Weibo リアルタイム検索ランキング & 投稿検索 |
| `feishu` | `doc`, `minutes` | Firefox セッション | Feishu / Lark ドキュメントリーダー & 話者タイムスタンプ付き議事録出力 |
| `weread` | `search`, `shelf` | 公開 + セッション | WeRead 書籍検索 & マイ本棚リーダー |
| `juejin` | `hot` | 公開 API | Juejin 人気開発者記事ランキング |
| `bilibili` | `hot`, `video`, `search` | 公開 + セッション | Bilibili 人気ランキング、BV 統計、ログイン検索 |
| `xiaohongshu` | `feed`, `search` | Firefox セッション | Xiaohongshu（RED）フィード & キーワード検索 |
| `zhihu` | `hot`, `search` | Firefox セッション | Zhihu ホットリスト & Q&A 検索 |
| `v2ex` | `hot`, `latest` | 公開 API | V2EX 人気 & 最新開発者トピック |

### 4. 競合・ストア分析 & 汎用ページ抽出（7 名前空間）
| 名前空間 | コマンド | モード | 説明 |
|---|---|---|---|
| `amo` | `search`, `info`, `reviews` | 公開 API | Mozilla Firefox Add-ons の日次ユーザー数、評価、Android 対応、レビュー分析 |
| `cws` | `search`, `info` | 公開 HTTP | Chrome Web Store の評価、レビュー数、ユーザー規模、更新日 |
| `npm` | `search`, `info` | 公開 API | npm パッケージ検索、依存関係、直近 30 日ダウンロード数 |
| `pypi` | `info` | 公開 API | Python PyPI パッケージメタデータ、ライセンス、対応バージョン |
| `github` | `trending`, `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | 公開 + セッション | GitHub Trending、リポジトリ/Issue/PR 詳細、ログイン通知 |
| `arxiv` | `search` | 公開 API | arXiv 公式 Atom フィードによる最新プレプリント検索 |
| `page` | `read`, `links`, `tables`, `meta` | Firefox セッション | セマンティック DOM→Markdown 記事抽出、リンク収集、HTML 表→CSV/JSON、SEO/JSON-LD 監査 |

---

## クイックスタート

動作要件：**Node.js >= 22.0.0**

```bash
npm install
npm run build

# 公開 API アダプターはブラウザ不要で即座に実行可能
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters search export
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# 環境、Engine 1 / Engine 2 の接続状態、セキュリティ設定を診断
node dist/cli/main.js doctor
```

---

## Firefox との接続（Engine 1 — 再起動不要）

1. Firefox の `about:debugging#/runtime/this-firefox` から [`extension/manifest.json`](extension/manifest.json) を一時読み込みします（または `npm run ext:build` で生成される `dist-extension/tabpipe-firefox-0.2.0.xpi` をインストール）。
2. ワンクリックペアリングを実行します（Firefox でローカル `/pair` ハンドシェイク画面が自動的に開きます。手動で **TabPipe** ポップアップへ `tabpipe daemon token` を貼り付けることも可能です）：
   ```bash
   tabpipe pair
   ```
3. ターミナルからログイン済み Firefox タブを操作・抽出します（`--out <file>` は拡張子から `.md` / `.csv` / `.json` / `.yaml` / `.ndjson` を自動判別し、最大 16,000 文字/セルまで欠損なく出力します）：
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

   # カスタム YAML アダプターの雛形生成と静的バリデーション
   tabpipe adapters init myportal notices --browser
   tabpipe adapters validate ~/.config/tabpipe/adapters/myportal-notices.yaml
   ```

---

## Engine 2 の有効化（WebDriver BiDi — 任意）

`--remote-debugging-port 9223` を付けて Firefox を起動します（または `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session` を設定）。BiDi 権限が必要な操作を実行すると、TabPipe の適応型ルーターが TabID を自動変換して Engine 2 へアップグレードします：

```bash
tabpipe browser click @e3 --trusted
tabpipe browser press Enter --trusted
tabpipe browser hover @e2 --trusted
tabpipe browser screenshot --full-page --out full.png
tabpipe browser upload "input[type=file]" ./report.pdf
```

---

## MCP サーバー（Claude Code / Codex / Cursor / Antigravity）

stdio JSON-RPC 2.0 MCP サーバーを起動します：

```bash
tabpipe mcp
```

`mcpServers` 設定例：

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

公開ツール：`tabpipe_status`、`tabpipe_browser`（デフォルトで Cookie 秘密値を自動マスク）、`tabpipe_list_adapters`（キーワード絞り込み対応）、`tabpipe_run_adapter`（書き込み系アダプターに対する `confirmWrite` 保護付き）。

---

## Mozilla AMO パッケージのビルド

```bash
npm run check
```

TypeScript 型チェック、全ユニット・回帰テスト、および外部依存ゼロの決定論的パッケージャー（`scripts/build-extension.mjs`）を実行し、`dist-extension/tabpipe-firefox-0.2.0.xpi` と `dist-extension/tabpipe-firefox-0.2.0-source.zip` を生成します。

---

## セキュリティ & AMO コンプライアンス

- **堅牢なループバック通信**：`127.0.0.1` のみにバインドし、DNS リバインディングを防ぐ `Host` ヘッダー検証、`Origin` チェック（`moz-extension://` / `chrome-extension://`）、定数時間比較による 48 文字 16 進 Bearer トークン（権限 `0600`）を実装。
- **ドメインポリシー & 書き込みゲート**：ドメイン単位の許可・遮断（`tabpipe policy show|allow|block|mode`）、既存タブを含む HTTP(S) スキーム強制、`access: "write"` アダプターでの `--yes` 明示確認、ツールバーポップアップのワンクリック一時停止（Pause）スイッチを搭載。
- **100% AMO 準拠 MV3 拡張**：`extension/` 内で `eval()`、`new Function()`、`innerHTML`、外部リモートコードを一切使用せず、Firefox 140.0+ 向けに `data_collection_permissions: { required: ["none"] }` を明示宣言。
- **サンドボックス式評価エンジン**：オプショナルチェーン `?.` や配列リテラルに対応した安全な再帰下降パーサーにより、宣言型 YAML パイプラインおよび OpenCLI 互換（`tabpipe/compat/opencli`）アダプターを実行。

---

## ホームページ & ライセンス

- **ホームページ**：[https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- **ライセンス**：[MIT License](LICENSE) © 2026 [showhoo](https://github.com/showhoo)

## メンテナー

<p>
  <a href="https://isot.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://isot.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://isot.si/assets/brand/badge-maintained-light.svg">
      <img alt="Powered by isot.si" src="https://isot.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
