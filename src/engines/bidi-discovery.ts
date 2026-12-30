import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const DEFAULT_BIDI_PORTS = [9223, 9222] as const;

export function validateLoopbackBidiEndpoint(raw: string): string {
  const url = new URL(raw.trim());
  if (
    url.protocol !== "ws:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/session" ||
    url.search ||
    url.hash
  ) {
    throw new Error("BiDi endpoint must strictly match ws://127.0.0.1:PORT/session");
  }
  const port = Number(url.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`Invalid BiDi port: ${url.port}`);
  }
  return url.href;
}

export function parseDevToolsActivePortFile(content: string): number | null {
  const first = content.split(/\r?\n/, 1)[0]?.trim();
  if (!first || !/^\d+$/.test(first)) return null;
  const port = Number(first);
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : null;
}

export function firefoxProfileRoots(): string[] {
  const roots: string[] = [];
  const add = (dir?: string) => {
    if (!dir) return;
    const resolved = path.resolve(dir);
    if (!roots.includes(resolved)) roots.push(resolved);
  };
  add(process.env.TABPIPE_FIREFOX_PROFILE_ROOT);
  if (process.platform === "win32") {
    const appData = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
    add(path.join(appData, "Mozilla", "Firefox", "Profiles"));
    add(path.join(appData, "librewolf", "Profiles"));
  } else if (process.platform === "darwin") {
    add(path.join(os.homedir(), "Library", "Application Support", "Firefox", "Profiles"));
    add(path.join(os.homedir(), "Library", "Application Support", "librewolf", "Profiles"));
  } else {
    add(path.join(os.homedir(), ".mozilla", "firefox"));
    add(path.join(os.homedir(), ".librewolf"));
  }
  return roots;
}

export function scanDevToolsActivePorts(roots = firefoxProfileRoots()): number[] {
  const found: number[] = [];
  for (const root of roots) {
    try {
      if (!fs.existsSync(root)) continue;
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const portFile = path.join(root, entry.name, "DevToolsActivePort");
        if (!fs.existsSync(portFile)) continue;
        const port = parseDevToolsActivePortFile(fs.readFileSync(portFile, "utf8"));
        if (port && !found.includes(port)) found.push(port);
      }
    } catch {
      // Best-effort profile scan
    }
  }
  return found;
}

export function probeLoopbackPort(port: number, timeoutMs = 350): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

export interface BidiDiscoveryResult {
  endpoint: string | null;
  source: "env" | "devtools_active_port" | "port_probe" | "none";
}

export async function discoverFirefoxBidiEndpoint(opts?: {
  envUrl?: string;
  ports?: readonly number[];
  profileRoots?: string[];
  timeoutMs?: number;
}): Promise<BidiDiscoveryResult> {
  const envRaw = opts?.envUrl ?? process.env.TABPIPE_BIDI_URL;
  if (envRaw && envRaw.trim()) {
    const valid = validateLoopbackBidiEndpoint(envRaw);
    const port = Number(new URL(valid).port);
    if (await probeLoopbackPort(port, opts?.timeoutMs ?? 500)) {
      return { endpoint: valid, source: "env" };
    }
    return { endpoint: null, source: "none" };
  }

  const activePorts = scanDevToolsActivePorts(opts?.profileRoots);
  for (const port of activePorts) {
    if (await probeLoopbackPort(port, opts?.timeoutMs ?? 350)) {
      return { endpoint: `ws://127.0.0.1:${port}/session`, source: "devtools_active_port" };
    }
  }

  for (const port of opts?.ports ?? DEFAULT_BIDI_PORTS) {
    if (activePorts.includes(port)) continue;
    if (await probeLoopbackPort(port, opts?.timeoutMs ?? 350)) {
      return { endpoint: `ws://127.0.0.1:${port}/session`, source: "port_probe" };
    }
  }

  return { endpoint: null, source: "none" };
}
