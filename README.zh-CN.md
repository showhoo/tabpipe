<p align="center"><img src="assets/logo.svg" width="108" alt="页流 TabPipe"></p>

<h1 align="center">页流 TabPipe</h1>

<p align="center"><a href="README.md">English</a> · <b><a href="README.zh-CN.md">简体中文</a></b> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a></p>

> **把已登录的 Firefox 标签页，安全接入本地终端、Shell 脚本与 AI Agent。**

**页流（TabPipe，`tabpipe@isot.si`）** 是一套面向 Firefox 优先设计的洁净室浏览器自动化 CLI、本地回环守护进程、MCP 服务与 100% 符合 Mozilla AMO 审核规范的 Manifest V3 扩展，核心采用 **双引擎自适应架构**：

| 引擎 | 传输层 | 是否需要重启浏览器 | 核心能力 |
|---|---|---|---|
| **引擎 1（默认）** | Firefox MV3 Event Page + 本地回环认证 WebSocket（`127.0.0.1`，20s 心跳保活，防 DNS 重绑定校验） | **零重启（即装即用）** | 22 项浏览器控制原语（`tabs`、`open`、`close`、`focus`、`back`、`forward`、`reload`、FF 139+ `group`、`navigate`、穿透开放 Shadow DOM 的 `@e1/@e2` `snapshot`、`click`、`fill`、`hover`、`select`、`press`、`scroll`、`wait`、`text`、同源登录态 `fetch`、`cookies`、前台/后台标签页 `screenshot`）、引用计数共享标签租约、语义化 Markdown `page read/links/tables/meta` |
| **引擎 2（按需自动升级）** | Firefox WebDriver BiDi（`--remote-debugging-port 9223`），内置双向 TabID ↔ BrowsingContext 自动映射 | 可选按需开启 | 真实硬件级 `isTrusted=true` 鼠标/键盘输入（`--trusted`）、原生文件选择器上传（`upload`）、整页长文档截图（`--full-page`）、无限制页面 JS `eval` |

---

## 内置高频站点适配器（42 个命名空间 · 83 条命令）

### 1. 工业寻源、招投标与企服核验（8 个命名空间）
| 命名空间 | 命令 | 运行模式 | 说明 |
|---|---|---|---|
| `1688` | `search`, `offer` | Firefox 登录态 | 1688 工业品货源搜索（支持懒加载自动滚动水合）与阶梯报价/起订量规格提取 |
| `qcc` | `search`, `company` | Firefox 登录态 | 企查查企业工商主体检索、统一社会信用代码与参保人数核验 |
| `tianyancha` | `search` | Firefox 登录态 | 天眼查企业工商注册与法人信息检索 |
| `cg95306` | `notices`, `detail` | Firefox 登录态 | 国铁采购平台（`cg.95306.cn`）招标采购公告检索与正文抽提 |
| `cebpub` | `search` | Firefox 登录态 | 中国招标投标公共服务平台全国招标公告检索 |
| `jd` | `search` | Firefox 登录态 | 京东工业品与零售商品实时比价搜索 |
| `taobao` | `search` | Firefox 登录态 | 淘宝 / 天猫商品与店铺检索 |
| `amazon` | `search`, `product` | Firefox 登录态 | 亚马逊跨境 ASIN、价格、评分、评论数与五点描述提取 |

### 2. 出海营销与技术社区矩阵（12 个命名空间）
| 命名空间 | 命令 | 运行模式 | 说明 |
|---|---|---|---|
| `producthunt` | `today`, `search` | 公共接口 + 登录态 | Product Hunt 每日精选榜单与产品检索 |
| `youtube` | `search`, `video`, `transcript`, `comments` | Firefox 登录态 | 视频元数据、带时间戳字幕提取（`transcript`）与高赞评论抓取 |
| `linkedin` | `search`, `company` | Firefox 登录态 | LinkedIn B2B 内容检索与企业主页概览 |
| `tiktok` | `search`, `profile` | Firefox 登录态 | TikTok 视频搜索与创作者互动指标 |
| `x` | `timeline`, `search`, `profile` | Firefox 登录态 | X / Twitter 首页时间线、关键词搜索与指定账号推文 |
| `reddit` | `hot`, `search`, `post` | 自适应（HTTP + 登录态） | Subreddit 热门帖、全站搜索及帖子正文与高赞评论 |
| `devto` | `top`, `article` | 公共 API | dev.to 热门技术文章榜单与全文 Markdown 阅读 |
| `medium` | `tag`, `read` | 公共 RSS + 登录态 | Medium 话题订阅流与已登录全文阅读 |
| `bluesky` | `feed` | 公共 AT API | Bluesky 公开作者动态与互动数据 |
| `pinterest` | `search` | Firefox 登录态 | Pinterest 视觉灵感图与外跳链接检索 |
| `gsc` | `queries` | Firefox 登录态 | Google Search Console 搜索词表现数据表导出 |
| `hackernews` | `top`, `new` | 公共 API | Hacker News 热门与最新技术资讯 |

### 3. AI 工作台（对话导出）与中文内容 / 知识生产力（15 个命名空间）
| 命名空间 | 命令 | 运行模式 | 说明 |
|---|---|---|---|
| `chatgpt` | `export`, `conversations` | Firefox 登录态 | ChatGPT 多轮对话无损导出（统一 `turn`、`role`、`content` 结构） |
| `claude` | `export` | Firefox 登录态 | Claude.ai 多轮对话导出 |
| `gemini` | `export` | Firefox 登录态 | Google Gemini 多轮对话导出 |
| `deepseek` | `export` | Firefox 登录态 | DeepSeek 多轮对话与深度思考过程导出 |
| `kimi` | `export` | Firefox 登录态 | Kimi 智能助手多轮对话导出 |
| `weixin` | `read`, `search` | Firefox 登录态 | 微信公众号（`mp.weixin.qq.com`）文章净读与搜狗微信搜索 |
| `douyin` | `hot`, `search` | Firefox 登录态 | 抖音实时热榜与视频关键词搜索 |
| `weibo` | `hot`, `search` | 公共接口 + 登录态 | 微博实时热搜榜与博文检索 |
| `feishu` | `doc`, `minutes` | Firefox 登录态 | 飞书云文档阅读与飞书妙记带说话人时间戳逐字稿导出 |
| `weread` | `search`, `shelf` | 公共接口 + 登录态 | 微信读书书库检索与个人书架导出 |
| `juejin` | `hot` | 公共 API | 稀土掘金热门技术文章榜 |
| `bilibili` | `hot`, `video`, `search` | 公共接口 + 登录态 | B 站热门榜、BV 视频详情统计与登录态综合搜索 |
| `xiaohongshu` | `feed`, `search` | Firefox 登录态 | 小红书发现页信息流与关键词笔记检索 |
| `zhihu` | `hot`, `search` | Firefox 登录态 | 知乎热榜与登录态高质量问答搜索 |
| `v2ex` | `hot`, `latest` | 公共 API | V2EX 最热与最新开发者主题 |

### 4. 开发者竞品与商店情报 + 通用网页提取（7 个命名空间）
| 命名空间 | 命令 | 运行模式 | 说明 |
|---|---|---|---|
| `amo` | `search`, `info`, `reviews` | 公共 API | Mozilla Firefox 扩展商店日活用户、评分、Android 兼容性与差评痛点挖掘 |
| `cws` | `search`, `info` | 公共 HTTP | Chrome 应用商店实时评分、评论数、用户量级与更新时间 |
| `npm` | `search`, `info` | 公共 API | npm 包检索、依赖树与近 30 天真实下载量 |
| `pypi` | `info` | 公共 API | Python PyPI 包元数据、开源协议与 Python 版本约束 |
| `github` | `trending`, `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | 公共接口 + 登录态 | GitHub Trending 飙升榜、仓库/Issue/PR 详情与登录态通知箱 |
| `arxiv` | `search` | 公共 API | arXiv 官方 Atom 最新论文预印本检索 |
| `page` | `read`, `links`, `tables`, `meta` | Firefox 登录态 | 通用网页去噪语义 Markdown 阅读器、全页链接采集、HTML 表格转 CSV/JSON、SEO/JSON-LD 审计 |

---

## 快速开始

环境要求：**Node.js >= 22.0.0**

```bash
npm install
npm run build

# 公共适配器无需启动浏览器即可开箱运行
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters search export
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# 诊断本地双引擎连接、令牌权限与域名安全策略
node dist/cli/main.js doctor
```

---

## 连接 Firefox（引擎 1 —— 免重启即装即用）

1. 在 Firefox 打开 `about:debugging#/runtime/this-firefox` 临时加载 [`extension/manifest.json`](extension/manifest.json)（或安装 `npm run ext:build` 生成的 `dist-extension/tabpipe-firefox-0.2.0.xpi`）。
2. 执行一键配对（自动在 Firefox 打开本地回环 `/pair` 握手页完成认证；也可将 `tabpipe daemon token` 粘贴到 **TabPipe** 工具栏弹窗）：
   ```bash
   tabpipe pair
   ```
3. 在终端直接操控与提取已登录的 Firefox 标签页（全局 `--out <文件>` 自动按扩展名推断 `.md`/`.csv`/`.json`/`.yaml`/`.ndjson`，单格保留最高 16,000 字符完整内容）：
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

   # 一键生成并静态校验自定义声明式 YAML 站点适配器
   tabpipe adapters init myportal notices --browser
   tabpipe adapters validate ~/.config/tabpipe/adapters/myportal-notices.yaml
   ```

---

## 解锁引擎 2（WebDriver BiDi —— 可选增强）

使用 `--remote-debugging-port 9223` 启动 Firefox（或设置环境变量 `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session`）。当执行高权限动作时，TabPipe 自适应路由器会自动完成 TabID 映射并平滑升级至引擎 2：

```bash
tabpipe browser click @e3 --trusted
tabpipe browser press Enter --trusted
tabpipe browser hover @e2 --trusted
tabpipe browser screenshot --full-page --out full.png
tabpipe browser upload "input[type=file]" ./report.pdf
```

---

## MCP 服务（Claude Code / Codex / Cursor / Antigravity）

启动基于 stdio JSON-RPC 2.0 的内置 MCP 服务：

```bash
tabpipe mcp
```

客户端 `mcpServers` 配置示例：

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

对外暴露 4 个标准工具：`tabpipe_status`、`tabpipe_browser`（默认自动脱敏 Cookie 密钥值）、`tabpipe_list_adapters`（支持关键词检索）与 `tabpipe_run_adapter`（写操作内置 `confirmWrite` 确认保护）。

---

## 构建 Mozilla AMO 提审包

```bash
npm run check
```

一键执行 TypeScript 类型检查、全量单元与回归测试，并通过纯 Node 零外部依赖构建脚本（`scripts/build-extension.mjs`）输出确定性字节一致的 `dist-extension/tabpipe-firefox-0.2.0.xpi` 与源码复现包 `dist-extension/tabpipe-firefox-0.2.0-source.zip`。

---

## 安全架构与 AMO 合规特性

- **加固本地回环通信**：仅绑定 `127.0.0.1`，内置防 DNS 重绑定 `Host` 头白名单、HTTP/WebSocket `Origin` 校验（仅放行 `moz-extension://` 与 `chrome-extension://`）及常量时间比对的 48 位十六进制 Bearer 令牌（`0600` 文件权限）。
- **域名策略与写操作门禁**：支持域名黑白名单控制（`tabpipe policy show|allow|block|mode`），对新打开及已存在的标签页统一强制执行 HTTP(S) 协议校验，`access: "write"` 写适配器强制要求 `--yes` 显式确认，扩展弹窗内置一键暂停（Pause）总开关。
- **100% 符合 Mozilla AMO 规范**：`extension/` 内零 `eval()`、零 `new Function()`、零 `innerHTML`、零远程代码加载；针对 Firefox 140.0+ 显式声明 `data_collection_permissions: { required: ["none"] }`。
- **沙盒化声明式表达式引擎**：内置安全递归下降表达式求值器（支持可选链 `?.` 与数组字面量），同时兼容纯声明式 YAML 管道与 OpenCLI 风格（`tabpipe/compat/opencli`）TypeScript 适配器。

---

## 主页与开源协议

- **产品主页**：[https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- **开源协议**：[MIT License](LICENSE) © 2026 [showhoo](https://github.com/showhoo)

## 维护方

<p>
  <a href="https://isot.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://isot.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://isot.si/assets/brand/badge-maintained-light.svg">
      <img alt="Powered by isot.si" src="https://isot.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
