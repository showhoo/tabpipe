import readline from "node:readline";
import { BUILTIN_ADAPTERS } from "../adapters/builtins/index.js";
import { AdapterRegistry } from "../adapters/registry.js";
import { TabPipeClient } from "../daemon/client.js";
import { resolveConfig, TABPIPE_VERSION } from "../shared/config.js";
import { toTabPipeError } from "../shared/errors.js";
import type { EnginePreference } from "../shared/protocol.js";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: "tabpipe_status",
    description: "Inspect TabPipe daemon status, Engine 1 (Firefox MV3 extension) connection, Engine 2 (WebDriver BiDi) availability, and active tab leases.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "tabpipe_browser",
    description: "Control logged-in Firefox tabs via TabPipe dual-engine router (zero-restart extension default; auto-upgrades to WebDriver BiDi for trusted input, file uploads, and full-page screenshots).",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: {
          type: "string",
          enum: [
            "tabs",
            "open",
            "close",
            "focus",
            "navigate",
            "back",
            "forward",
            "reload",
            "snapshot",
            "text",
            "click",
            "fill",
            "hover",
            "select",
            "press",
            "scroll",
            "wait",
            "eval",
            "fetch",
            "cookies",
            "screenshot",
            "upload",
          ],
        },
        tabId: { description: "Optional tab id (defaults to active tab)" },
        url: { type: "string" },
        target: { type: "string", description: "Snapshot ref (@e1) or CSS selector for click/fill/hover/select/scroll/press/text" },
        value: { type: "string", description: "Input text for fill or option value/label for select" },
        key: { type: "string", description: "Keyboard key for press (e.g. Enter, Escape, Tab, ArrowDown)" },
        direction: { type: "string", enum: ["down", "up", "top", "bottom"], description: "Scroll direction" },
        pixels: { type: "number", description: "Scroll distance in pixels" },
        maxChars: { type: "number", description: "Maximum characters for action=text" },
        includeCookieValues: { type: "boolean", description: "Include raw cookie secret values when action=cookies (default false: redacted for LLM safety)" },
        text: { type: "string", description: "Text substring to wait for when action=wait" },
        urlIncludes: { type: "string", description: "URL substring to wait for when action=wait" },
        timeoutMs: { type: "number", description: "Timeout in milliseconds for wait or eval" },
        expression: { type: "string", description: "JavaScript expression for eval (runs in MAIN world by default)" },
        trusted: { type: "boolean", description: "Force real isTrusted=true input via Engine 2 (WebDriver BiDi)" },
        fullPage: { type: "boolean", description: "Capture full document screenshot via Engine 2 (WebDriver BiDi)" },
        selector: { type: "string", description: "CSS selector for file upload input or wait" },
        files: { type: "array", items: { type: "string" }, description: "Absolute local file paths for upload" },
        engine: { type: "string", enum: ["auto", "extension", "bidi"], default: "auto" },
      },
    },
  },
  {
    name: "tabpipe_list_adapters",
    description: "List or filter built-in and custom TabPipe / OpenCLI-compatible site adapters (42+ sites).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional keyword filter matching site, command, or description" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "tabpipe_run_adapter",
    description: "Run a site adapter (e.g., hackernews top, v2ex hot, github notifications, page read, page tables, page meta).",
    inputSchema: {
      type: "object",
      required: ["site", "command"],
      properties: {
        site: { type: "string" },
        command: { type: "string" },
        args: { type: "object", additionalProperties: true },
        confirmWrite: { type: "boolean", description: "Explicitly authorize execution of state-changing adapters marked access='write'" },
        engine: { type: "string", enum: ["auto", "extension", "bidi"], default: "auto" },
      },
    },
  },
];

export async function runMcpStdioServer(): Promise<void> {
  const cfg = resolveConfig();
  const client = new TabPipeClient(cfg);
  const registry = new AdapterRegistry();
  registry.registerMany(BUILTIN_ADAPTERS);
  await registry.loadDirectory(cfg.adaptersDir);

  const send = (msg: Record<string, unknown>) => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
  };

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let req: JsonRpcRequest;
    try {
      req = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      send({ id: null, error: { code: -32700, message: "Parse error" } });
      continue;
    }

    if (req.id === undefined) continue; // Notification

    try {
      if (req.method === "initialize") {
        send({
          id: req.id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "tabpipe", version: TABPIPE_VERSION },
          },
        });
        continue;
      }

      if (req.method === "ping") {
        send({ id: req.id, result: {} });
        continue;
      }

      if (req.method === "tools/list") {
        send({ id: req.id, result: { tools: TOOLS } });
        continue;
      }

      if (req.method === "tools/call") {
        const name = String(req.params?.name ?? "");
        const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
        let payload: unknown;

        if (name === "tabpipe_status") {
          payload = await client.ensureDaemon();
        } else if (name === "tabpipe_list_adapters") {
          const q = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
          payload = registry
            .list()
            .filter((a) => !q || a.site.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
            .map((a) => ({
              site: a.site,
              command: a.name,
              access: a.access,
              strategy: a.strategy,
              description: a.description,
              args: a.args,
            }));
        } else if (name === "tabpipe_browser") {
          const action = String(args.action ?? "");
          const engine = (args.engine === "extension" || args.engine === "bidi" ? args.engine : "auto") as EnginePreference;
          const includeValues = args.includeCookieValues === true;
          const { action: _a, engine: _e, includeCookieValues: _icv, ...rest } = args;
          const res = await client.browser(action, rest, engine);
          if (action === "cookies" && Array.isArray(res.data) && !includeValues) {
            payload = {
              ...res,
              data: res.data.map((c: Record<string, unknown>) => ({
                ...c,
                value: `<redacted:${String(c.value ?? "").length} chars>`,
              })),
            };
          } else {
            payload = res;
          }
        } else if (name === "tabpipe_run_adapter") {
          const site = String(args.site ?? "");
          const command = String(args.command ?? "");
          const engine = (args.engine === "extension" || args.engine === "bidi" ? args.engine : "auto") as EnginePreference;
          const adapterArgs = (args.args && typeof args.args === "object" ? args.args : {}) as Record<string, unknown>;
          const res = await registry.execute(site, command, adapterArgs, client, engine, {
            confirmWrite: args.confirmWrite === true,
          });
          payload = { site: res.spec.site, command: res.spec.name, data: res.data };
        } else {
          send({ id: req.id, error: { code: -32601, message: `Unknown tool: ${name}` } });
          continue;
        }

        send({
          id: req.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          },
        });
        continue;
      }

      send({ id: req.id, error: { code: -32601, message: `Method not found: ${req.method}` } });
    } catch (err) {
      const tp = toTabPipeError(err);
      send({
        id: req.id,
        result: {
          isError: true,
          content: [{ type: "text", text: JSON.stringify(tp.toJSON(), null, 2) }],
        },
      });
    }
  }
}
