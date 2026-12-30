/**
 * TabPipe content script scoped strictly to http://127.0.0.1/pair*.
 * Only pairs when the local TabPipe daemon explicitly validated the one-time pairing nonce
 * and marked documentElement.dataset.tabpipePair === "ready".
 */
(() => {
  if (location.hostname !== "127.0.0.1" || !location.pathname.startsWith("/pair")) return;
  if (document.documentElement?.getAttribute("data-tabpipe-pair") !== "ready") return;
  const raw = location.hash.startsWith("#") ? location.hash.slice(1) : "";
  const sep = raw.indexOf(":");
  if (sep === -1) return;
  const port = Number(raw.slice(0, sep));
  const token = raw.slice(sep + 1).trim();
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[a-f0-9]{32,128}$/i.test(token)) return;

  // Scrub token from address bar immediately
  history.replaceState(null, "", `${location.pathname}?paired=1`);

  browser.runtime
    .sendMessage({ type: "popup_save_and_connect", port, token })
    .then((state) => {
      const el = document.getElementById("pair-status");
      if (el) {
        el.textContent = state && state.connected
          ? "Connected! TabPipe Firefox extension is now paired with your local CLI daemon."
          : "Token saved. Reconnecting to local TabPipe daemon...";
        el.setAttribute("data-connected", state && state.connected ? "true" : "false");
      }
    })
    .catch(() => {});
})();
