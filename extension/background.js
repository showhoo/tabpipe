/**
 * TabPipe (页流) Firefox MV3 Event Page — Engine 1 (Zero-Restart Extension Bridge).
 *
 * Security & AMO compliance design:
 * - Connects strictly to loopback ws://127.0.0.1:<port>/ws/extension using user-paired Bearer token.
 * - Zero dynamic code evaluation or remote script loading. All page interactions execute
 *   fixed, auditable static functions via `browser.scripting.executeScript`.
 * - Enforces HTTP(S)-only URL validation, user Pause/Kill switch, and per-tab lease isolation.
 */

const EXTENSION_VERSION = "0.2.0";
const DEFAULT_PORT = 19480;
const KEEPALIVE_ALARM = "tabpipe-keepalive";
const CAPABILITIES = [
  "tabs",
  "navigate",
  "eval_main",
  "eval_isolated",
  "dom_snapshot",
  "synthetic_input",
  "page_fetch",
  "cookies",
  "visible_screenshot",
  "tab_groups",
];

let ws = null;
let reconnectTimer = null;
let connectPromise = null;
let lastError = "";
let lastErrorCode = "";
let tabPipeGroupId = null;
let state = {
  port: DEFAULT_PORT,
  token: "",
  paused: false,
  connected: false,
  connectedSince: null,
  rpcCount: 0,
  lastRpcMethod: "",
  lastRpcAt: null,
  activeLeasedTabs: [],
};

function isAllowedHttpUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

async function loadSettings() {
  const stored = await browser.storage.local.get(["port", "token", "paused"]);
  state.port = Number.isInteger(stored.port) && stored.port >= 1024 && stored.port <= 65535 ? stored.port : DEFAULT_PORT;
  state.token = typeof stored.token === "string" ? stored.token.trim() : "";
  state.paused = Boolean(stored.paused);
}

async function saveSettings(patch) {
  Object.assign(state, patch);
  await browser.storage.local.set({
    port: state.port,
    token: state.token,
    paused: state.paused,
  });
}

function getSnapshotState() {
  return {
    ...state,
    lastError,
    lastErrorCode,
    version: EXTENSION_VERSION,
  };
}

function broadcastState() {
  browser.runtime.sendMessage({ type: "state_changed", state: getSnapshotState() }).catch(() => {});
}

function updateBadge() {
  if (state.paused) {
    browser.action.setBadgeText({ text: "II" }).catch(() => {});
    browser.action.setBadgeBackgroundColor({ color: "#f59e0b" }).catch(() => {});
    if (typeof browser.action.setBadgeTextColor === "function") {
      browser.action.setBadgeTextColor({ color: "#03070d" }).catch(() => {});
    }
  } else if (state.connected) {
    // avoid-ai-design-ignore: SD2 (isot.si brand signal token)
    browser.action.setBadgeText({ text: "ON" }).catch(() => {});
    browser.action.setBadgeBackgroundColor({ color: "#d7fb3d" }).catch(() => {});
    if (typeof browser.action.setBadgeTextColor === "function") {
      browser.action.setBadgeTextColor({ color: "#03070d" }).catch(() => {});
    }
  } else {
    browser.action.setBadgeText({ text: "" }).catch(() => {});
  }
  broadcastState();
}

function sendJson(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function scheduleReconnect(delayMs = 4000) {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect().catch(() => {});
  }, delayMs);
}

async function connect(waitMs = 2200) {
  await loadSettings();
  if (!state.token) {
    state.connected = false;
    state.connectedSince = null;
    lastErrorCode = "NO_TOKEN";
    lastError = "No pairing token configured.";
    updateBadge();
    return false;
  }
  if (ws && ws.readyState === WebSocket.OPEN) {
    return true;
  }
  if (connectPromise) {
    return connectPromise;
  }

  const endpoint = `ws://127.0.0.1:${state.port}/ws/extension?token=${encodeURIComponent(state.token)}`;
  const currentAttempt = new Promise((resolve) => {
    let settled = false;
    const settle = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(waitTimer);
      if (connectPromise === currentAttempt) {
        connectPromise = null;
      }
      resolve(ok);
    };
    const waitTimer = setTimeout(() => settle(Boolean(state.connected)), waitMs);

    try {
      const socket = new WebSocket(endpoint);
      ws = socket;

      socket.addEventListener("open", () => {
        if (ws !== socket) {
          settle(false);
          return;
        }
        state.connected = true;
        state.connectedSince = Date.now();
        lastError = "";
        lastErrorCode = "";
        updateBadge();
        sendJson({
          type: "hello",
          extensionVersion: EXTENSION_VERSION,
          browserName: "Firefox",
          capabilities: CAPABILITIES,
          paused: state.paused,
        });
        settle(true);
      });

      socket.addEventListener("message", async (event) => {
        let msg;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (msg.type !== "rpc_request") return;

        if (state.paused) {
          sendJson({
            type: "rpc_response",
            id: msg.id,
            ok: false,
            error: { code: "BRIDGE_DISCONNECTED", message: "TabPipe extension is paused by user." },
          });
          return;
        }

        state.rpcCount += 1;
        state.lastRpcMethod = String(msg.method || "");
        state.lastRpcAt = Date.now();
        broadcastState();

        try {
          const result = await handleRpc(msg.method, msg.params || {});
          sendJson({ type: "rpc_response", id: msg.id, ok: true, result });
        } catch (err) {
          sendJson({
            type: "rpc_response",
            id: msg.id,
            ok: false,
            error: {
              code: err && err.code ? String(err.code) : "EXECUTION_ERROR",
              message: err instanceof Error ? err.message : String(err),
              hint: err && err.hint ? String(err.hint) : undefined,
            },
          });
        }
      });

      socket.addEventListener("close", (ev) => {
        if (ws === socket) {
          ws = null;
          state.connected = false;
          state.connectedSince = null;
          if (ev.code === 1000) {
            lastError = "";
            lastErrorCode = "";
          } else {
            lastErrorCode = ev.code === 1006 ? "DAEMON_UNREACHABLE" : "WS_CLOSED";
            lastError = `Disconnected from 127.0.0.1:${state.port} (code ${ev.code})`;
          }
          updateBadge();
          scheduleReconnect(4000);
        }
        settle(false);
      });

      socket.addEventListener("error", () => {
        if (ws === socket) {
          lastErrorCode = "DAEMON_UNREACHABLE";
          lastError = `Cannot connect to 127.0.0.1:${state.port}`;
        }
      });
    } catch (err) {
      lastErrorCode = "WS_INIT_ERROR";
      lastError = err instanceof Error ? err.message : String(err);
      state.connected = false;
      state.connectedSince = null;
      updateBadge();
      scheduleReconnect(5000);
      settle(false);
    }
  });

  connectPromise = currentAttempt;
  return currentAttempt;
}

function disconnect() {
  connectPromise = null;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    try {
      ws.close(1000, "Manual disconnect");
    } catch {
      // ignore
    }
    ws = null;
  }
  state.connected = false;
  updateBadge();
}

async function waitForTabComplete(tabId, timeoutMs = 15000) {
  const current = await browser.tabs.get(tabId);
  if (current.status === "complete") return current;
  return new Promise((resolve, reject) => {
    let done = false;
    const cleanup = () => {
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.tabs.onRemoved.removeListener(onRemoved);
      clearTimeout(timer);
    };
    const finish = async () => {
      if (done) return;
      done = true;
      cleanup();
      try {
        resolve(await browser.tabs.get(tabId));
      } catch {
        reject(new Error(`Tab ${tabId} was closed before navigation completed.`));
      }
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === "complete") {
        void finish();
      }
    };
    const onRemoved = (id) => {
      if (id === tabId && !done) {
        done = true;
        cleanup();
        reject(new Error(`Tab ${tabId} was closed during navigation.`));
      }
    };
    const timer = setTimeout(() => void finish(), timeoutMs);
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.onRemoved.addListener(onRemoved);
  });
}

async function maybeGroupLeasedTab(tabId) {
  if (!browser.tabs || typeof browser.tabs.group !== "function") return;
  try {
    if (tabPipeGroupId !== null) {
      try {
        await browser.tabs.group({ groupId: tabPipeGroupId, tabIds: [tabId] });
        return;
      } catch {
        tabPipeGroupId = null;
      }
    }
    const gid = await browser.tabs.group({ tabIds: [tabId] });
    tabPipeGroupId = gid;
    if (browser.tabGroups && typeof browser.tabGroups.update === "function") {
      await browser.tabGroups.update(gid, { title: "TabPipe", color: "cyan" }).catch(() => {});
    }
  } catch {
    // Grouping is best-effort (Firefox 139+)
  }
}

// --- Static, AMO-auditable page functions (zero dynamic code evaluation) ---

function pageSnapshotFunc(maxNodes, maxTextChars) {
  const selector = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[contenteditable="true"]';
  const queryAllDeep = (root, sel) => {
    const found = Array.from(root.querySelectorAll(sel));
    const walk = root.querySelectorAll("*");
    for (let i = 0; i < walk.length && found.length < maxNodes * 3; i++) {
      const sr = walk[i].shadowRoot;
      if (sr) found.push(...queryAllDeep(sr, sel));
    }
    return found;
  };
  const els = queryAllDeep(document, selector);
  const nodes = [];
  let idx = 0;
  for (const el of els) {
    if (nodes.length >= maxNodes) break;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    idx += 1;
    const ref = "@e" + idx;
    el.setAttribute("data-tabpipe-ref", ref);
    const tag = el.tagName.toLowerCase();
    const label = (
      el.getAttribute("aria-label") ||
      el.innerText ||
      el.getAttribute("placeholder") ||
      el.getAttribute("title") ||
      el.getAttribute("name") ||
      ""
    ).replace(/\s+/g, " ").trim().slice(0, 100);
    nodes.push({
      ref,
      role: el.getAttribute("role") || tag,
      tag,
      name: label,
      value: "value" in el && typeof el.value === "string" ? el.value.slice(0, 80) : undefined,
      href: tag === "a" ? el.href : undefined,
      disabled: Boolean(el.disabled),
      selector: '[data-tabpipe-ref="' + ref + '"]',
    });
  }
  return {
    url: location.href,
    title: document.title,
    engine: "extension",
    textPreview: (document.body ? document.body.innerText : "").replace(/\s+/g, " ").trim().slice(0, maxTextChars),
    nodes,
    truncated: els.length > nodes.length,
  };
}

function pageClickFunc(target) {
  const q1 = (root, s) => {
    const d = root.querySelector(s);
    if (d) return d;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i++) {
      const sr = all[i].shadowRoot;
      if (sr) { const m = q1(sr, s); if (m) return m; }
    }
    return null;
  };
  const sel = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
  const el = q1(document, sel);
  if (!el) return { ok: false, error: `Element not found: ${target}` };
  el.scrollIntoView({ block: "center", inline: "center" });
  el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  el.click();
  el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
  return { ok: true };
}

function pageFillFunc(target, value, clear, submit) {
  const q1 = (root, s) => {
    const d = root.querySelector(s);
    if (d) return d;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i++) {
      const sr = all[i].shadowRoot;
      if (sr) { const m = q1(sr, s); if (m) return m; }
    }
    return null;
  };
  const sel = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
  const el = q1(document, sel);
  if (!el) return { ok: false, error: `Element not found: ${target}` };
  el.scrollIntoView({ block: "center", inline: "center" });
  el.focus();
  if (el.isContentEditable) {
    el.textContent = clear ? value : (el.textContent || "") + value;
  } else if ("value" in el) {
    const nextVal = clear ? value : String(el.value || "") + value;
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, nextVal);
    else el.value = nextVal;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  if (submit) {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    if (el.form && typeof el.form.requestSubmit === "function") {
      el.form.requestSubmit();
    }
  }
  return { ok: true };
}

function pageHoverFunc(target) {
  const q1 = (root, s) => {
    const d = root.querySelector(s);
    if (d) return d;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i++) {
      const sr = all[i].shadowRoot;
      if (sr) { const m = q1(sr, s); if (m) return m; }
    }
    return null;
  };
  const sel = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
  const el = q1(document, sel);
  if (!el) return { ok: false, error: `Element not found: ${target}` };
  el.scrollIntoView({ block: "center", inline: "center" });
  el.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false, cancelable: false }));
  return { ok: true };
}

function pageSelectFunc(target, value) {
  const q1 = (root, s) => {
    const d = root.querySelector(s);
    if (d) return d;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i++) {
      const sr = all[i].shadowRoot;
      if (sr) { const m = q1(sr, s); if (m) return m; }
    }
    return null;
  };
  const sel = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
  const el = q1(document, sel);
  if (!el || el.tagName !== "SELECT") return { ok: false, error: `<select> element not found: ${target}` };
  const opts = Array.from(el.options || []);
  const wanted = String(value);
  const match =
    opts.find((o) => o.value === wanted) ||
    opts.find((o) => (o.textContent || "").trim() === wanted) ||
    opts.find((o) => (o.textContent || "").trim().toLowerCase().includes(wanted.toLowerCase()));
  if (!match) return { ok: false, error: `Option "${wanted}" not found in ${target}` };
  el.value = match.value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return { ok: true, value: match.value, label: (match.textContent || "").trim() };
}

function pagePressFunc(key, target) {
  const q1 = (root, s) => {
    const d = root.querySelector(s);
    if (d) return d;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i++) {
      const sr = all[i].shadowRoot;
      if (sr) { const m = q1(sr, s); if (m) return m; }
    }
    return null;
  };
  const sel = target ? (target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target) : "";
  const el = (sel ? q1(document, sel) : document.activeElement) || document.body;
  if (el && typeof el.focus === "function" && el !== document.body) el.focus();
  const init = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, bubbles: true, cancelable: true };
  el.dispatchEvent(new KeyboardEvent("keydown", init));
  el.dispatchEvent(new KeyboardEvent("keyup", init));
  if (key === "Enter" && el && "form" in el && el.form && typeof el.form.requestSubmit === "function") {
    el.form.requestSubmit();
  }
  return { ok: true };
}

function pageScrollFunc(direction, pixels, target) {
  const q1 = (root, s) => {
    const d = root.querySelector(s);
    if (d) return d;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i++) {
      const sr = all[i].shadowRoot;
      if (sr) { const m = q1(sr, s); if (m) return m; }
    }
    return null;
  };
  if (target) {
    const sel = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
    const el = q1(document, sel);
    if (!el) return { ok: false, error: `Element not found: ${target}` };
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    return { ok: true, scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) };
  }
  const dist = Number(pixels) > 0 ? Number(pixels) : Math.max(Math.round(window.innerHeight * 0.85), 600);
  if (direction === "top") window.scrollTo({ top: 0, behavior: "instant" });
  else if (direction === "bottom") window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
  else if (direction === "up") window.scrollBy({ top: -dist, behavior: "instant" });
  else window.scrollBy({ top: dist, behavior: "instant" });
  return { ok: true, scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) };
}

async function pageWaitFunc(selector, text, urlIncludes, timeoutMs) {
  const q1 = (root, s) => {
    const d = root.querySelector(s);
    if (d) return d;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i++) {
      const sr = all[i].shadowRoot;
      if (sr) { const m = q1(sr, s); if (m) return m; }
    }
    return null;
  };
  const started = Date.now();
  const limitMs = Math.min(Math.max(Number(timeoutMs) || 8000, 100), 30000);
  const deadline = started + limitMs;
  const check = () => {
    if (selector && !q1(document, selector)) return false;
    if (urlIncludes && !location.href.includes(urlIncludes)) return false;
    if (text && !(document.body?.innerText || "").includes(text)) return false;
    return true;
  };
  while (Date.now() < deadline) {
    if (check()) {
      return { matched: true, url: location.href, title: document.title, elapsedMs: Date.now() - started };
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  return { matched: check(), url: location.href, title: document.title, elapsedMs: Date.now() - started };
}

function pageTextFunc(target, maxChars) {
  const q1 = (root, s) => {
    const d = root.querySelector(s);
    if (d) return d;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i++) {
      const sr = all[i].shadowRoot;
      if (sr) { const m = q1(sr, s); if (m) return m; }
    }
    return null;
  };
  const limit = Math.min(Math.max(Number(maxChars) || 12000, 1), 200000);
  if (target) {
    const sel = target.startsWith("@e") ? `[data-tabpipe-ref="${target}"]` : target;
    const el = q1(document, sel);
    if (!el) return { ok: false, error: `Element not found: ${target}` };
    const raw = (el.innerText || el.textContent || "").trim();
    return { ok: true, text: raw.slice(0, limit), truncated: raw.length > limit, url: location.href, title: document.title };
  }
  const raw = (document.body?.innerText || "").trim();
  return { ok: true, text: raw.slice(0, limit), truncated: raw.length > limit, url: location.href, title: document.title };
}

async function pageFetchFunc(url, method, headers, body, credentials) {
  try {
    const res = await fetch(url, {
      method: method || "GET",
      headers: headers || {},
      body: body !== undefined ? body : undefined,
      credentials: credentials || "include",
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    const respHeaders = {};
    res.headers.forEach((v, k) => {
      respHeaders[k] = v;
    });
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      url: res.url,
      headers: respHeaders,
      body: text,
      json,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      statusText: err instanceof Error ? err.message : String(err),
      url,
      headers: {},
      body: "",
    };
  }
}

async function pageExtractFunc(spec) {
  const queryAllDeep = (root, sel, cap = 200) => {
    const direct = Array.from(root.querySelectorAll(sel));
    if (direct.length > 0) return direct;
    const found = [];
    const walk = root.querySelectorAll("*");
    for (let i = 0; i < walk.length && found.length < cap; i++) {
      const sr = walk[i].shadowRoot;
      if (sr) found.push(...queryAllDeep(sr, sel, cap - found.length));
    }
    return found;
  };

  const scrollSteps = Math.min(Math.max(Number(spec.scrollSteps || 0), 0), 10);
  const scrollDelayMs = Math.min(Math.max(Number(spec.scrollDelayMs || 350), 50), 3000);
  for (let s = 0; s < scrollSteps; s++) {
    window.scrollBy({ top: Math.max(Math.round(window.innerHeight * 0.85), 650), behavior: "instant" });
    await new Promise((r) => setTimeout(r, scrollDelayMs));
  }

  const waitMs = Math.min(Math.max(Number(spec.waitTimeoutMs ?? 3500), 0), 15000);
  if (spec.waitForSelector && waitMs > 0) {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline && queryAllDeep(document, spec.waitForSelector, 1).length === 0) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  const href = location.href;
  const ac = spec.authCheck || {};
  let authRequired = false;
  let captchaDetected = false;
  if (ac.loginUrlPattern && new RegExp(ac.loginUrlPattern, "i").test(href)) authRequired = true;
  if (ac.loginSelector && document.querySelector(ac.loginSelector)) authRequired = true;
  if (ac.captchaSelector && document.querySelector(ac.captchaSelector)) captchaDetected = true;

  const maxLimit = Number(spec.limit || 20);
  const roots = queryAllDeep(document, spec.rootSelector, maxLimit).slice(0, maxLimit);
  const normalizeLink = (rawVal) => {
    const trimmed = String(rawVal || "").trim();
    if (!trimmed || /^javascript:/i.test(trimmed)) return "";
    try {
      return new URL(trimmed, href).href;
    } catch {
      return trimmed;
    }
  };
  const readEl = (el, rule) => {
    if (!el) return "";
    if (rule.attr) {
      if (rule.attr === "href" || rule.attr === "src") {
        const rawVal = (rule.attr in el && typeof el[rule.attr] === "string" ? el[rule.attr] : "") || el.getAttribute(rule.attr) || "";
        return normalizeLink(rawVal);
      }
      return el.getAttribute(rule.attr) || "";
    }
    if (rule.prop && rule.prop in el) {
      const propVal = String(el[rule.prop] ?? "");
      return rule.prop === "href" || rule.prop === "src" ? normalizeLink(propVal) : propVal;
    }
    return el.innerText || el.textContent || "";
  };

  const rows = roots.map((root) => {
    const scope = root.shadowRoot || root;
    const row = {};
    for (const [key, rule] of Object.entries(spec.fields || {})) {
      let val = "";
      if (rule.multiple && rule.selector) {
        val = queryAllDeep(scope, rule.selector, 50)
          .map((n) => readEl(n, rule).replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join(", ");
      } else {
        const target = rule.selector ? (queryAllDeep(scope, rule.selector, 1)[0] || root.querySelector(rule.selector)) : root;
        val = readEl(target, rule).replace(/\s+/g, " ").trim();
      }
      if (rule.maxLen && val.length > rule.maxLen) val = val.slice(0, rule.maxLen);
      row[key] = val;
    }
    return row;
  });

  return { url: href, title: document.title, authRequired, captchaDetected, rows };
}

/**
 * Static, AMO-safe query evaluator for common read-only DOM expressions without dynamic code execution.
 * Complex arbitrary JS expressions automatically advise upgrading to Engine 2 (WebDriver BiDi).
 */
function safeStaticEvalFunc(expression) {
  const expr = String(expression || "").trim();
  if (expr === "document.title") return { supported: true, value: document.title };
  if (expr === "location.href" || expr === "window.location.href") return { supported: true, value: location.href };
  if (expr === "location.pathname") return { supported: true, value: location.pathname };
  if (expr === "location.hostname") return { supported: true, value: location.hostname };
  if (expr === "document.body.innerText" || expr === "document.body?.innerText") {
    return { supported: true, value: (document.body?.innerText || "").slice(0, 20000) };
  }
  // Structured page.read / page.links / page.tables / page.meta shortcuts
  if (expr.includes("document.querySelector('article, main") || expr.includes("word_count")) {
    const maxMatch = expr.match(/\.slice\(0,\s*(\d+)\)/);
    const maxChars = maxMatch ? Math.min(Math.max(Number(maxMatch[1]), 1), 200000) : 8000;
    const root = document.querySelector('article, main, [role="main"]') || document.body;
    const skipTags = new Set(["NAV", "HEADER", "FOOTER", "ASIDE", "SCRIPT", "STYLE", "NOSCRIPT", "SVG"]);
    const toMd = (node) => {
      if (!node) return "";
      if (node.nodeType === 3) return (node.nodeValue || "").replace(/[ \t]+/g, " ");
      if (node.nodeType !== 1) return "";
      const el = node;
      const tag = el.tagName;
      if (skipTags.has(tag) && el !== root) return "";
      const role = el.getAttribute("role");
      if ((role === "navigation" || role === "banner" || role === "contentinfo") && el !== root) return "";
      if (tag === "PRE") {
        const code = (el.textContent || "").replace(/\n+$/, "");
        return `\n\n\`\`\`\n${code}\n\`\`\`\n\n`;
      }
      if (tag === "BR") return "\n";
      let inner = "";
      for (const child of el.childNodes) inner += toMd(child);
      if (/^H[1-6]$/.test(tag)) {
        const lvl = Number(tag[1]);
        const clean = inner.replace(/\s+/g, " ").trim();
        return clean ? `\n\n${"#".repeat(lvl)} ${clean}\n\n` : "";
      }
      if (tag === "LI") {
        const clean = inner.replace(/\s+/g, " ").trim();
        return clean ? `\n- ${clean}` : "";
      }
      if (tag === "BLOCKQUOTE") {
        const clean = inner.replace(/\s+/g, " ").trim();
        return clean ? `\n\n> ${clean}\n\n` : "";
      }
      if (tag === "CODE") {
        const clean = inner.trim();
        return clean ? `\`${clean}\`` : "";
      }
      if (tag === "P" || tag === "DIV" || tag === "SECTION" || tag === "ARTICLE" || tag === "TR") {
        return `\n\n${inner}\n\n`;
      }
      return inner;
    };
    const md = toMd(root).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    const text = md || (root?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    const words = text ? text.split(/\s+/).length : 0;
    return { supported: true, value: { title: document.title, url: location.href, word_count: words, text: text.slice(0, maxChars), truncated: text.length > maxChars } };
  }
  if (expr.includes("a[href]") && expr.includes("seen.has(href)")) {
    const limMatch = expr.match(/rows\.length\s*>=\s*(\d+)/);
    const maxLinks = limMatch ? Math.min(Math.max(Number(limMatch[1]), 1), 500) : 50;
    const seen = new Set();
    const rows = [];
    for (const a of document.querySelectorAll("a[href]")) {
      if (rows.length >= maxLinks) break;
      const href = a.href;
      if (!href || !/^https?:/.test(href) || seen.has(href)) continue;
      seen.add(href);
      rows.push({ text: (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120), href });
    }
    return { supported: true, value: rows };
  }
  if (expr.includes("json_ld_types")) {
    const meta = (name) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute("content") || "";
    const jsonLd = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => {
      try { return JSON.parse(s.textContent || ""); } catch { return null; }
    }).filter(Boolean);
    return {
      supported: true,
      value: {
        url: location.href,
        title: document.title,
        description: meta("description"),
        canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") || "",
        robots: meta("robots"),
        og_title: meta("og:title"),
        og_image: meta("og:image"),
        h1_count: document.querySelectorAll("h1").length,
        h1_first: (document.querySelector("h1")?.textContent || "").trim(),
        json_ld_types: jsonLd.map((x) => x["@type"] || (Array.isArray(x["@graph"]) ? x["@graph"].map((g) => g["@type"]).join(",") : "Object")),
      },
    };
  }
  if (expr.includes("document.querySelectorAll('table')")) {
    const idxMatch = expr.match(/tableIdx\s*=\s*(-?\d+)|tables\[(\d+)\]/);
    const requestedIdx = idxMatch ? Number(idxMatch[1] ?? idxMatch[2]) : -1;
    const tables = Array.from(document.querySelectorAll("table"));
    const table = requestedIdx >= 0
      ? tables[requestedIdx]
      : (tables.find((t) => t.querySelectorAll("tr").length >= 2) || tables[0]);
    if (!table) return { supported: true, value: [] };
    const trs = Array.from(table.querySelectorAll("tr"));
    if (trs.length === 0) return { supported: true, value: [] };
    const cells = (tr) => Array.from(tr.querySelectorAll("th,td")).map((c) => (c.innerText || "").replace(/\s+/g, " ").trim());
    const headers = cells(trs[0]);
    const rows = trs.slice(1).map((tr) => {
      const vals = cells(tr);
      const row = {};
      headers.forEach((h, i) => { row[h || `col_${i + 1}`] = vals[i] ?? ""; });
      return row;
    });
    return { supported: true, value: rows };
  }
  if (expr.includes("notifications-list-item")) {
    if (location.pathname.startsWith("/login") || document.querySelector('form[action="/session"]')) {
      return { supported: true, value: { authRequired: true, rows: [] } };
    }
    const items = Array.from(document.querySelectorAll("li.notifications-list-item")).slice(0, 20);
    const rows = items.map((li) => {
      const link = li.querySelector("a.notification-list-item-link");
      const repoEl = li.querySelector("p.m-0");
      const reasonEl = li.querySelector('.Label, [data-testid="notification-reason"]');
      const timeEl = li.querySelector("relative-time");
      return {
        repo: (repoEl?.textContent || "").replace(/\s+/g, " ").trim(),
        title: (link?.textContent || "").replace(/\s+/g, " ").trim(),
        reason: (reasonEl?.textContent || "").trim(),
        updated: timeEl?.getAttribute("datetime") || (timeEl?.textContent || "").trim(),
        url: link ? link.href : "",
      };
    });
    return { supported: true, value: { authRequired: false, rows } };
  }
  // Simple selector text extraction: `qs:<css-selector>` or `qsa:<css-selector>`
  if (expr.startsWith("qs:")) {
    const el = document.querySelector(expr.slice(3).trim());
    return { supported: true, value: el ? (el.textContent || "").trim() : null };
  }
  if (expr.startsWith("qsa:")) {
    const els = Array.from(document.querySelectorAll(expr.slice(4).trim())).slice(0, 100);
    return { supported: true, value: els.map((e) => (e.textContent || "").trim()) };
  }
  return { supported: false };
}

async function handleRpc(method, params) {
  switch (method) {
    case "tabs.list": {
      const tabs = await browser.tabs.query({});
      return tabs
        .filter((t) => typeof t.id === "number")
        .map((t) => ({
          id: t.id,
          windowId: t.windowId,
          title: t.title || "",
          url: t.url || "",
          active: Boolean(t.active),
          pinned: Boolean(t.pinned),
          groupId: typeof t.groupId === "number" ? t.groupId : undefined,
          engine: "extension",
        }));
    }

    case "tabs.open": {
      const url = String(params.url || "");
      if (!isAllowedHttpUrl(url)) throw Object.assign(new Error(`Disallowed URL: ${url}`), { code: "DOMAIN_BLOCKED" });
      const created = await browser.tabs.create({ url, active: Boolean(params.active) });
      if (params.leaseGroup !== false && typeof created.id === "number") {
        await maybeGroupLeasedTab(created.id);
        if (!state.activeLeasedTabs.includes(created.id)) {
          state.activeLeasedTabs.push(created.id);
          broadcastState();
        }
      }
      const loaded = await waitForTabComplete(created.id);
      return {
        id: loaded.id,
        windowId: loaded.windowId,
        title: loaded.title || "",
        url: loaded.url || url,
        active: Boolean(loaded.active),
        engine: "extension",
      };
    }

    case "tabs.close": {
      const tabId = Number(params.tabId);
      await browser.tabs.remove(tabId);
      state.activeLeasedTabs = state.activeLeasedTabs.filter((id) => id !== tabId);
      broadcastState();
      return { closed: true };
    }

    case "tabs.navigate": {
      const tabId = Number(params.tabId);
      const url = String(params.url || "");
      if (!isAllowedHttpUrl(url)) throw Object.assign(new Error(`Disallowed URL: ${url}`), { code: "DOMAIN_BLOCKED" });
      await browser.tabs.update(tabId, { url });
      const loaded = await waitForTabComplete(tabId);
      return { url: loaded.url || url, title: loaded.title || "" };
    }

    case "tabs.focus": {
      const tabId = Number(params.tabId);
      const updated = await browser.tabs.update(tabId, { active: true });
      if (updated && typeof updated.windowId === "number" && browser.windows?.update) {
        await browser.windows.update(updated.windowId, { focused: true }).catch(() => {});
      }
      return { focused: true, engine: "extension" };
    }

    case "tabs.back": {
      const tabId = Number(params.tabId);
      if (typeof browser.tabs.goBack === "function") {
        await browser.tabs.goBack(tabId);
      }
      const loaded = await waitForTabComplete(tabId, 6000);
      return { url: loaded.url || "", title: loaded.title || "", engine: "extension" };
    }

    case "tabs.forward": {
      const tabId = Number(params.tabId);
      if (typeof browser.tabs.goForward === "function") {
        await browser.tabs.goForward(tabId);
      }
      const loaded = await waitForTabComplete(tabId, 6000);
      return { url: loaded.url || "", title: loaded.title || "", engine: "extension" };
    }

    case "tabs.reload": {
      const tabId = Number(params.tabId);
      await browser.tabs.reload(tabId);
      const loaded = await waitForTabComplete(tabId);
      return { url: loaded.url || "", title: loaded.title || "", engine: "extension" };
    }

    case "dom.text": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageTextFunc,
        args: [params.target ? String(params.target) : "", Number(params.maxChars || 12000)],
      });
      if (!result || !result.ok) throw new Error(result?.error || "Text extraction failed");
      return {
        text: String(result.text || ""),
        url: String(result.url || ""),
        title: String(result.title || ""),
        truncated: Boolean(result.truncated),
        engine: "extension",
      };
    }

    case "dom.snapshot": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "ISOLATED",
        func: pageSnapshotFunc,
        args: [Number(params.maxNodes || 120), Number(params.maxTextChars || 4000)],
      });
      return result;
    }

    case "dom.extract": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageExtractFunc,
        args: [params.spec || {}],
      });
      return result;
    }

    case "dom.click": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageClickFunc,
        args: [String(params.target || "")],
      });
      if (!result || !result.ok) throw new Error(result?.error || "Click failed");
      return { clicked: true, target: String(params.target), engine: "extension" };
    }

    case "dom.fill": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageFillFunc,
        args: [String(params.target || ""), String(params.value ?? ""), params.clear !== false, Boolean(params.submit)],
      });
      if (!result || !result.ok) throw new Error(result?.error || "Fill failed");
      return { filled: true, target: String(params.target), engine: "extension" };
    }

    case "dom.hover": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageHoverFunc,
        args: [String(params.target || "")],
      });
      if (!result || !result.ok) throw new Error(result?.error || "Hover failed");
      return { hovered: true, target: String(params.target), engine: "extension" };
    }

    case "dom.select": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageSelectFunc,
        args: [String(params.target || ""), String(params.value ?? "")],
      });
      if (!result || !result.ok) throw new Error(result?.error || "Select failed");
      return { selected: true, value: String(result.value ?? ""), label: String(result.label ?? ""), engine: "extension" };
    }

    case "dom.press": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pagePressFunc,
        args: [String(params.key || ""), params.target ? String(params.target) : ""],
      });
      if (!result || !result.ok) throw new Error(result?.error || "Key press failed");
      return { pressed: true, key: String(params.key || ""), engine: "extension" };
    }

    case "dom.scroll": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageScrollFunc,
        args: [String(params.direction || "down"), params.pixels !== undefined ? Number(params.pixels) : 0, params.target ? String(params.target) : ""],
      });
      if (!result || !result.ok) throw new Error(result?.error || "Scroll failed");
      return { scrolled: true, scrollX: Number(result.scrollX || 0), scrollY: Number(result.scrollY || 0), engine: "extension" };
    }

    case "dom.wait": {
      const tabId = Number(params.tabId);
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageWaitFunc,
        args: [
          params.selector ? String(params.selector) : "",
          params.text ? String(params.text) : "",
          params.urlIncludes ? String(params.urlIncludes) : "",
          Number(params.timeoutMs || 8000),
        ],
      });
      return { ...(result || { matched: false, url: "", title: "", elapsedMs: 0 }), engine: "extension" };
    }

    case "page.fetch": {
      const tabId = Number(params.tabId);
      const url = String(params.url || "");
      if (!isAllowedHttpUrl(url)) throw Object.assign(new Error(`Disallowed URL: ${url}`), { code: "DOMAIN_BLOCKED" });
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: pageFetchFunc,
        args: [url, params.method || "GET", params.headers || {}, params.body, params.credentials || "include"],
      });
      return result;
    }

    case "script.eval": {
      const tabId = Number(params.tabId);
      const world = params.world === "ISOLATED" ? "ISOLATED" : "MAIN";
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId },
        world,
        func: safeStaticEvalFunc,
        args: [String(params.expression || "")],
      });
      if (!result || !result.supported) {
        throw Object.assign(
          new Error("Arbitrary JS string evaluation is disabled in Engine 1 (AMO zero-eval policy)."),
          {
            code: "ENGINE_UPGRADE_REQUIRED",
            hint: "Use `qs:<selector>` / `qsa:<selector>` in Engine 1, or launch Firefox with `--remote-debugging-port 9223` and run with `--engine bidi` for unrestricted JS evaluation.",
          },
        );
      }
      return result.value;
    }

    case "cookies.get": {
      const url = String(params.url || "");
      if (!isAllowedHttpUrl(url)) throw Object.assign(new Error(`Disallowed URL: ${url}`), { code: "DOMAIN_BLOCKED" });
      const cookies = await browser.cookies.getAll({ url });
      return cookies.map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        secure: c.secure,
        httpOnly: c.httpOnly,
        sameSite: c.sameSite,
        expirationDate: c.expirationDate,
      }));
    }

    case "page.screenshot": {
      const tabId = Number(params.tabId);
      const tab = await browser.tabs.get(tabId);
      const format = params.format === "jpeg" ? "jpeg" : "png";
      const captureOpts = {
        format,
        ...(format === "jpeg" ? { quality: Number(params.quality || 90) } : {}),
      };
      const dataUrl = typeof browser.tabs.captureTab === "function"
        ? await browser.tabs.captureTab(tabId, captureOpts)
        : await browser.tabs.captureVisibleTab(tab.windowId, captureOpts);
      const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      return { format, base64, fullPage: false, engine: "extension" };
    }

    default:
      throw new Error(`Unsupported RPC method: ${method}`);
  }
}

// Popup IPC bridge
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || typeof msg !== "object") return undefined;
  if (msg.type === "popup_get_state") {
    return (async () => {
      await loadSettings();
      let activeTab = null;
      try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (tab) {
          activeTab = {
            id: tab.id,
            title: tab.title || "",
            url: tab.url || "",
            bridgeable: isAllowedHttpUrl(tab.url || ""),
          };
        }
      } catch {
        activeTab = null;
      }
      return { ...getSnapshotState(), activeTab };
    })();
  }
  if (msg.type === "popup_save_and_connect") {
    return (async () => {
      disconnect();
      const nextPort = Number(msg.port);
      const safePort = Number.isInteger(nextPort) && nextPort >= 1024 && nextPort <= 65535 ? nextPort : DEFAULT_PORT;
      await saveSettings({
        port: safePort,
        token: String(msg.token || "").trim(),
        paused: false,
      });
      await connect(2400);
      return getSnapshotState();
    })();
  }
  if (msg.type === "popup_disconnect") {
    return (async () => {
      disconnect();
      lastError = "";
      lastErrorCode = "";
      state.connectedSince = null;
      updateBadge();
      return getSnapshotState();
    })();
  }
  if (msg.type === "popup_release_leases") {
    return (async () => {
      const ids = [...state.activeLeasedTabs];
      state.activeLeasedTabs = [];
      tabPipeGroupId = null;
      if (ids.length > 0) {
        await browser.tabs.remove(ids).catch(() => {});
      }
      broadcastState();
      return getSnapshotState();
    })();
  }
  if (msg.type === "popup_toggle_pause") {
    return (async () => {
      await saveSettings({ paused: !state.paused });
      updateBadge();
      sendJson({ type: "state", paused: state.paused });
      return getSnapshotState();
    })();
  }
  return undefined;
});

browser.tabs.onRemoved.addListener((tabId) => {
  const prevLen = state.activeLeasedTabs.length;
  state.activeLeasedTabs = state.activeLeasedTabs.filter((id) => id !== tabId);
  if (state.activeLeasedTabs.length !== prevLen) {
    broadcastState();
  }
});

browser.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM && !state.connected && state.token) {
    connect().catch(() => {});
  }
});

connect().catch(() => {});
