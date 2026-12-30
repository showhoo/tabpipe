import YAML from "yaml";

export type OutputFormat = "table" | "json" | "ndjson" | "yaml" | "csv" | "md";

export function isOutputFormat(value: string): value is OutputFormat {
  return value === "table" || value === "json" || value === "ndjson" || value === "yaml" || value === "csv" || value === "md";
}

export function inferFormatFromPath(filePath: string): OutputFormat | null {
  const lower = filePath.trim().toLowerCase();
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".ndjson") || lower.endsWith(".jsonl")) return "ndjson";
  if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "yaml";
  if (lower.endsWith(".csv")) return "csv";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "md";
  return null;
}

function cellString(value: unknown, maxLen = 96): string {
  if (value === null || value === undefined) return "";
  let s: string;
  if (typeof value === "string") s = value;
  else if (typeof value === "number" || typeof value === "boolean") s = String(value);
  else s = JSON.stringify(value);
  s = s.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  if (s.length > maxLen) return `${s.slice(0, maxLen - 1)}…`;
  return s;
}

function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function displayWidth(str: string): number {
  let w = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    // Approximate East Asian Wide/Fullwidth characters for clean CJK table alignment
    w += code >= 0x1100 && (
      (code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0x20000 && code <= 0x3fffd)
    ) ? 2 : 1;
  }
  return w;
}

function padRightDisplay(str: string, target: number): string {
  const diff = target - displayWidth(str);
  return diff > 0 ? str + " ".repeat(diff) : str;
}

function normalizeRows(data: unknown, explicitColumns?: string[]): { columns: string[]; rows: Record<string, unknown>[] } {
  const arr = Array.isArray(data) ? data : [data];
  const rows: Record<string, unknown>[] = arr.map((item) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      return item as Record<string, unknown>;
    }
    return { value: item };
  });
  if (explicitColumns && explicitColumns.length > 0) {
    return { columns: explicitColumns, rows };
  }
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) seen.add(key);
  }
  return { columns: [...seen], rows };
}

export function formatOutput(data: unknown, format: OutputFormat = "table", columns?: string[]): string {
  if (format === "json") {
    return JSON.stringify(data, null, 2);
  }
  if (format === "yaml") {
    return YAML.stringify(data).trimEnd();
  }
  if (format === "ndjson") {
    const arr = Array.isArray(data) ? data : [data];
    return arr.map((item) => JSON.stringify(item)).join("\n");
  }

  const { columns: cols, rows } = normalizeRows(data, columns);
  if (rows.length === 0 || cols.length === 0) {
    return format === "csv" ? "" : "(no results)";
  }

  if (format === "csv") {
    const header = cols.map(csvEscape).join(",");
    const body = rows.map((r) => cols.map((c) => csvEscape(r[c])).join(","));
    return [header, ...body].join("\n");
  }

  if (format === "md") {
    const mdCell = (v: unknown) => {
      if (v === null || v === undefined) return "";
      const raw = typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v);
      const bounded = raw.length > 16000 ? `${raw.slice(0, 15999)}…` : raw;
      return bounded.trim().replace(/\r?\n/g, "<br>").replace(/\|/g, "\\|");
    };
    const header = `| ${cols.join(" | ")} |`;
    const sep = `| ${cols.map(() => "---").join(" | ")} |`;
    const body = rows.map((r) => `| ${cols.map((c) => mdCell(r[c])).join(" | ")} |`);
    return [header, sep, ...body].join("\n");
  }

  // Pretty CLI table
  const matrix = rows.map((r) => cols.map((c) => cellString(r[c], 72)));
  const widths = cols.map((c, idx) => {
    let w = displayWidth(c);
    for (const row of matrix) {
      const cw = displayWidth(row[idx] ?? "");
      if (cw > w) w = cw;
    }
    return Math.min(w, 72);
  });

  const head = cols.map((c, i) => padRightDisplay(c, widths[i] ?? 0)).join("  ");
  const rule = widths.map((w) => "─".repeat(w)).join("  ");
  const lines = matrix.map((row) => row.map((cell, i) => padRightDisplay(cell, widths[i] ?? 0)).join("  "));
  return [head, rule, ...lines].join("\n");
}
