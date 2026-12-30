# 页流 TabPipe

> **把已登录的 Firefox 标签页，安全接入本地命令行、自动化脚本与 AI Agent。**

**页流（TabPipe）** 是一套面向 Firefox 优先设计的洁净室浏览器命令行桥接工具，包含本地守护进程、CLI、内置 MCP 服务与 100% 合规的 Firefox MV3 扩展，核心采用 **双引擎自适应架构**：

- **引擎 1（默认免重启扩展通道）**：通过本地回环认证 WebSocket 连接 Firefox MV3 扩展，无需重启浏览器即可使用标签页管理、FF 139+ 标签组租约隔离、`@e1/@e2` 交互快照、页面同源登录态 `fetch`、Cookie 读取、可视区截图与 `page read/links/tables/meta` 提取；扩展内**零 `eval` / 零远程代码执行**，原生满足 Mozilla AMO 审核标准。
- **引擎 2（WebDriver BiDi 按需自动升级）**：当执行 `--trusted` 真实可信输入、`upload` 原生文件上传、`--full-page` 整页截图或任意 JS 表达式时，路由层自动发现并切入 Firefox WebDriver BiDi（`--remote-debugging-port 9223`）；未开启时返回清晰的一行启动指引。
- **声明式适配器与 OpenCLI 生态兼容**：内置 `hackernews`、`v2ex`、`github`、`page` 适配器，支持纯声明式 `.yaml` 管道（内置沙盒表达式求值器）以及 `tabpipe/compat/opencli` 兼容垫片。
- **开箱即用 MCP 服务**：运行 `tabpipe mcp` 即可通过 stdio 接入 Claude Code、Codex、Cursor 或 Antigravity。

## 内置高频站点适配器（12 个命名空间 · 28 条命令）

| 站点 | 命令 | 模式 | 说明 |
|---|---|---|---|
| `github` | `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | 公开 API + 登录态 | 仓库概览、Issue/PR 列表与变更统计、已登录通知列表 |
| `x` | `timeline`, `search`, `profile` | Firefox 登录态 | X / Twitter 首页时间线、关键词检索、指定博主推文 |
| `reddit` | `hot`, `search`, `post` | 自动（直连 + 登录态兜底） | 热门帖、关键词检索、单帖正文与高赞评论 |
| `bilibili` | `hot`, `video`, `search` | 公开 API + 登录态 | B站综合热门榜、BV 视频三连详情、登录态关键词检索 |
| `xiaohongshu` | `feed`, `search` | Firefox 登录态 | 小红书首页发现流、关键词笔记检索（带登录墙/滑块诚实提示） |
| `zhihu` | `hot`, `search` | Firefox 登录态 | 知乎热榜、综合问答与专栏检索 |
| `1688` | `search`, `offer` | Firefox 登录态 | 1688 工业品/B2B 供应商货源搜索与单品阶梯价参数读取 |
| `youtube` | `search` | Firefox 会话 | YouTube 视频检索 |
| `arxiv` | `search` | 公开 API | arXiv 最新预印本论文检索 |
| `hackernews` | `top`, `new` | 公开 API | Hacker News 热门与最新帖子 |
| `v2ex` | `hot`, `latest` | 公开 API | V2EX 热门与最新话题 |
| `page` | `read`, `links`, `tables`, `meta` | Firefox 会话 | 任意网页正文抽提、链接提取、HTML 表格转 CSV/JSON、SEO/JSON-LD 审计 |

## 快速体验

```bash
npm install
npm run check

# 公共适配器无需启动浏览器即可直接运行
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# 诊断本地双引擎与安全配置
node dist/cli/main.js doctor
```

## 构建 AMO 提审包

```bash
npm run ext:build
```

将自动执行 AMO 静态合规门禁（校验 `gecko.id=tabpipe@isot.si`、`strict_min_version=140.0`、`data_collection_permissions`、零 `eval`/零 `innerHTML`），并输出 `dist-extension/tabpipe-firefox-0.1.0.xpi` 与对应源码包。

- 主页：[https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- 许可：MIT
