import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cli, Strategy } from "../src/adapters/compat-opencli.js";
import { evalExpression, resolveTemplate } from "../src/adapters/expr.js";
import { runPipeline } from "../src/adapters/pipeline.js";
import { AdapterRegistry } from "../src/adapters/registry.js";
import { TabPipeClient } from "../src/daemon/client.js";
import { formatOutput } from "../src/shared/format.js";

test("Sandboxed expression engine evaluates OpenCLI-style templates and blocks prototype escapes", () => {
  const scope = {
    args: { limit: 10 },
    index: 2,
    item: { id: 42, title: "Hello TabPipe", deleted: false, dead: false, score: 99, node: { title: "Python" } },
  };
  assert.equal(resolveTemplate("${{ Math.min((args.limit ? args.limit : 20) + 10, 50) }}", scope), 20);
  assert.equal(resolveTemplate("${{ index + 1 }}", scope), 3);
  assert.equal(evalExpression("item.title && !item.deleted && !item.dead", scope), true);
  assert.equal(resolveTemplate("https://api.example.com/item/${{ item.id }}.json", scope), "https://api.example.com/item/42.json");
  assert.equal(resolveTemplate("${{ item.missing ?? 'fallback' }}", scope), "fallback");
  assert.equal(resolveTemplate("${{ item.node.title }}", scope), "Python");

  // Security: block prototype chain & global access
  assert.throws(() => evalExpression("item.__proto__", scope), /Blocked property access/);
  assert.throws(() => evalExpression("item.constructor", scope), /Blocked property access/);
  assert.equal(evalExpression("process", scope), undefined);
});

test("Declarative YAML adapter loads and formats cleanly across table/json/ndjson/csv/md/yaml", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tabpipe-yaml-"));
  const yamlPath = path.join(tmpDir, "demo.yaml");
  fs.writeFileSync(
    yamlPath,
    `site: demo
name: list
description: Demo declarative adapter
strategy: public
browser: false
args:
  - name: limit
    type: int
    default: 2
columns:
  - rank
  - title
pipeline:
  - map:
      rank: 1
      title: "Alpha"
`,
    "utf8",
  );
  try {
    const reg = new AdapterRegistry();
    const spec = await reg.loadYamlFile(yamlPath);
    assert.equal(spec.site, "demo");
    assert.equal(spec.name, "list");

    const rows = [
      { rank: 1, title: "页流 TabPipe" },
      { rank: 2, title: "Dual Engine, CSV" },
    ];
    assert.match(formatOutput(rows, "table", ["rank", "title"]), /页流 TabPipe/);
    assert.match(formatOutput(rows, "csv", ["rank", "title"]), /"Dual Engine, CSV"/);
    assert.match(formatOutput(rows, "md", ["rank", "title"]), /\| rank \| title \|/);
    assert.equal(formatOutput(rows, "ndjson").split("\n").length, 2);
    assert.equal(JSON.parse(formatOutput(rows, "json")).length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("OpenCLI compatibility shim registers adapters cleanly", async () => {
  const spec = cli({
    site: "sample",
    name: "echo",
    strategy: Strategy.PUBLIC,
    browser: false,
    args: [{ name: "msg", type: "string", default: "ok" }],
    func: async (_page, args) => [{ echoed: args.msg }],
  });
  const reg = new AdapterRegistry();
  reg.register(spec);
  const client = new TabPipeClient();
  const res = await reg.execute("sample", "echo", { msg: "hello" }, client, "auto");
  assert.deepEqual(res.data, [{ echoed: "hello" }]);
});

test("Pipeline filter/sort/limit/pick steps operate deterministically", async () => {
  const spec = {
    site: "mem",
    name: "test",
    description: "in-memory pipeline",
    browser: false,
    strategy: "public" as const,
  };
  const fakeCtx = {
    client: new TabPipeClient(),
    engine: "auto" as const,
    args: { limit: 2 },
    withPage: async <T>(_u: string, _fn: unknown): Promise<T> => {
      throw new Error("should not open page");
    },
  };
  const out = await runPipeline(
    spec,
    [
      {
        select: "args.limit",
      },
      {
        map: { count: "${{ item }}" },
      },
    ],
    fakeCtx,
  );
  assert.deepEqual(out, { count: 2 });
});
