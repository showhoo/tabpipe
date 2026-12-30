#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { BUILTIN_ADAPTERS } from "../adapters/builtins/index.js";
import { AdapterRegistry } from "../adapters/registry.js";
import { TabPipeClient } from "../daemon/client.js";
import { TabPipeDaemon } from "../daemon/server.js";
import { discoverFirefoxBidiEndpoint } from "../engines/bidi-discovery.js";
import { runMcpStdioServer } from "../mcp/server.js";
import {
  clearDaemonState,
  ensureDir,
  getOrCreateAuthToken,
  loadDomainPolicy,
  readDaemonState,
  resolveConfig,
  saveDomainPolicy,
  TABPIPE_VERSION,
} from "../shared/config.js";
import { toTabPipeError, ValidationError } from "../shared/errors.js";
import { formatOutput, inferFormatFromPath, isOutputFormat, type OutputFormat } from "../shared/format.js";
import type { EnginePreference } from "../shared/protocol.js";

interface ParsedArgv {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const BOOLEAN_FLAGS = new Set([
  "help",
  "version",
  "json",
  "trusted",
  "full-page",
  "fullPage",
  "active",
  "submit",
  "foreground",
  "no-open",
  "print-only",
  "yes",
  "browser",
]);

export function parseArgv(argv: string[]): ParsedArgv {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const cur = argv[i]!;
    if (cur === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (cur.startsWith("--")) {
      const eq = cur.indexOf("=");
      if (eq !== -1) {
        const k = cur.slice(2, eq);
        const v = cur.slice(eq + 1);
        flags[k] = BOOLEAN_FLAGS.has(k) ? v !== "false" && v !== "0" : v;
      } else {
        const key = cur.slice(2);
        const next = argv[i + 1];
        if (BOOLEAN_FLAGS.has(key)) {
          if (next === "true" || next === "false") {
            flags[key] = next === "true";
            i++;
          } else {
            flags[key] = true;
          }
        } else if (next !== undefined && !next.startsWith("-")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (cur.startsWith("-") && cur.length === 2) {
      const short = cur.slice(1);
      const map: Record<string, string> = { f: "format", e: "engine", n: "limit", h: "help", v: "version", o: "out", y: "yes" };
      const key = map[short] ?? short;
      const next = argv[i + 1];
      if (!BOOLEAN_FLAGS.has(key) && next !== undefined && !next.startsWith("-")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(cur);
    }
  }
  return { positionals, flags };
}

function tryOpenUrlInFirefox(url: string): boolean {
  try {
    if (process.platform === "win32") {
      const candidates = [
        path.join(process.env.PROGRAMFILES ?? "C:\\Program Files", "Mozilla Firefox", "firefox.exe"),
        path.join(process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)", "Mozilla Firefox", "firefox.exe"),
        path.join(process.env.LOCALAPPDATA ?? "", "Mozilla Firefox", "firefox.exe"),
      ];
      const ff = candidates.find((p) => p && fs.existsSync(p));
      if (ff) {
        const child = spawn(ff, ["-new-tab", url], { detached: true, stdio: "ignore", windowsHide: true });
        child.unref();
        return true;
      }
    } else if (process.platform === "darwin") {
      const ffApp = "/Applications/Firefox.app";
      if (fs.existsSync(ffApp)) {
        const child = spawn("open", ["-a", ffApp, url], { detached: true, stdio: "ignore" });
        child.unref();
        return true;
      }
    } else {
      const child = spawn("firefox", ["--new-tab", url], { detached: true, stdio: "ignore" });
      child.on("error", () => {});
      child.unref();
      return true;
    }
  } catch {
    // Fallback to printing URL
  }
  return false;
}

function printHelp(): void {
  process.stdout.write(`TabPipe (页流) v${TABPIPE_VERSION} — Pipe logged-in Firefox tabs into your CLI & AI agents

Usage:
  tabpipe <site> <command> [args] [--format table|json|ndjson|yaml|csv|md] [--out <file>] [--engine auto|extension|bidi]
  tabpipe browser <action> [args]
  tabpipe adapters <list|search|info|init|validate|run> [...]
  tabpipe daemon <start|stop|status|token>
  tabpipe pair [--no-open]
  tabpipe policy <show|allow|block|mode> [...]
  tabpipe doctor
  tabpipe mcp

Browser Actions (Dual-Engine Adaptive):
  tabpipe browser tabs                         List open tabs (Engine 1 default)
  tabpipe browser open <url> [--active]        Open a new tab
  tabpipe browser focus [tab-id]               Bring a tab to foreground
  tabpipe browser navigate <url> [--tab-id N]  Navigate active or specified tab
  tabpipe browser back | forward | reload      Traverse tab history or reload
  tabpipe browser snapshot [--tab-id N]        Extract interactive @e1/@e2 ref tree (incl. open Shadow DOM)
  tabpipe browser text [ref|sel]               Read clean text of element or page (zero-eval)
  tabpipe browser click <ref|sel> [--trusted]  Click (--trusted auto-upgrades to BiDi)
  tabpipe browser fill <ref|sel> <val>         Fill input (--trusted for BiDi keystrokes)
  tabpipe browser hover <ref|sel> [--trusted]  Hover element / trigger dropdowns
  tabpipe browser select <ref|sel> <val>       Select <option> by value or visible label
  tabpipe browser press <key> [--trusted]      Press key (Enter, Escape, Tab, ArrowDown...)
  tabpipe browser scroll [down|up|top|bottom]  Scroll viewport or --target <sel> into view
  tabpipe browser wait [selector] [--text T]   Wait for selector, --text, or --url
  tabpipe browser eval <js> [--world MAIN]     Evaluate JS in logged-in page context
  tabpipe browser fetch <url>                  Authenticated fetch inside page origin
  tabpipe browser cookies <url>                Read cookies for URL
  tabpipe browser screenshot [--full-page]     Capture viewport (Ext) or full page (BiDi)
  tabpipe browser upload <sel> <file...>       Native file upload (auto-upgrades to BiDi)

Built-in Adapters:
  tabpipe hackernews top --limit 10            Hacker News top stories (public)
  tabpipe v2ex hot --limit 10                  V2EX hot topics (public)
  tabpipe github repo showhoo/tabpipe          GitHub repo summary (public)
  tabpipe github notifications                 Logged-in GitHub notifications (Firefox)
  tabpipe page read|links|tables|meta [url]    Extract content, tables or SEO metadata

Homepage: https://isot.si/tabpipe/
`);
}

function resolveFormat(flags: Record<string, string | boolean>): OutputFormat {
  if (flags.json === true) return "json";
  if (typeof flags.format === "string") {
    const raw = flags.format.toLowerCase();
    if (!isOutputFormat(raw)) {
      throw new ValidationError(`Unsupported --format "${raw}". Expected: table, json, ndjson, yaml, csv, md.`);
    }
    return raw;
  }
  if (typeof flags.out === "string") {
    const inferred = inferFormatFromPath(flags.out);
    if (inferred) return inferred;
  }
  return "table";
}

function emitOutput(rendered: string, outFlag: string | boolean | undefined): void {
  if (typeof outFlag === "string" && outFlag.trim()) {
    const outPath = path.resolve(outFlag.trim());
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${rendered}\n`, "utf8");
    process.stdout.write(`Saved output -> ${outPath}\n`);
    return;
  }
  process.stdout.write(`${rendered}\n`);
}

function resolveEngine(flags: Record<string, string | boolean>): EnginePreference {
  const raw = typeof flags.engine === "string" ? flags.engine.toLowerCase() : "auto";
  if (raw === "auto" || raw === "extension" || raw === "bidi") return raw;
  throw new ValidationError(`Unsupported --engine "${raw}". Expected: auto, extension, bidi.`);
}

async function runCli(argv: string[]): Promise<void> {
  const { positionals, flags } = parseArgv(argv);
  if (flags.version === true) {
    process.stdout.write(`tabpipe ${TABPIPE_VERSION}\n`);
    return;
  }
  if (positionals.length === 0 || flags.help === true) {
    printHelp();
    return;
  }

  const format = resolveFormat(flags);
  const enginePref = resolveEngine(flags);
  const cfg = resolveConfig();
  const client = new TabPipeClient(cfg);
  const cmd = positionals[0]!;

  if (cmd === "mcp") {
    await runMcpStdioServer();
    return;
  }

  if (cmd === "pair") {
    const pairUrl = await client.createPairUrl();
    const skipOpen = flags["no-open"] === true || flags["print-only"] === true;
    const opened = skipOpen ? false : tryOpenUrlInFirefox(pairUrl);
    if (opened) {
      process.stdout.write("Opened one-time pairing tab in Firefox. Waiting for extension handshake...\n");
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 250));
        try {
          const st = await client.status();
          if (st.engines.extension.connected) {
            process.stdout.write(
              `Paired with ${st.engines.extension.browserName ?? "Firefox"} (TabPipe Extension v${st.engines.extension.extensionVersion ?? TABPIPE_VERSION}).\n`,
            );
            return;
          }
        } catch {
          // continue polling
        }
      }
      process.stdout.write(`Handshake still pending (ensure extension/manifest.json is loaded in Firefox).\nFallback URL:\n  ${pairUrl}\n`);
    } else {
      process.stdout.write(`Open this one-time pairing URL in Firefox (valid for 2 minutes):\n  ${pairUrl}\n`);
    }
    return;
  }

  if (cmd === "doctor") {
    const running = await client.isRunning();
    if (!running && readDaemonState(cfg)) {
      clearDaemonState(cfg);
    }
    const status = running ? await client.status() : null;
    const bidi = await discoverFirefoxBidiEndpoint();
    const policy = loadDomainPolicy(cfg);
    const token = getOrCreateAuthToken(cfg);
    const extVer = status?.engines.extension.extensionVersion ?? null;
    const versionMismatch = Boolean(extVer && extVer !== TABPIPE_VERSION);
    const reg = new AdapterRegistry();
    reg.registerMany(BUILTIN_ADAPTERS);
    const customCount = await reg.loadDirectory(cfg.adaptersDir).catch(() => 0);

    const report = {
      version: TABPIPE_VERSION,
      node: process.version,
      homeDir: cfg.homeDir,
      adapters: {
        builtin: BUILTIN_ADAPTERS.length,
        custom: customCount,
        total: reg.list().length,
      },
      daemon: {
        running,
        url: `http://${cfg.daemonHost}:${cfg.daemonPort}`,
        pid: status?.pid ?? null,
      },
      engine1_extension: {
        connected: status?.engines.extension.connected ?? false,
        paused: status?.engines.extension.paused ?? false,
        browser: status?.engines.extension.browserName ?? null,
        extensionVersion: extVer,
        hint: !status?.engines.extension.connected
          ? "Load extension/ in Firefox (about:debugging or AMO), then run `tabpipe pair`."
          : versionMismatch
            ? `Extension is running v${extVer} while CLI is v${TABPIPE_VERSION}; click Reload in about:debugging.`
            : "Ready (zero-restart mode)",
      },
      engine2_bidi: {
        discovered: Boolean(bidi.endpoint),
        endpoint: bidi.endpoint,
        source: bidi.source,
        connected: status?.engines.bidi.available ?? false,
        hint: bidi.endpoint
          ? "Ready (WebDriver BiDi enhanced mode)"
          : "Optional: start Firefox with `--remote-debugging-port 9223` to unlock trusted input, uploads & full-page screenshots.",
      },
      security: {
        tokenConfigured: token.length >= 32,
        policyMode: policy.mode,
        blockedDomains: policy.block.length,
        allowedDomains: policy.allow.length,
      },
    };
    process.stdout.write(`${formatOutput(report, format === "table" ? "yaml" : format)}\n`);
    return;
  }

  if (cmd === "daemon") {
    const sub = positionals[1] ?? "status";
    if (sub === "token") {
      process.stdout.write(`${getOrCreateAuthToken(cfg)}\n`);
      return;
    }
    if (sub === "start") {
      if (flags.foreground === true) {
        const daemon = new TabPipeDaemon({ config: cfg });
        const started = await daemon.start();
        process.stdout.write(`TabPipe daemon listening on http://${started.host}:${started.port}\n`);
        process.stdout.write(`Extension WS: ws://${started.host}:${started.port}/ws/extension\n`);
        await new Promise(() => {}); // Keep alive in foreground
      } else {
        const st = await client.ensureDaemon();
        process.stdout.write(`${formatOutput(st, format === "table" ? "yaml" : format)}\n`);
      }
      return;
    }
    if (sub === "stop") {
      if (await client.isRunning()) {
        await client.shutdown();
        process.stdout.write("TabPipe daemon stopped.\n");
      } else {
        process.stdout.write("TabPipe daemon is not running.\n");
      }
      return;
    }
    if (sub === "status") {
      const st = await client.status();
      process.stdout.write(`${formatOutput(st, format === "table" ? "yaml" : format)}\n`);
      return;
    }
    throw new ValidationError(`Unknown daemon subcommand "${sub}". Use: start, stop, status, token.`);
  }

  if (cmd === "policy") {
    const sub = positionals[1] ?? "show";
    const policy = loadDomainPolicy(cfg);
    if (sub === "show") {
      process.stdout.write(`${formatOutput(policy, format === "table" ? "yaml" : format)}\n`);
      return;
    }
    if (sub === "allow" && positionals[2]) {
      const d = positionals[2].toLowerCase();
      if (!policy.allow.includes(d)) policy.allow.push(d);
      policy.block = policy.block.filter((x) => x !== d);
      saveDomainPolicy(cfg, policy);
      process.stdout.write(`Allowed domain: ${d}\n`);
      return;
    }
    if (sub === "block" && positionals[2]) {
      const d = positionals[2].toLowerCase();
      if (!policy.block.includes(d)) policy.block.push(d);
      saveDomainPolicy(cfg, policy);
      process.stdout.write(`Blocked domain: ${d}\n`);
      return;
    }
    if (sub === "mode" && (positionals[2] === "allowlist_only" || positionals[2] === "allow_all_except_blocked")) {
      policy.mode = positionals[2];
      saveDomainPolicy(cfg, policy);
      process.stdout.write(`Policy mode updated to: ${policy.mode}\n`);
      return;
    }
    throw new ValidationError("Usage: tabpipe policy <show|allow <domain>|block <domain>|mode <allowlist_only|allow_all_except_blocked>>");
  }

  if (cmd === "browser") {
    const action = positionals[1];
    if (!action) throw new ValidationError("Missing browser action. Run `tabpipe --help`.");
    const tabId = flags["tab-id"] !== undefined ? String(flags["tab-id"]) : undefined;

    if (action === "tabs") {
      const res = await client.browser("tabs", {}, enginePref);
      process.stdout.write(`${formatOutput(res.data, format, ["id", "active", "engine", "title", "url"])}\n`);
      return;
    }
    if (action === "open") {
      const url = positionals[2];
      if (!url) throw new ValidationError("Usage: tabpipe browser open <url>");
      const res = await client.browser("open", { url, active: flags.active === true }, enginePref);
      process.stdout.write(`${formatOutput(res.data, format)}\n`);
      return;
    }
    if (action === "close") {
      const res = await client.browser("close", { tabId: positionals[2] ?? tabId }, enginePref);
      emitOutput(formatOutput(res.data, format), flags.out);
      return;
    }
    if (action === "focus") {
      const res = await client.browser("focus", { tabId: positionals[2] ?? tabId }, enginePref);
      emitOutput(formatOutput(res.data, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (action === "navigate") {
      const url = positionals[2];
      if (!url) throw new ValidationError("Usage: tabpipe browser navigate <url> [--tab-id N]");
      const res = await client.browser("navigate", { tabId, url }, enginePref);
      emitOutput(formatOutput(res.data, format), flags.out);
      return;
    }
    if (action === "back" || action === "forward" || action === "reload") {
      const res = await client.browser(action, { tabId }, enginePref);
      emitOutput(formatOutput(res.data, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (action === "text") {
      const target = positionals[2];
      const maxChars = flags["max-chars"] !== undefined ? Number(flags["max-chars"]) : undefined;
      const res = await client.browser<{ text: string; url: string; title: string; truncated: boolean }>(
        "text",
        { tabId, target, maxChars },
        enginePref,
      );
      if (format === "table" && !flags.out) {
        process.stdout.write(`${res.data.text}\n`);
      } else {
        emitOutput(formatOutput(res.data, format), flags.out);
      }
      return;
    }
    if (action === "snapshot") {
      const res = await client.browser<{ url: string; title: string; engine: string; nodes: unknown[] }>(
        "snapshot",
        { tabId, maxNodes: flags.limit ? Number(flags.limit) : undefined },
        enginePref,
      );
      if (format === "table") {
        process.stdout.write(`# ${res.data.title} (${res.data.url}) [engine: ${res.data.engine}]\n`);
        process.stdout.write(`${formatOutput(res.data.nodes, "table", ["ref", "role", "name", "href"])}\n`);
      } else {
        process.stdout.write(`${formatOutput(res.data, format)}\n`);
      }
      return;
    }
    if (action === "click") {
      const target = positionals[2];
      if (!target) throw new ValidationError("Usage: tabpipe browser click <@ref|selector> [--trusted]");
      const res = await client.browser("click", { tabId, target, trusted: flags.trusted === true }, enginePref);
      process.stdout.write(`${formatOutput(res, format === "table" ? "yaml" : format)}\n`);
      return;
    }
    if (action === "fill") {
      const target = positionals[2];
      const value = positionals[3];
      if (!target || value === undefined) throw new ValidationError("Usage: tabpipe browser fill <@ref|selector> <value> [--trusted]");
      const res = await client.browser("fill", { tabId, target, value, trusted: flags.trusted === true, submit: flags.submit === true }, enginePref);
      emitOutput(formatOutput(res, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (action === "hover") {
      const target = positionals[2];
      if (!target) throw new ValidationError("Usage: tabpipe browser hover <@ref|selector> [--trusted]");
      const res = await client.browser("hover", { tabId, target, trusted: flags.trusted === true }, enginePref);
      emitOutput(formatOutput(res, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (action === "select") {
      const target = positionals[2];
      const value = positionals[3];
      if (!target || value === undefined) throw new ValidationError("Usage: tabpipe browser select <@ref|selector> <value>");
      const res = await client.browser("select", { tabId, target, value }, enginePref);
      emitOutput(formatOutput(res, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (action === "press") {
      const key = positionals[2];
      if (!key) throw new ValidationError("Usage: tabpipe browser press <key> [--target <sel>] [--trusted]");
      const res = await client.browser(
        "press",
        {
          tabId,
          key,
          trusted: flags.trusted === true,
          target: typeof flags.target === "string" ? flags.target : positionals[3],
        },
        enginePref,
      );
      emitOutput(formatOutput(res, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (action === "scroll") {
      const arg = positionals[2];
      const isDir = arg === "down" || arg === "up" || arg === "top" || arg === "bottom";
      const direction = isDir ? arg : "down";
      const target = typeof flags.target === "string" ? flags.target : (!isDir && arg ? arg : undefined);
      const pixels = flags.px !== undefined ? Number(flags.px) : flags.pixels !== undefined ? Number(flags.pixels) : undefined;
      const res = await client.browser("scroll", { tabId, direction, pixels, target }, enginePref);
      emitOutput(formatOutput(res, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (action === "wait") {
      const selector = typeof flags.selector === "string" ? flags.selector : positionals[2];
      const text = typeof flags.text === "string" ? flags.text : undefined;
      const urlIncludes = typeof flags.url === "string" ? flags.url : undefined;
      const timeoutMs = flags.timeout !== undefined ? Number(flags.timeout) : undefined;
      const res = await client.browser("wait", { tabId, selector, text, urlIncludes, timeoutMs }, enginePref);
      emitOutput(formatOutput(res, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (action === "eval") {
      const expression = positionals.slice(2).join(" ");
      if (!expression) throw new ValidationError("Usage: tabpipe browser eval <js-expression>");
      const res = await client.browser("eval", { tabId, expression, world: flags.world === "ISOLATED" ? "ISOLATED" : "MAIN" }, enginePref);
      process.stdout.write(`${formatOutput(res.data, format === "table" ? "json" : format)}\n`);
      return;
    }
    if (action === "fetch") {
      const url = positionals[2];
      if (!url) throw new ValidationError("Usage: tabpipe browser fetch <url>");
      const res = await client.browser("fetch", { tabId, url, method: typeof flags.method === "string" ? flags.method : "GET" }, enginePref);
      process.stdout.write(`${formatOutput(res.data, format === "table" ? "json" : format)}\n`);
      return;
    }
    if (action === "cookies") {
      const url = positionals[2];
      if (!url) throw new ValidationError("Usage: tabpipe browser cookies <url>");
      const res = await client.browser("cookies", { url }, enginePref);
      process.stdout.write(`${formatOutput(res.data, format, ["name", "domain", "path", "secure", "httpOnly"])}\n`);
      return;
    }
    if (action === "screenshot") {
      const res = await client.browser<{ format: string; base64: string; fullPage: boolean; engine: string }>(
        "screenshot",
        { tabId, fullPage: flags["full-page"] === true || flags.fullPage === true },
        enginePref,
      );
      if (typeof flags.out === "string") {
        const outPath = path.resolve(flags.out);
        fs.writeFileSync(outPath, Buffer.from(res.data.base64, "base64"));
        process.stdout.write(`Saved screenshot (${res.data.engine}, fullPage=${res.data.fullPage}) -> ${outPath}\n`);
      } else {
        process.stdout.write(`${formatOutput({ engine: res.data.engine, fullPage: res.data.fullPage, format: res.data.format, bytes: Buffer.from(res.data.base64, "base64").length }, format)}\n`);
      }
      return;
    }
    if (action === "upload") {
      const selector = positionals[2];
      const files = positionals.slice(3).map((f) => path.resolve(f));
      if (!selector || files.length === 0) throw new ValidationError("Usage: tabpipe browser upload <selector> <file1> [file2...]");
      const res = await client.browser("upload", { tabId, selector, files }, enginePref);
      process.stdout.write(`${formatOutput(res, format === "table" ? "yaml" : format)}\n`);
      return;
    }
    throw new ValidationError(`Unknown browser action "${action}".`);
  }

  // Load adapter registry (built-ins + ~/.tabpipe/adapters + optional --adapter-dir)
  const registry = new AdapterRegistry();
  registry.registerMany(BUILTIN_ADAPTERS);
  await registry.loadDirectory(cfg.adaptersDir);
  if (typeof flags["adapter-dir"] === "string") {
    await registry.loadDirectory(path.resolve(flags["adapter-dir"]));
  }

  if (cmd === "adapters") {
    const sub = positionals[1] ?? "list";
    if (sub === "list" || sub === "search") {
      const q = String(positionals[2] ?? flags.site ?? "").trim().toLowerCase();
      const rows = registry
        .list()
        .filter((a) => !q || a.site.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
        .map((a) => ({
          site: a.site,
          command: a.name,
          access: a.access ?? "read",
          strategy: a.strategy ?? "auto",
          description: a.description,
        }));
      process.stdout.write(`${formatOutput(rows, format, ["site", "command", "access", "strategy", "description"])}\n`);
      return;
    }
    if (sub === "info") {
      const site = positionals[2];
      const name = positionals[3];
      if (!site || !name) throw new ValidationError("Usage: tabpipe adapters info <site> <command>");
      const spec = registry.get(site, name);
      if (!spec) throw new ValidationError(`Adapter "${site} ${name}" not found.`);
      emitOutput(formatOutput(spec, format === "table" ? "yaml" : format), flags.out);
      return;
    }
    if (sub === "init") {
      const site = positionals[2];
      const name = positionals[3] ?? "list";
      if (!site) throw new ValidationError("Usage: tabpipe adapters init <site> [command] [--browser] [--out <file.yaml>]");
      const useBrowser = flags.browser === true;
      const dest = typeof flags.out === "string" && flags.out.trim()
        ? path.resolve(flags.out.trim())
        : path.join(cfg.adaptersDir, `${site}-${name}.yaml`);
      ensureDir(path.dirname(dest));
      if (fs.existsSync(dest) && flags.yes !== true) {
        throw new ValidationError(`File already exists: ${dest}`, "Pass --yes to overwrite.");
      }
      const yamlTemplate = useBrowser
        ? `site: ${site}
name: ${name}
access: read
description: Extract ${site} ${name} rows from logged-in Firefox tab
domain: www.${site}.com
strategy: extension
browser: true
args:
  - name: limit
    type: int
    default: 15
    help: Maximum rows to extract
columns:
  - title
  - url
pipeline:
  - navigate: "https://www.${site}.com/"
  - extract:
      selector: "article, .item, tr"
      scrollSteps: 1
      limit: "\${{ args.limit }}"
      fields:
        title: "h2, h3, a"
        url: "a@href"
  - filter: "item.title"
`
        : `site: ${site}
name: ${name}
access: read
description: Fetch ${site} ${name} items via HTTP JSON API
domain: api.${site}.com
strategy: public
browser: false
args:
  - name: limit
    type: int
    default: 15
    help: Maximum items to return
columns:
  - rank
  - title
  - url
pipeline:
  - fetch:
      url: "https://api.${site}.com/items.json"
  - map:
      rank: "\${{ index + 1 }}"
      title: "\${{ item?.title ?? '' }}"
      url: "\${{ item?.url ?? '' }}"
  - limit: "\${{ args.limit }}"
`;
      fs.writeFileSync(dest, yamlTemplate, "utf8");
      process.stdout.write(`Created custom adapter template -> ${dest}\n`);
      return;
    }
    if (sub === "validate") {
      const file = positionals[2];
      if (!file) throw new ValidationError("Usage: tabpipe adapters validate <adapter.yaml>");
      const resolved = path.resolve(file);
      const loaded = await registry.loadYamlFile(resolved);
      const report = registry.validateSpec(loaded);
      emitOutput(formatOutput({ file: resolved, site: loaded.site, command: loaded.name, ...report }, format === "table" ? "yaml" : format), flags.out);
      if (!report.valid) process.exitCode = 1;
      return;
    }
    if (sub === "run") {
      const file = positionals[2];
      if (!file) throw new ValidationError("Usage: tabpipe adapters run <adapter.yaml|adapter.js> [--flags...]");
      const resolved = path.resolve(file);
      let loaded;
      if (resolved.endsWith(".yaml") || resolved.endsWith(".yml")) {
        loaded = await registry.loadYamlFile(resolved);
      } else {
        const list = await registry.loadJsFile(resolved);
        loaded = list[0];
      }
      if (!loaded) throw new ValidationError(`No adapter exported from "${file}".`);
      const { spec, data } = await registry.execute(loaded.site, loaded.name, flags, client, enginePref, {
        confirmWrite: flags.yes === true,
      });
      emitOutput(formatOutput(data, format, spec.columns), flags.out);
      return;
    }
    throw new ValidationError(`Unknown adapters subcommand "${sub}". Use: list, search, info, init, validate, run.`);
  }

  // Otherwise: `tabpipe <site> <command> [positionalArgs...] [--flags...]`
  const site = cmd;
  const command = positionals[1];
  if (!command) {
    const matches = registry.list().filter((a) => a.site.toLowerCase() === site.toLowerCase());
    if (matches.length > 0) {
      emitOutput(formatOutput(matches.map((m) => ({ command: m.name, strategy: m.strategy, description: m.description })), format), flags.out);
      return;
    }
    throw new ValidationError(`Missing command for site "${site}". Run \`tabpipe adapters list\`.`);
  }

  const spec = registry.get(site, command);
  const rawArgs: Record<string, unknown> = { ...flags };
  if (spec?.args) {
    const posSpecs = spec.args.filter((a) => a.positional);
    const extraPos = positionals.slice(2);
    posSpecs.forEach((p, idx) => {
      if (extraPos[idx] !== undefined && rawArgs[p.name] === undefined) {
        rawArgs[p.name] = extraPos[idx];
      }
    });
  }

  const { spec: ranSpec, data } = await registry.execute(site, command, rawArgs, client, enginePref, {
    confirmWrite: flags.yes === true,
  });
  const explicitLim = flags.limit !== undefined ? Number(flags.limit) : undefined;
  const finalData =
    Array.isArray(data) && explicitLim !== undefined && Number.isFinite(explicitLim) && explicitLim >= 0
      ? data.slice(0, Math.floor(explicitLim))
      : data;
  emitOutput(formatOutput(finalData, format, ranSpec.columns), flags.out);
}

const isMainModule = (() => {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isMainModule) {
  runCli(process.argv.slice(2)).catch((err) => {
    const tp = toTabPipeError(err);
    process.stderr.write(`Error [${tp.code}]: ${tp.message}\n`);
    if (tp.hint) {
      process.stderr.write(`Hint: ${tp.hint}\n`);
    }
    process.exit(1);
  });
}
