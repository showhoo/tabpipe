import { TABPIPE_VERSION } from "./config.js";
import { TabPipeError, TimeoutError } from "./errors.js";

export interface FetchWithTimeoutOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
}

const TRANSIENT_STATUSES = new Set([408, 425, 502, 503, 504]);

/**
 * Wrapper around global `fetch` with deterministic AbortController timeout
 * and bounded transient retry for idempotent GET/HEAD requests.
 */
export async function fetchWithTimeout(url: string, opts: FetchWithTimeoutOptions = {}): Promise<Response> {
  const { timeoutMs = 15_000, retries = 1, headers, ...init } = opts;
  const method = (init.method ?? "GET").toUpperCase();
  const canRetry = (method === "GET" || method === "HEAD") && retries > 0;
  const maxAttempts = canRetry ? retries + 1 : 1;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        method,
        headers: {
          "User-Agent": `TabPipe/${TABPIPE_VERSION} (+https://isot.si/tabpipe/)`,
          ...(headers instanceof Headers ? Object.fromEntries(headers.entries()) : (headers as Record<string, string> | undefined)),
        },
        signal: controller.signal,
      });
      if (canRetry && attempt < maxAttempts && TRANSIENT_STATUSES.has(res.status)) {
        await new Promise((r) => setTimeout(r, 300 * attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      const isAbort = err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
      if (canRetry && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 300 * attempt));
        continue;
      }
      if (isAbort) {
        throw new TimeoutError(`http.${method} ${url}`, timeoutMs);
      }
      throw new TabPipeError(`Network request failed for ${url}: ${err instanceof Error ? err.message : String(err)}`, {
        code: "EXECUTION_ERROR",
        retryable: true,
        cause: err,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  throw new TimeoutError(`http.${method} ${url}`, timeoutMs);
}

/**
 * Prevents DNS-rebinding attacks against the loopback HTTP/WS daemon by
 * allowing only `127.0.0.1` or `localhost` Host headers.
 */
export function isAllowedLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const raw = hostHeader.trim().toLowerCase();
  const hostOnly = raw.startsWith("[") ? raw.split("]")[0] + "]" : (raw.split(":")[0] ?? "");
  return hostOnly === "127.0.0.1" || hostOnly === "localhost" || hostOnly === "[::1]";
}

/**
 * Restricts browser-initiated cross-origin requests to WebExtension origins only.
 * CLI / Node clients omit `Origin` and authenticate with the local Bearer token.
 */
export function isAllowedExtensionOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return origin.startsWith("moz-extension://") || origin.startsWith("chrome-extension://");
}
