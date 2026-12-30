export { defineAdapter } from "./adapters/types.js";
export type { AdapterAccess, AdapterContext, AdapterSpec, AdapterStrategy, ArgSpec, PageSession, PipelineStep } from "./adapters/types.js";
export { AdapterRegistry } from "./adapters/registry.js";
export { BUILTIN_ADAPTERS } from "./adapters/builtins/index.js";
export { evalExpression, resolveTemplate } from "./adapters/expr.js";
export { runPipeline } from "./adapters/pipeline.js";
export { TabPipeClient } from "./daemon/client.js";
export { TabPipeDaemon } from "./daemon/server.js";
export { BidiEngine, decodeBidiRemoteValue } from "./engines/bidi-engine.js";
export { discoverFirefoxBidiEndpoint, validateLoopbackBidiEndpoint } from "./engines/bidi-discovery.js";
export { ExtensionEngine } from "./engines/extension-engine.js";
export { DualEngineRouter } from "./engines/router.js";
export { resolveConfig, TABPIPE_VERSION } from "./shared/config.js";
export type { TabPipeConfig } from "./shared/config.js";
export {
  AdapterNotFoundError,
  AuthRequiredError,
  BridgeDisconnectedError,
  DomainBlockedError,
  EngineUpgradeRequiredError,
  TabPipeError,
  TimeoutError,
  ValidationError,
} from "./shared/errors.js";
export { formatOutput, inferFormatFromPath } from "./shared/format.js";
export type { OutputFormat } from "./shared/format.js";
export { fetchWithTimeout, isAllowedExtensionOrigin, isAllowedLoopbackHostHeader } from "./shared/http.js";
export { evaluateDomainPolicy, matchDomainPattern, parseHttpUrl } from "./shared/protocol.js";
export type { Capability, CookieEntry, DaemonStatus, DomainPolicy, EngineKind, EnginePreference, ScreenshotResult, SnapshotNode, SnapshotResult, TabInfo, TabLease } from "./shared/protocol.js";
