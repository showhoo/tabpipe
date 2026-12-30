# 页流 TabPipe

> **把已登录的 Firefox 标签页，安全接入本地命令行、自动化脚本与 AI Agent。**

**页流（TabPipe）** 是一套面向 Firefox 优先设计的洁净室浏览器命令行桥接工具，包含本地守护进程、CLI、内置 MCP 服务与 100% 合规的 Firefox MV3 扩展，核心采用 **双引擎自适应架构**：

- **引擎 1（默认免重启扩展通道）**：通过本地回环认证 WebSocket（含 20s 心跳保活与防 DNS 重绑定校验）连接 Firefox MV3 扩展，无需重启浏览器即可使用标签页管理、FF 139+ 标签组租约引用计数隔离、`@e1/@e2` 交互快照（支持开放 Shadow DOM 穿透）、`click`/`fill`/`hover`/`select`/`press`/`scroll`/`wait` 交互原语、懒加载自动滚动水合、页面同源登录态 `fetch`、Cookie 读取、可视区截图与 `page read/links/tables/meta` 提取；扩展内**零 `eval` / 零远程代码执行**，原生满足 Mozilla AMO 审核标准。
- **引擎 2（WebDriver BiDi 按需自动升级）**：当执行 `--trusted` 真实可信鼠标/键盘输入（`click`/`fill`/`hover`/`press`）、`upload` 原生文件上传、`--full-page` 整页截图或任意 JS 表达式时，路由层自动发现并切入 Firefox WebDriver BiDi（`--remote-debugging-port 9223`）；未开启时返回清晰的一行启动指引。
- **声明式适配器与安全门禁**：支持纯声明式 `.yaml` 管道（内置沙盒表达式求值器，支持可选链 `?.` 与数组字面量）、`tabpipe/compat/opencli` 兼容垫片、写操作（`access="write"`）显式 `--yes` 防误触门禁，以及全局 `--out <文件>` 自动按扩展名无损落盘（`.md`/`.csv`/`.json`/`.yaml`/`.ndjson`）。
- **开箱即用 MCP 服务**：运行 `tabpipe mcp` 即可通过 stdio 接入 Claude Code、Codex、Cursor 或 Antigravity。

## 内置高频站点适配器（42 个命名空间 · 83 条命令）

1. **工业寻源、招投标与企服核验（8 站）**：`1688`（`search`/`offer`）、`qcc` 企查查（`search`/`company`）、`tianyancha` 天眼查（`search`）、`cg95306` 国铁采购平台（`notices`/`detail`）、`cebpub` 全国招投标公告（`search`）、`jd` 京东（`search`）、`taobao` 淘宝/天猫（`search`）、`amazon` 亚马逊跨境（`search`/`product`）。
2. **出海营销与技术社区矩阵（12 站）**：`producthunt`（`today`/`search`）、`youtube`（`search`/`video`/`transcript` 字幕抽提/`comments`）、`linkedin`（`search`/`company`）、`tiktok`（`search`/`profile`）、`x`（`timeline`/`search`/`profile`）、`reddit`（`hot`/`search`/`post`）、`devto`（`top`/`article`）、`medium`（`tag`/`read`）、`bluesky`（`feed`）、`pinterest`（`search`）、`gsc` Google Search Console（`queries`）、`hackernews`（`top`/`new`）。
3. **AI 工作台对话导出与中文内容/知识生产力（15 站）**：`chatgpt`（`export`/`conversations`）、`claude`（`export`）、`gemini`（`export`）、`deepseek`（`export`）、`kimi`（`export`）、`weixin` 微信公众号（`read`/`search`）、`douyin` 抖音（`hot`/`search`）、`weibo` 微博（`hot`/`search`）、`feishu` 飞书云文档与妙记逐字稿（`doc`/`minutes`）、`weread` 微信读书（`search`/`shelf`）、`juejin` 稀土掘金（`hot`）、`bilibili`（`hot`/`video`/`search`）、`xiaohongshu`（`feed`/`search`）、`zhihu`（`hot`/`search`）、`v2ex`（`hot`/`latest`）。
4. **开发者竞品商店情报与通用工具（7 站）**：`amo` Firefox 商店情报（`search`/`info`/`reviews` 差评痛点挖掘）、`cws` Chrome 商店实时指标（`search`/`info`）、`npm`（`search`/`info` 含 30 天真实下载量）、`pypi`（`info`）、`github`（新增 `trending` 飙升榜 + `repo`/`issues`/`issue`/`prs`/`pr`/`notifications`）、`arxiv`（`search`）、`page`（`read`/`links`/`tables`/`meta`）。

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

将自动执行 AMO 静态合规门禁（校验 `gecko.id=tabpipe@isot.si`、`strict_min_version=140.0`、`data_collection_permissions`、零 `eval`/零 `innerHTML`），并输出 `dist-extension/tabpipe-firefox-0.2.0.xpi` 与对应源码包。

- 主页：[https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- 许可：MIT
