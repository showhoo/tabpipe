const STRINGS = {
  en: {
    subtitle: "Browser CLI Bridge · Engine 1",
    lblEngine: "Mode",
    valEngine: "Zero-Restart",
    lblLeases: "Leased Tabs",
    lblPort: "Local Daemon Port (127.0.0.1)",
    connect: "Connect",
    pause: "Pause",
    resume: "Resume",
    langToggle: "中文",
  },
  zh: {
    subtitle: "浏览器命令行桥接 · 零重启引擎 1",
    lblEngine: "运行模式",
    valEngine: "免重启直连",
    lblLeases: "租约标签页",
    lblPort: "本地守护端口 (127.0.0.1)",
    connect: "保存并连接",
    pause: "暂停接入",
    resume: "恢复接入",
    langToggle: "EN",
  },
};

let lang = navigator.language.startsWith("zh") ? "zh" : "en";
let latestState = null;

function applyLocale() {
  const t = STRINGS[lang];
  document.getElementById("subtitle").textContent = t.subtitle;
  document.getElementById("lblEngine").textContent = t.lblEngine;
  document.getElementById("valEngine").textContent = t.valEngine;
  document.getElementById("lblLeases").textContent = t.lblLeases;
  document.getElementById("lblPort").textContent = t.lblPort;
  document.getElementById("connectBtn").textContent = t.connect;
  document.getElementById("pauseBtn").textContent = latestState?.paused ? t.resume : t.pause;
  document.getElementById("langBtn").textContent = t.langToggle;
}

function render(s) {
  latestState = s;
  const badge = document.getElementById("statusBadge");
  badge.className = "badge";
  if (s.paused) {
    badge.classList.add("paused");
    badge.textContent = lang === "zh" ? "已暂停" : "PAUSED";
  } else if (s.connected) {
    badge.classList.add("on");
    badge.textContent = lang === "zh" ? "已连接" : "CONNECTED";
  } else {
    badge.textContent = lang === "zh" ? "未连接" : "OFFLINE";
  }
  document.getElementById("valLeases").textContent = String((s.activeLeasedTabs || []).length);
  document.getElementById("portInput").value = String(s.port || 19480);
  if (s.token) document.getElementById("tokenInput").value = s.token;
  const errEl = document.getElementById("errorText");
  if (s.lastError) {
    errEl.hidden = false;
    errEl.textContent = s.lastError;
  } else {
    errEl.hidden = true;
  }
  applyLocale();
}

async function init() {
  const s = await browser.runtime.sendMessage({ type: "popup_get_state" });
  render(s);
}

document.getElementById("connectBtn").addEventListener("click", async () => {
  const port = Number(document.getElementById("portInput").value) || 19480;
  const token = document.getElementById("tokenInput").value.trim();
  const s = await browser.runtime.sendMessage({ type: "popup_save_and_connect", port, token });
  render(s);
});

document.getElementById("pauseBtn").addEventListener("click", async () => {
  const s = await browser.runtime.sendMessage({ type: "popup_toggle_pause" });
  render(s);
});

document.getElementById("langBtn").addEventListener("click", () => {
  lang = lang === "en" ? "zh" : "en";
  if (latestState) render(latestState);
});

init().catch(() => {});
