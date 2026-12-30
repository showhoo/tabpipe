import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(process.cwd());
const extDir = path.join(root, "extension");

test("Firefox MV3 extension manifest satisfies 2026 Mozilla AMO requirements", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8")) as Record<string, unknown>;
  assert.equal(manifest.manifest_version, 3);
  const bss = manifest.browser_specific_settings as { gecko?: { id?: string; strict_min_version?: string; data_collection_permissions?: { required?: string[] } } };
  assert.equal(bss.gecko?.id, "tabpipe@isot.si");
  assert.equal(bss.gecko?.strict_min_version, "140.0");
  assert.deepEqual(bss.gecko?.data_collection_permissions?.required, ["none"]);

  const bg = manifest.background as { scripts?: string[] };
  assert.ok(Array.isArray(bg.scripts) && bg.scripts.includes("background.js"));

  // Check EN and zh_CN locales + icons exist
  assert.ok(fs.existsSync(path.join(extDir, "_locales/en/messages.json")));
  assert.ok(fs.existsSync(path.join(extDir, "_locales/zh_CN/messages.json")));
  for (const sz of [16, 32, 48, 128]) {
    const icon = path.join(extDir, `icons/icon-${sz}.png`);
    assert.ok(fs.existsSync(icon), `Missing icon-${sz}.png`);
    const header = fs.readFileSync(icon).subarray(0, 8);
    assert.deepEqual([...header], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `icon-${sz}.png must be valid PNG`);
  }
});

test("Extension JS contains zero AMO-forbidden eval, new Function, or innerHTML assignments", () => {
  for (const rel of ["background.js", "popup.js", "pair-content.js"]) {
    const src = fs.readFileSync(path.join(extDir, rel), "utf8");
    assert.doesNotMatch(src, /\beval\s*\(/, `${rel} must not use eval()`);
    assert.doesNotMatch(src, /\bnew\s+Function\s*\(/, `${rel} must not use new Function()`);
    assert.doesNotMatch(src, /\.innerHTML\s*=/, `${rel} must not assign innerHTML`);
    assert.doesNotMatch(src, /document\.write\s*\(/, `${rel} must not call document.write()`);
  }
});
