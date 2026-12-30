const STRINGS = {
  en: {
    brandTitle: "TabPipe",
    subtitle: "Firefox Zero-Restart CLI Bridge",
    statusConnected: "Connected",
    statusPaused: "Paused",
    statusOffline: "Offline",
    statusConnecting: "Connecting",
    lblTabHeading: "Current Tab",
    scopeReady: "Bridgeable",
    scopeRestricted: "System Page",
    scopePaused: "Paused",
    lblEndpoint: "Loopback",
    lblLeases: "Leased Tabs",
    release: "Release",
    lblActivity: "Bridge Activity",
    activityIdle: (n) => `Idle (${n} calls)`,
    activityLast: (method, count) => `${method} (${count} calls)`,
    pairTitle: "Pair from terminal in one step",
    pairHint: "Run this command to start the local daemon and link Firefox automatically:",
    copy: "Copy",
    copied: "Copied",
    lblDrawer: "Daemon & Token Settings",
    lblPort: "Local Daemon Port (127.0.0.1)",
    lblToken: "Pairing Token",
    tokenPlaceholder: "Paste 48-char hex token from tabpipe daemon token",
    show: "Show",
    hide: "Hide",
    connect: "Save & Connect",
    connecting: "Connecting...",
    pause: "Pause Bridge",
    resume: "Resume Bridge",
    disconnect: "Disconnect",
    langToggle: "中文",
    errNoToken: "No pairing token configured yet. Run `tabpipe pair` in your terminal.",
    errUnreachable: (port) => `Cannot reach local TabPipe daemon at 127.0.0.1:${port}. Run \`tabpipe daemon start\` or \`tabpipe pair\`.`,
  },
  zh: {
    brandTitle: "页流 TabPipe",
    subtitle: "Firefox 免重启命令行与 AI 桥接",
    statusConnected: "已连接",
    statusPaused: "已暂停",
    statusOffline: "未连接",
    statusConnecting: "连接中",
    lblTabHeading: "当前标签页",
    scopeReady: "可桥接",
    scopeRestricted: "浏览器内页",
    scopePaused: "已暂停接入",
    lblEndpoint: "本地回环",
    lblLeases: "租约标签页",
    release: "一键释放",
    lblActivity: "桥接活动",
    activityIdle: (n) => `空闲（累计 ${n} 次调用）`,
    activityLast: (method, count) => `${method}（累计 ${count} 次）`,
    pairTitle: "终端一步自动配对",
    pairHint: "终端执行以下命令，自动拉起守护进程并绑定 Firefox：",
    copy: "复制",
    copied: "已复制",
    lblDrawer: "守护端口与配对令牌设置",
    lblPort: "本地守护端口 (127.0.0.1)",
    lblToken: "配对令牌 (tabpipe daemon token)",
    tokenPlaceholder: "粘贴 48 位十六进制配对令牌",
    show: "显示",
    hide: "隐藏",
    connect: "保存并连接",
    connecting: "正在连接…",
    pause: "暂停桥接",
    resume: "恢复桥接",
    disconnect: "断开",
    langToggle: "EN",
    errNoToken: "尚未配置配对令牌，请在终端运行 tabpipe pair 一键完成绑定。",
    errUnreachable: (port) => `无法连接本地守护进程 127.0.0.1:${port}，请先在终端执行 tabpipe daemon start 或 tabpipe pair。`,
  },
};

let lang = navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";
let latestState = null;
let activeTabSnapshot = null;
let drawerTouchedByUser = false;
let tokenRevealed = false;
let isConnecting = false;

function formatError(s, t) {
  if (!s.lastError && !s.lastErrorCode) return "";
  if (s.lastErrorCode === "NO_TOKEN") {
    return s.token ? "" : t.errNoToken;
  }
  if (s.lastErrorCode === "DAEMON_UNREACHABLE") {
    return t.errUnreachable(s.port || 19480);
  }
  return s.lastError || "";
}

function summarizeTabHost(activeTab) {
  if (!activeTab || !activeTab.url) return "—";
  try {
    const u = new URL(activeTab.url);
    if (u.protocol === "http:" || u.protocol === "https:") {
      return u.host;
    }
    return `${u.protocol}//${u.pathname.slice(0, 22)}`;
  } catch {
    return activeTab.url.slice(0, 28);
  }
}

function render(s) {
  latestState = s;
  if (s.activeTab !== undefined) {
    activeTabSnapshot = s.activeTab;
  }
  const t = STRINGS[lang];
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";

  document.getElementById("brandTitle").textContent = t.brandTitle;
  document.getElementById("versionTag").textContent = `v${s.version || "0.2.0"}`;
  document.getElementById("subtitle").textContent = t.subtitle;

  const badge = document.getElementById("statusBadge");
  const statusText = document.getElementById("statusText");
  badge.className = "status-pill";
  if (isConnecting) {
    statusText.textContent = t.statusConnecting;
  } else if (s.paused) {
    badge.classList.add("paused");
    statusText.textContent = t.statusPaused;
  } else if (s.connected) {
    badge.classList.add("on");
    statusText.textContent = t.statusConnected;
  } else {
    statusText.textContent = t.statusOffline;
  }

  // Active tab summary
  document.getElementById("lblTabHeading").textContent = t.lblTabHeading;
  document.getElementById("valTabHost").textContent = summarizeTabHost(activeTabSnapshot);
  const scopeChip = document.getElementById("valTabScope");
  scopeChip.className = "chip";
  if (s.paused) {
    scopeChip.classList.add("restricted");
    scopeChip.textContent = t.scopePaused;
  } else if (activeTabSnapshot && activeTabSnapshot.bridgeable) {
    scopeChip.classList.add("ready");
    scopeChip.textContent = t.scopeReady;
  } else {
    scopeChip.classList.add("restricted");
    scopeChip.textContent = t.scopeRestricted;
  }

  // Telemetry metrics
  const port = s.port || 19480;
  document.getElementById("lblEndpoint").textContent = t.lblEndpoint;
  document.getElementById("valEndpoint").textContent = `127.0.0.1:${port}`;

  const leaseCount = Array.isArray(s.activeLeasedTabs) ? s.activeLeasedTabs.length : 0;
  document.getElementById("lblLeases").textContent = t.lblLeases;
  document.getElementById("valLeases").textContent = String(leaseCount);
  const releaseBtn = document.getElementById("releaseBtn");
  releaseBtn.textContent = t.release;
  releaseBtn.hidden = leaseCount === 0;

  document.getElementById("lblActivity").textContent = t.lblActivity;
  const rpcCount = Number(s.rpcCount || 0);
  document.getElementById("valActivity").textContent = s.lastRpcMethod
    ? t.activityLast(s.lastRpcMethod, rpcCount)
    : t.activityIdle(rpcCount);

  // Connected quick controls vs onboarding callout
  const connectedControls = document.getElementById("connectedControls");
  connectedControls.hidden = !s.connected && !s.paused;

  const pauseBtn = document.getElementById("pauseBtn");
  pauseBtn.textContent = s.paused ? t.resume : t.pause;
  pauseBtn.classList.toggle("is-paused", Boolean(s.paused));

  document.getElementById("disconnectBtn").textContent = t.disconnect;

  const pairCallout = document.getElementById("pairCallout");
  pairCallout.hidden = Boolean(s.connected);
  document.getElementById("pairTitle").textContent = t.pairTitle;
  document.getElementById("pairHint").textContent = t.pairHint;
  const copyBtn = document.getElementById("copyCmdBtn");
  if (!copyBtn.classList.contains("copied")) {
    document.getElementById("copyCmdText").textContent = t.copy;
  }

  // Collapsible settings drawer: auto-collapse when connected unless user manually toggled it
  const drawer = document.getElementById("configDrawer");
  if (!drawerTouchedByUser) {
    drawer.open = !s.connected;
  }
  document.getElementById("lblDrawer").textContent = t.lblDrawer;
  document.getElementById("lblPort").textContent = t.lblPort;
  document.getElementById("lblToken").textContent = t.lblToken;

  const portInput = document.getElementById("portInput");
  if (document.activeElement !== portInput) {
    portInput.value = String(port);
  }
  const tokenInput = document.getElementById("tokenInput");
  tokenInput.placeholder = t.tokenPlaceholder;
  if (s.token && document.activeElement !== tokenInput) {
    tokenInput.value = s.token;
  }

  const toggleTokenBtn = document.getElementById("toggleTokenBtn");
  toggleTokenBtn.textContent = tokenRevealed ? t.hide : t.show;
  toggleTokenBtn.setAttribute("aria-pressed", tokenRevealed ? "true" : "false");
  tokenInput.type = tokenRevealed ? "text" : "password";

  const connectBtn = document.getElementById("connectBtn");
  connectBtn.disabled = isConnecting;
  connectBtn.textContent = isConnecting ? t.connecting : t.connect;

  document.getElementById("langBtn").textContent = t.langToggle;

  // Error banner (hide redundant NO_TOKEN alert when onboarding callout is already visible)
  const errEl = document.getElementById("errorText");
  const errMsg = s.lastErrorCode === "NO_TOKEN" ? "" : formatError(s, t);
  if (errMsg) {
    errEl.hidden = false;
    errEl.textContent = errMsg;
  } else {
    errEl.hidden = true;
    errEl.textContent = "";
  }
}

async function init() {
  try {
    const stored = await browser.storage.local.get(["uiLang"]);
    if (stored.uiLang === "zh" || stored.uiLang === "en") {
      lang = stored.uiLang;
    }
  } catch {
    // ignore storage lookup failure
  }
  const s = await browser.runtime.sendMessage({ type: "popup_get_state" });
  render(s);
}

document.getElementById("configDrawer").addEventListener("toggle", () => {
  drawerTouchedByUser = true;
});

document.getElementById("toggleTokenBtn").addEventListener("click", () => {
  tokenRevealed = !tokenRevealed;
  if (latestState) render(latestState);
});

document.getElementById("copyCmdBtn").addEventListener("click", async () => {
  const t = STRINGS[lang];
  const btn = document.getElementById("copyCmdBtn");
  const label = document.getElementById("copyCmdText");
  try {
    await navigator.clipboard.writeText("tabpipe pair");
    btn.classList.add("copied");
    label.textContent = t.copied;
    setTimeout(() => {
      btn.classList.remove("copied");
      label.textContent = STRINGS[lang].copy;
    }, 1800);
  } catch {
    // fallback if clipboard permission denied
  }
});

document.getElementById("connectBtn").addEventListener("click", async () => {
  const port = Number(document.getElementById("portInput").value) || 19480;
  const token = document.getElementById("tokenInput").value.trim();
  isConnecting = true;
  if (latestState) render(latestState);
  try {
    const s = await browser.runtime.sendMessage({ type: "popup_save_and_connect", port, token });
    isConnecting = false;
    if (s.connected) drawerTouchedByUser = false;
    render(s);
  } catch {
    isConnecting = false;
    if (latestState) render(latestState);
  }
});

document.getElementById("pauseBtn").addEventListener("click", async () => {
  const s = await browser.runtime.sendMessage({ type: "popup_toggle_pause" });
  render(s);
});

document.getElementById("disconnectBtn").addEventListener("click", async () => {
  drawerTouchedByUser = false;
  const s = await browser.runtime.sendMessage({ type: "popup_disconnect" });
  render(s);
});

document.getElementById("releaseBtn").addEventListener("click", async () => {
  const s = await browser.runtime.sendMessage({ type: "popup_release_leases" });
  render(s);
});

document.getElementById("langBtn").addEventListener("click", () => {
  lang = lang === "en" ? "zh" : "en";
  browser.storage.local.set({ uiLang: lang }).catch(() => {});
  if (latestState) render(latestState);
});

browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "state_changed" && msg.state && !isConnecting) {
    render(msg.state);
  }
});

init().catch(() => {});
