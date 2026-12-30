import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DomainPolicy } from "./protocol.js";

export const TABPIPE_VERSION = "0.2.0";
export const DEFAULT_DAEMON_HOST = "127.0.0.1";
export const DEFAULT_DAEMON_PORT = 19480;

export interface TabPipeConfig {
  homeDir: string;
  daemonHost: string;
  daemonPort: number;
  adaptersDir: string;
  tokenPath: string;
  policyPath: string;
  pidPath: string;
}

export function resolveHomeDir(): string {
  if (process.env.TABPIPE_HOME && process.env.TABPIPE_HOME.trim()) {
    return path.resolve(process.env.TABPIPE_HOME.trim());
  }
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "TabPipe");
  }
  const xdg = process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config");
  return path.join(xdg, "tabpipe");
}

export function resolveConfig(overrides?: Partial<{ homeDir: string; port: number }>): TabPipeConfig {
  const homeDir = overrides?.homeDir ? path.resolve(overrides.homeDir) : resolveHomeDir();
  const envPort = process.env.TABPIPE_PORT ? Number(process.env.TABPIPE_PORT) : undefined;
  const port = overrides?.port ?? (envPort && Number.isInteger(envPort) && envPort >= 1024 && envPort <= 65535 ? envPort : DEFAULT_DAEMON_PORT);
  return {
    homeDir,
    daemonHost: DEFAULT_DAEMON_HOST,
    daemonPort: port,
    adaptersDir: path.join(homeDir, "adapters"),
    tokenPath: path.join(homeDir, "auth.token"),
    policyPath: path.join(homeDir, "policy.json"),
    pidPath: path.join(homeDir, "daemon.json"),
  };
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function writeFileAtomic(filePath: string, content: string, mode = 0o600): void {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, content, { encoding: "utf8", mode });
  fs.renameSync(tmp, filePath);
}

export function getOrCreateAuthToken(cfg: TabPipeConfig): string {
  if (process.env.TABPIPE_TOKEN && process.env.TABPIPE_TOKEN.trim().length >= 16) {
    return process.env.TABPIPE_TOKEN.trim();
  }
  try {
    if (fs.existsSync(cfg.tokenPath)) {
      const existing = fs.readFileSync(cfg.tokenPath, "utf8").trim();
      if (/^[a-f0-9]{32,128}$/i.test(existing)) {
        return existing;
      }
    }
  } catch {
    // Fall through to regenerate
  }
  const token = randomBytes(24).toString("hex");
  writeFileAtomic(cfg.tokenPath, `${token}\n`, 0o600);
  return token;
}

export function verifyTokenConstantTime(provided: string | undefined | null, expected: string): boolean {
  if (!provided || typeof provided !== "string") return false;
  const a = Buffer.from(provided.trim(), "utf8");
  const b = Buffer.from(expected.trim(), "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

export const DEFAULT_POLICY: DomainPolicy = {
  mode: "allow_all_except_blocked",
  allow: [],
  block: [],
};

export function loadDomainPolicy(cfg: TabPipeConfig): DomainPolicy {
  try {
    if (!fs.existsSync(cfg.policyPath)) return { ...DEFAULT_POLICY, allow: [], block: [] };
    const raw = JSON.parse(fs.readFileSync(cfg.policyPath, "utf8")) as Partial<DomainPolicy>;
    return {
      mode: raw.mode === "allowlist_only" ? "allowlist_only" : "allow_all_except_blocked",
      allow: Array.isArray(raw.allow) ? raw.allow.filter((x): x is string => typeof x === "string") : [],
      block: Array.isArray(raw.block) ? raw.block.filter((x): x is string => typeof x === "string") : [],
    };
  } catch {
    return { ...DEFAULT_POLICY, allow: [], block: [] };
  }
}

export function saveDomainPolicy(cfg: TabPipeConfig, policy: DomainPolicy): void {
  writeFileAtomic(cfg.policyPath, `${JSON.stringify(policy, null, 2)}\n`, 0o600);
}

export interface DaemonRuntimeState {
  pid: number;
  host: string;
  port: number;
  version: string;
  startedAt: string;
}

export function writeDaemonState(cfg: TabPipeConfig, state: DaemonRuntimeState): void {
  writeFileAtomic(cfg.pidPath, `${JSON.stringify(state, null, 2)}\n`, 0o600);
}

export function readDaemonState(cfg: TabPipeConfig): DaemonRuntimeState | null {
  try {
    if (!fs.existsSync(cfg.pidPath)) return null;
    return JSON.parse(fs.readFileSync(cfg.pidPath, "utf8")) as DaemonRuntimeState;
  } catch {
    return null;
  }
}

export function clearDaemonState(cfg: TabPipeConfig): void {
  try {
    fs.rmSync(cfg.pidPath, { force: true });
  } catch {
    // ignore
  }
}
