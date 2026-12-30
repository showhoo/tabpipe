#!/usr/bin/env node
/**
 * Pure-Node (zero Python/external CLI dependency), deterministic builder and validator
 * for Mozilla AMO TabPipe Firefox MV3 extension packages:
 *   - dist-extension/tabpipe-firefox-<version>.xpi
 *   - dist-extension/tabpipe-firefox-<version>-source.zip
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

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
  { re: /https?:\/\/[^\s"']+\.js\b/i, label: "remote JavaScript URL" },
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

/**
 * Deterministic pure-Node ZIP writer using raw DEFLATE (method 8) and fixed DOS timestamp
 * (1980-01-01 00:00:00) so identical sources produce byte-for-byte identical archives.
 */
function writeDeterministicZip(entries, destZip) {
  fs.rmSync(destZip, { force: true });
  const sorted = [...entries].sort((a, b) => a.zipPath.localeCompare(b.zipPath));
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  // Fixed DOS date/time: 1980-01-01 00:00:00 -> date = 0x0021, time = 0x0000
  const DOS_TIME = 0x0000;
  const DOS_DATE = 0x0021;

  for (const item of sorted) {
    const raw = fs.readFileSync(item.absPath);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const useStore = compressed.length >= raw.length;
    const payload = useStore ? raw : compressed;
    const method = useStore ? 0 : 8;
    const crc = zlib.crc32(raw) >>> 0;
    const nameBuf = Buffer.from(item.zipPath, "utf8");

    // Local File Header (30 bytes + filename)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed 2.0
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(DOS_TIME, 10);
    lfh.writeUInt16LE(DOS_DATE, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localChunks.push(lfh, nameBuf, payload);

    // Central Directory Header (46 bytes + filename)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(DOS_TIME, 12);
    cdh.writeUInt16LE(DOS_DATE, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42);

    centralChunks.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(sorted.length, 8);
  eocd.writeUInt16LE(sorted.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(destZip, Buffer.concat([...localChunks, centralBuf, eocd]));
}

function collectFiles(baseDir, prefix = "", excludeNames = new Set()) {
  const out = [];
  for (const ent of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (excludeNames.has(ent.name)) continue;
    const full = path.join(baseDir, ent.name);
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      out.push(...collectFiles(full, rel, excludeNames));
    } else if (ent.isFile()) {
      out.push({ absPath: full, zipPath: rel });
    }
  }
  return out;
}

fs.mkdirSync(outDir, { recursive: true });
const ver = manifest.version;
const xpiPath = path.join(outDir, `tabpipe-firefox-${ver}.xpi`);
const srcZipPath = path.join(outDir, `tabpipe-firefox-${ver}-source.zip`);

// .xpi contains the extension files at archive root (excluding design source icon.svg)
writeDeterministicZip(collectFiles(extDir, "", new Set(["icon.svg"])), xpiPath);

// -source.zip contains full reproducible build context for AMO reviewers
const readmeEntries = fs
  .readdirSync(root)
  .filter((name) => /^README(\.[A-Za-z-]+)?\.md$/.test(name))
  .map((name) => ({ absPath: path.join(root, name), zipPath: name }));

const sourceEntries = [
  ...collectFiles(extDir, "extension"),
  { absPath: path.join(root, "assets", "logo.svg"), zipPath: "assets/logo.svg" },
  { absPath: path.join(root, "scripts", "build-extension.mjs"), zipPath: "scripts/build-extension.mjs" },
  { absPath: path.join(root, "scripts", "use-icon.mjs"), zipPath: "scripts/use-icon.mjs" },
  { absPath: path.join(root, "AMO-REVIEWER-NOTES.md"), zipPath: "AMO-REVIEWER-NOTES.md" },
  { absPath: path.join(root, "package.json"), zipPath: "package.json" },
  ...readmeEntries,
  { absPath: path.join(root, "LICENSE"), zipPath: "LICENSE" },
];
writeDeterministicZip(sourceEntries, srcZipPath);

const xpiSize = fs.statSync(xpiPath).size;
const srcSize = fs.statSync(srcZipPath).size;
console.log(`AMO Compliance Gate PASSED (gecko.id=${gecko.id}, min_ver=${gecko.strict_min_version}, zero-eval=OK)`);
console.log(`  XPI:    ${xpiPath} (${xpiSize} bytes)`);
console.log(`  Source: ${srcZipPath} (${srcSize} bytes)`);
