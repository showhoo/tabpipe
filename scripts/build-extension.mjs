#!/usr/bin/env node
/**
 * Builds and validates AMO-ready TabPipe Firefox MV3 extension packages:
 *   - dist-extension/tabpipe-firefox-<version>.xpi
 *   - dist-extension/tabpipe-firefox-<version>-source.zip
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extDir = path.join(root, "extension");
const outDir = path.join(root, "dist-extension");

const manifestPath = path.join(extDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

// 1. Strict AMO compliance static gate
const errors = [];
if (manifest.manifest_version !== 3) errors.push("manifest_version must be 3");
const gecko = manifest.browser_specific_settings?.gecko;
if (!gecko?.id) errors.push("browser_specific_settings.gecko.id is required");
if (!gecko?.strict_min_version) errors.push("browser_specific_settings.gecko.strict_min_version is required");
if (!Array.isArray(gecko?.data_collection_permissions?.required)) {
  errors.push("browser_specific_settings.gecko.data_collection_permissions.required is required for AMO");
}
if (!Array.isArray(manifest.background?.scripts) || manifest.background.scripts.length === 0) {
  errors.push("Firefox MV3 requires background.scripts (Event Page)");
}

// Verify icons exist
for (const iconRel of Object.values(manifest.icons || {})) {
  if (!fs.existsSync(path.join(extDir, String(iconRel)))) {
    errors.push(`Missing icon file: ${iconRel}`);
  }
}

// Verify ZERO forbidden eval / new Function / innerHTML / remote script in extension JS
const jsFiles = ["background.js", "popup.js", "pair-content.js"];
const forbidden = [
  { re: /\beval\s*\(/, label: "eval()" },
  { re: /\bnew\s+Function\s*\(/, label: "new Function()" },
  { re: /\.innerHTML\s*=/, label: "innerHTML assignment" },
  { re: /document\.write\s*\(/, label: "document.write()" },
];
for (const rel of jsFiles) {
  const src = fs.readFileSync(path.join(extDir, rel), "utf8");
  for (const rule of forbidden) {
    if (rule.re.test(src)) {
      errors.push(`Forbidden AMO pattern ${rule.label} found in extension/${rel}`);
    }
  }
}

if (errors.length > 0) {
  console.error("AMO Compliance Gate FAILED:\n - " + errors.join("\n - "));
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const ver = manifest.version;
const xpiPath = path.join(outDir, `tabpipe-firefox-${ver}.xpi`);
const srcZipPath = path.join(outDir, `tabpipe-firefox-${ver}-source.zip`);

function zipDir(sourceDir, destZip, excludePatterns = []) {
  fs.rmSync(destZip, { force: true });
  const py = `
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
excludes = set(sys.argv[3:])
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for base, dirs, files in os.walk(src):
        dirs[:] = sorted(d for d in dirs if d not in excludes)
        for fn in sorted(files):
            if fn in excludes:
                continue
            full = os.path.join(base, fn)
            rel = os.path.relpath(full, src).replace(os.sep, "/")
            zf.write(full, rel)
`;
  execFileSync("python", ["-c", py, sourceDir, destZip, ...excludePatterns], { stdio: "inherit" });
}

zipDir(extDir, xpiPath, ["icon.svg"]);
zipDir(extDir, srcZipPath, []);

const xpiSize = fs.statSync(xpiPath).size;
const srcSize = fs.statSync(srcZipPath).size;
console.log(`AMO Compliance Gate PASSED (gecko.id=${gecko.id}, min_ver=${gecko.strict_min_version}, zero-eval=OK)`);
console.log(`  XPI:    ${xpiPath} (${xpiSize} bytes)`);
console.log(`  Source: ${srcZipPath} (${srcSize} bytes)`);
