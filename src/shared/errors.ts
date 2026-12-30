export type ErrorCode =
  | "AUTH_REQUIRED"
  | "BRIDGE_DISCONNECTED"
  | "ENGINE_UPGRADE_REQUIRED"
  | "DOMAIN_BLOCKED"
  | "ADAPTER_NOT_FOUND"
  | "VALIDATION_ERROR"
  | "TIMEOUT"
  | "EXECUTION_ERROR"
  | "DAEMON_UNAVAILABLE";

export interface TabPipeErrorOptions {
  code: ErrorCode;
  hint?: string;
  retryable?: boolean;
  details?: Record<string, unknown>;
  cause?: unknown;
}

export class TabPipeError extends Error {
  readonly code: ErrorCode;
  readonly hint?: string;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(message: string, options: TabPipeErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "TabPipeError";
    this.code = options.code;
    this.hint = options.hint;
    this.retryable = options.retryable ?? false;
    this.details = options.details;
  }

  toJSON(): Record<string, unknown> {
    return {
      error: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      retryable: this.retryable,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export class AuthRequiredError extends TabPipeError {
  constructor(site: string, hint?: string) {
    super(`Authentication required for "${site}".`, {
      code: "AUTH_REQUIRED",
      hint: hint ?? `Open ${site} in your Firefox browser, sign in, and re-run the command.`,
      retryable: false,
      details: { site },
    });
    this.name = "AuthRequiredError";
  }
}

export class BridgeDisconnectedError extends TabPipeError {
  constructor(message = "TabPipe Firefox extension is not connected to the local daemon.") {
    super(message, {
      code: "BRIDGE_DISCONNECTED",
      hint: "Install/load the TabPipe Firefox extension, copy the pairing token via `tabpipe daemon token`, and click Connect in the popup.",
      retryable: true,
    });
    this.name = "BridgeDisconnectedError";
  }
}

export class EngineUpgradeRequiredError extends TabPipeError {
  constructor(capability: string, detail?: string) {
    super(
      detail ?? `Operation requires WebDriver BiDi capability "${capability}", but no Firefox BiDi session was discovered.`,
      {
        code: "ENGINE_UPGRADE_REQUIRED",
        hint: "Launch Firefox with `--remote-debugging-port 9223` (or set TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session) to unlock Engine 2 (WebDriver BiDi).",
        retryable: true,
        details: { capability },
      },
    );
    this.name = "EngineUpgradeRequiredError";
  }
}

export class DomainBlockedError extends TabPipeError {
  constructor(url: string, reason: string) {
    super(`Blocked URL "${url}": ${reason}`, {
      code: "DOMAIN_BLOCKED",
      hint: "Inspect or update your policy with `tabpipe policy show` / `tabpipe policy allow <domain>`.",
      retryable: false,
      details: { url, reason },
    });
    this.name = "DomainBlockedError";
  }
}

export class AdapterNotFoundError extends TabPipeError {
  constructor(site: string, command?: string) {
    const label = command ? `${site} ${command}` : site;
    super(`Adapter command "${label}" not found.`, {
      code: "ADAPTER_NOT_FOUND",
      hint: "Run `tabpipe adapters list` to inspect installed built-in and custom adapters.",
      retryable: false,
      details: { site, command },
    });
    this.name = "AdapterNotFoundError";
  }
}

export class ValidationError extends TabPipeError {
  constructor(message: string, hint?: string) {
    super(message, {
      code: "VALIDATION_ERROR",
      hint,
      retryable: false,
    });
    this.name = "ValidationError";
  }
}

export class TimeoutError extends TabPipeError {
  constructor(operation: string, timeoutMs: number) {
    super(`Operation "${operation}" timed out after ${timeoutMs}ms.`, {
      code: "TIMEOUT",
      retryable: true,
      details: { operation, timeoutMs },
    });
    this.name = "TimeoutError";
  }
}

export function toTabPipeError(err: unknown): TabPipeError {
  if (err instanceof TabPipeError) return err;
  if (err instanceof Error) {
    return new TabPipeError(err.message, { code: "EXECUTION_ERROR", cause: err });
  }
  return new TabPipeError(String(err), { code: "EXECUTION_ERROR" });
}
