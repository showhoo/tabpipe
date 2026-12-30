#!/usr/bin/env node
import { TabPipeDaemon } from "./server.js";

async function main(): Promise<void> {
  const daemon = new TabPipeDaemon();
  const { host, port } = await daemon.start();
  const foreground = process.argv.includes("--foreground");
  if (foreground) {
    process.stdout.write(`TabPipe daemon v${daemon.getStatus().version} listening on http://${host}:${port}\n`);
    process.stdout.write(`Extension WS endpoint: ws://${host}:${port}/ws/extension\n`);
  }

  const shutdown = async () => {
    await daemon.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  process.stderr.write(`TabPipe daemon failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
