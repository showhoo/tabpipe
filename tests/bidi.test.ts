import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { WebSocketServer } from "ws";
import { parseDevToolsActivePortFile, validateLoopbackBidiEndpoint } from "../src/engines/bidi-discovery.js";
import { BidiEngine, decodeBidiRemoteValue } from "../src/engines/bidi-engine.js";

test("BiDi discovery validates strictly loopback endpoints and parses DevToolsActivePort", () => {
  assert.equal(validateLoopbackBidiEndpoint("ws://127.0.0.1:9223/session"), "ws://127.0.0.1:9223/session");
  assert.throws(() => validateLoopbackBidiEndpoint("ws://192.168.1.10:9223/session"));
  assert.throws(() => validateLoopbackBidiEndpoint("wss://127.0.0.1:9223/session"));
  assert.throws(() => validateLoopbackBidiEndpoint("ws://user:pass@127.0.0.1:9223/session"));
  assert.throws(() => validateLoopbackBidiEndpoint("ws://127.0.0.1:9223/other"));

  assert.equal(parseDevToolsActivePortFile("9223\n/devtools/browser/abc"), 9223);
  assert.equal(parseDevToolsActivePortFile("80\n"), null);
  assert.equal(parseDevToolsActivePortFile("not-a-port"), null);
});

test("decodeBidiRemoteValue decodes nested objects, arrays and primitives", () => {
  const raw = {
    type: "object",
    value: [
      ["title", { type: "string", value: "TabPipe" }],
      ["count", { type: "number", value: 3 }],
      ["items", { type: "array", value: [{ type: "boolean", value: true }, { type: "null" }] }],
    ],
  };
  assert.deepEqual(decodeBidiRemoteValue(raw), { title: "TabPipe", count: 3, items: [true, null] });
});

test("BidiEngine communicates over real WebDriver BiDi JSON-RPC for eval, screenshot and setFiles", async () => {
  const server = http.createServer();
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    if (req.url === "/session") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.on("message", (buf) => {
          const msg = JSON.parse(buf.toString("utf8")) as { id: number; method: string; params: Record<string, unknown> };
          let result: unknown = {};
          if (msg.method === "session.new") {
            result = { sessionId: "bidi-sess-12345678", capabilities: { browserName: "firefox" } };
          } else if (msg.method === "browsingContext.getTree") {
            result = { contexts: [{ context: "ctx-abc", url: "https://isot.si/tabpipe/" }] };
          } else if (msg.method === "script.evaluate") {
            result = { type: "success", result: { type: "string", value: "TabPipe Docs" } };
          } else if (msg.method === "browsingContext.captureScreenshot") {
            assert.equal(msg.params.origin, "document");
            result = { data: "iVBORw0KGgoAAAANSUhEUg==" };
          } else if (msg.method === "browsingContext.locateNodes") {
            result = { nodes: [{ sharedId: "node-file-1" }] };
          } else if (msg.method === "input.setFiles") {
            result = {};
          }
          ws.send(JSON.stringify({ id: msg.id, type: "success", result }));
        });
      });
    } else {
      socket.destroy();
    }
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  const bidi = new BidiEngine(`ws://127.0.0.1:${port}/session`);
  try {
    const ok = await bidi.connect();
    assert.equal(ok, true);
    assert.equal(bidi.getSessionId(), "bidi-sess-12345678");

    const tabs = await bidi.listTabs();
    assert.equal(tabs.length, 1);
    assert.equal(tabs[0]?.title, "TabPipe Docs");

    const shot = await bidi.screenshot("ctx-abc", { fullPage: true });
    assert.equal(shot.fullPage, true);
    assert.equal(shot.engine, "bidi");

    const up = await bidi.setFiles("ctx-abc", "input[type=file]", ["C:\\demo\\a.pdf"]);
    assert.equal(up.uploaded, true);
    assert.equal(up.count, 1);
  } finally {
    bidi.disconnect();
    wss.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
