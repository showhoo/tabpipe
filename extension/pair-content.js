/**
 * TabPipe content script scoped strictly to http://127.0.0.1/pair*.
 * Only pairs when the local TabPipe daemon explicitly validated the one-time pairing nonce
 * and marked documentElement.dataset.tabpipePair === "ready".
 */
(() => {
  if (location.hostname !== "127.0.0.1" || !location.pathname.startsWith("/pair")) return;
  const isZh = navigator.language.toLowerCase().startsWith("zh");
  const root = document.documentElement;
  if (isZh) root.lang = "zh-CN";

  const badgeEl = document.getElementById("pair-badge");
  const titleEl = document.getElementById("pair-title");
  const statusEl = document.getElementById("pair-status");
  const metaLabelEl = document.getElementById("pair-meta-label");
  const endpointEl = document.getElementById("pair-endpoint");
  const nextBoxEl = document.getElementById("pair-next");
  const nextLabelEl = document.getElementById("pair-next-label");
  const copyBtnEl = document.getElementById("pair-copy-btn");

  if (isZh && metaLabelEl) {
    metaLabelEl.textContent = "本地回环守护";
  }

  if (root?.getAttribute("data-tabpipe-pair") !== "ready") {
    if (isZh) {
      if (badgeEl) badgeEl.textContent = "链接已失效";
      if (titleEl) titleEl.textContent = "页流 TabPipe 配对链接无效或已过期";
      if (statusEl) statusEl.textContent = "一次性配对令牌仅有效一次（2 分钟内）。请返回终端重新运行 tabpipe pair。";
    }
    return;
  }

  const raw = location.hash.startsWith("#") ? location.hash.slice(1) : "";
  const sep = raw.indexOf(":");
  if (sep === -1) return;
  const port = Number(raw.slice(0, sep));
  const token = raw.slice(sep + 1).trim();
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[a-f0-9]{32,128}$/i.test(token)) return;

  // Scrub secret token from address bar immediately before async IPC
  history.replaceState(null, "", `${location.pathname}?paired=1`);

  if (endpointEl) endpointEl.textContent = `127.0.0.1:${port}`;
  if (isZh) {
    if (badgeEl) badgeEl.textContent = "正在握手";
    if (titleEl) titleEl.textContent = "正在连接页流 TabPipe 守护进程…";
    if (statusEl) statusEl.textContent = "正在向 Firefox 扩展写入本地回环令牌并校验 WebSocket 通道…";
  }

  if (copyBtnEl) {
    if (isZh) copyBtnEl.textContent = "复制验证命令";
    copyBtnEl.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText("tabpipe browser tabs");
        copyBtnEl.textContent = isZh ? "已复制" : "Copied";
        setTimeout(() => {
          copyBtnEl.textContent = isZh ? "复制验证命令" : "Copy command";
        }, 1800);
      } catch {
        // ignore clipboard denial
      }
    });
  }

  browser.runtime
    .sendMessage({ type: "popup_save_and_connect", port, token })
    .then((state) => {
      const ok = Boolean(state && state.connected);
      root.setAttribute("data-pair-state", ok ? "connected" : "saved");
      if (statusEl) statusEl.setAttribute("data-connected", ok ? "true" : "false");
      if (ok) {
        if (badgeEl) badgeEl.textContent = isZh ? "已连接" : "CONNECTED";
        if (titleEl) titleEl.textContent = isZh ? "页流 TabPipe 已完成 Firefox 配对" : "TabPipe is paired with Firefox";
        if (statusEl) {
          statusEl.textContent = isZh
            ? "免重启扩展通道（Engine 1）已就绪。您现在可以关闭此标签页，返回终端直接操控已登录网页。"
            : "Zero-restart extension bridge (Engine 1) is live. You can close this tab and run commands in your terminal.";
        }
        if (nextLabelEl && isZh) nextLabelEl.textContent = "在终端测试当前标签页列表：";
        if (nextBoxEl) nextBoxEl.hidden = false;
      } else {
        if (badgeEl) badgeEl.textContent = isZh ? "令牌已保存" : "TOKEN SAVED";
        if (titleEl) titleEl.textContent = isZh ? "令牌已保存，正在重连守护进程" : "Token saved — waiting for daemon";
        if (statusEl) {
          statusEl.textContent = isZh
            ? `未能立即连通 127.0.0.1:${port}，请确认本地守护进程仍在运行（tabpipe daemon status）。`
            : `Saved token for 127.0.0.1:${port}, but WebSocket did not open yet. Check \`tabpipe daemon status\`.`;
        }
      }
    })
    .catch(() => {});
})();
