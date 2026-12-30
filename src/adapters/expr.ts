/**
 * Sandboxed expression & template evaluator for declarative YAML / OpenCLI-compatible pipelines.
 * Supports `${{ expr }}` interpolation without `eval()` or `new Function()`.
 */

const BLOCKED_PROPS = new Set(["__proto__", "constructor", "prototype", "__defineGetter__", "__defineSetter__"]);

type TokenType = "num" | "str" | "id" | "op" | "punc" | "eof";
interface Token {
  type: TokenType;
  value: string;
}

const MULTI_OPS = new Set(["===", "!==", "==", "!=", "<=", ">=", "&&", "||", "??"]);
const SINGLE_OPS = new Set(["+", "-", "*", "/", "%", "!", "<", ">", "?", ":"]);
const PUNCS = new Set(["(", ")", "[", "]", ".", ","]);

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let out = "";
      i++;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === "\\" && i + 1 < src.length) {
          const next = src[++i]!;
          out += next === "n" ? "\n" : next === "t" ? "\t" : next === "r" ? "\r" : next;
        } else {
          out += src[i]!;
        }
        i++;
      }
      if (src[i] !== quote) throw new Error(`Unterminated string literal in expression: ${src}`);
      i++;
      tokens.push({ type: "str", value: out });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let num = "";
      let hasDot = false;
      while (i < src.length) {
        const c = src[i]!;
        if (/[0-9]/.test(c)) {
          num += c;
          i++;
        } else if (c === "." && !hasDot && /[0-9]/.test(src[i + 1] ?? "")) {
          hasDot = true;
          num += c;
          i++;
        } else {
          break;
        }
      }
      tokens.push({ type: "num", value: num });
      continue;
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      let id = "";
      while (i < src.length && /[a-zA-Z0-9_$]/.test(src[i]!)) id += src[i++];
      tokens.push({ type: "id", value: id });
      continue;
    }
    if (src.slice(i, i + 3) === "?.[") {
      tokens.push({ type: "punc", value: "?.[" });
      i += 3;
      continue;
    }
    if (src.slice(i, i + 2) === "?.") {
      tokens.push({ type: "punc", value: "?." });
      i += 2;
      continue;
    }
    const three = src.slice(i, i + 3);
    if (MULTI_OPS.has(three)) {
      tokens.push({ type: "op", value: three });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (MULTI_OPS.has(two)) {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if (SINGLE_OPS.has(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (PUNCS.has(ch)) {
      tokens.push({ type: "punc", value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in expression: ${src}`);
  }
  tokens.push({ type: "eof", value: "" });
  return tokens;
}

const SAFE_GLOBALS: Record<string, unknown> = {
  Math: Object.freeze({
    min: Math.min,
    max: Math.max,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
    abs: Math.abs,
  }),
  String: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
  Number: (v: unknown) => Number(v),
  Boolean: (v: unknown) => Boolean(v),
  encodeURIComponent: (v: unknown) => encodeURIComponent(String(v ?? "")),
  len: (v: unknown) => (Array.isArray(v) || typeof v === "string" ? v.length : 0),
  trim: (v: unknown) => String(v ?? "").trim(),
  lower: (v: unknown) => String(v ?? "").toLowerCase(),
  upper: (v: unknown) => String(v ?? "").toUpperCase(),
  slice: (v: unknown, start: number, end?: number) =>
    Array.isArray(v) || typeof v === "string" ? v.slice(start, end) : v,
  join: (v: unknown, sep = ", ") => (Array.isArray(v) ? v.join(sep) : String(v ?? "")),
};

class Parser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly scope: Record<string, unknown>,
  ) {}

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: "eof", value: "" };
  }

  private next(): Token {
    return this.tokens[this.pos++] ?? { type: "eof", value: "" };
  }

  private match(type: TokenType, value?: string): boolean {
    const t = this.peek();
    if (t.type !== type) return false;
    if (value !== undefined && t.value !== value) return false;
    this.pos++;
    return true;
  }

  parse(): unknown {
    const val = this.parseTernary();
    if (this.peek().type !== "eof") {
      throw new Error(`Unexpected token "${this.peek().value}"`);
    }
    return val;
  }

  private parseTernary(): unknown {
    const cond = this.parseNullish();
    if (this.match("op", "?")) {
      const truthy = this.parseTernary();
      if (!this.match("op", ":")) throw new Error("Expected ':' in ternary expression");
      const falsy = this.parseTernary();
      return cond ? truthy : falsy;
    }
    return cond;
  }

  private parseNullish(): unknown {
    let left = this.parseOr();
    while (this.match("op", "??")) {
      const right = this.parseOr();
      left = left !== null && left !== undefined ? left : right;
    }
    return left;
  }

  private parseOr(): unknown {
    let left = this.parseAnd();
    while (this.match("op", "||")) {
      const right = this.parseAnd();
      left = left || right;
    }
    return left;
  }

  private parseAnd(): unknown {
    let left = this.parseEquality();
    while (this.match("op", "&&")) {
      const right = this.parseEquality();
      left = left && right;
    }
    return left;
  }

  private parseEquality(): unknown {
    let left = this.parseComparison();
    while (this.peek().type === "op" && ["===", "!==", "==", "!="].includes(this.peek().value)) {
      const op = this.next().value;
      const right = this.parseComparison();
      if (op === "===") left = left === right;
      else if (op === "!==") left = left !== right;
      else if (op === "==") left = left == right; // eslint-disable-line eqeqeq
      else left = left != right; // eslint-disable-line eqeqeq
    }
    return left;
  }

  private parseComparison(): unknown {
    let left = this.parseAdditive();
    while (this.peek().type === "op" && ["<", "<=", ">", ">="].includes(this.peek().value)) {
      const op = this.next().value;
      const right = this.parseAdditive();
      if (op === "<") left = Number(left) < Number(right);
      else if (op === "<=") left = Number(left) <= Number(right);
      else if (op === ">") left = Number(left) > Number(right);
      else left = Number(left) >= Number(right);
    }
    return left;
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative();
    while (this.peek().type === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.next().value;
      const right = this.parseMultiplicative();
      if (op === "+") {
        left = typeof left === "string" || typeof right === "string"
          ? `${left ?? ""}${right ?? ""}`
          : Number(left) + Number(right);
      } else {
        left = Number(left) - Number(right);
      }
    }
    return left;
  }

  private parseMultiplicative(): unknown {
    let left = this.parseUnary();
    while (this.peek().type === "op" && ["*", "/", "%"].includes(this.peek().value)) {
      const op = this.next().value;
      const right = this.parseUnary();
      if (op === "*") left = Number(left) * Number(right);
      else if (op === "/") left = Number(left) / Number(right);
      else left = Number(left) % Number(right);
    }
    return left;
  }

  private parseUnary(): unknown {
    if (this.match("op", "!")) return !this.parseUnary();
    if (this.match("op", "-")) return -Number(this.parseUnary());
    if (this.match("op", "+")) return +Number(this.parseUnary());
    return this.parsePostfix();
  }

  private parsePostfix(): unknown {
    let obj = this.parsePrimary();
    let parent: unknown = undefined;
    while (true) {
      const isDot = this.match("punc", ".");
      const isOptDot = !isDot && this.match("punc", "?.");
      if (isDot || isOptDot) {
        const prop = this.next();
        if (prop.type !== "id") throw new Error(`Expected property name after '.', got "${prop.value}"`);
        if (BLOCKED_PROPS.has(prop.value)) throw new Error(`Blocked property access: ${prop.value}`);
        if (obj === null || obj === undefined) {
          parent = undefined;
          obj = undefined;
        } else {
          parent = obj;
          obj = (obj as Record<string, unknown>)[prop.value];
        }
      } else if (this.match("punc", "[") || this.match("punc", "?.[")) {
        const idx = this.parseTernary();
        if (!this.match("punc", "]")) throw new Error("Expected ']'");
        const key = String(idx);
        if (BLOCKED_PROPS.has(key)) throw new Error(`Blocked property access: ${key}`);
        if (obj === null || obj === undefined) {
          parent = undefined;
          obj = undefined;
        } else {
          parent = obj;
          obj = (obj as Record<string, unknown>)[key];
        }
      } else if (this.match("punc", "(")) {
        const args: unknown[] = [];
        if (!this.match("punc", ")")) {
          do {
            args.push(this.parseTernary());
          } while (this.match("punc", ","));
          if (!this.match("punc", ")")) throw new Error("Expected ')'");
        }
        if (typeof obj !== "function") {
          throw new Error("Attempted to call non-function in expression.");
        }
        // Only allow calling safe built-in functions or pure string/array methods
        const fn = obj as (...a: unknown[]) => unknown;
        if (parent !== undefined && (typeof parent === "string" || Array.isArray(parent))) {
          const allowedMethods = new Set([
            "trim", "toLowerCase", "toUpperCase", "slice", "split", "includes", "startsWith", "endsWith",
            "replace", "join", "indexOf",
          ]);
          if (!allowedMethods.has(fn.name)) {
            throw new Error(`Disallowed method call "${fn.name}" in sandboxed expression.`);
          }
          obj = fn.apply(parent, args);
        } else {
          obj = fn.apply(parent, args);
        }
        parent = undefined;
      } else {
        break;
      }
    }
    return obj;
  }

  private parsePrimary(): unknown {
    const t = this.next();
    if (t.type === "num") return Number(t.value);
    if (t.type === "str") return t.value;
    if (t.type === "id") {
      if (t.value === "true") return true;
      if (t.value === "false") return false;
      if (t.value === "null") return null;
      if (t.value === "undefined") return undefined;
      if (BLOCKED_PROPS.has(t.value)) throw new Error(`Blocked identifier: ${t.value}`);
      if (Object.prototype.hasOwnProperty.call(this.scope, t.value)) return this.scope[t.value];
      if (Object.prototype.hasOwnProperty.call(SAFE_GLOBALS, t.value)) return SAFE_GLOBALS[t.value];
      return undefined;
    }
    if (t.type === "punc" && t.value === "(") {
      const inner = this.parseTernary();
      if (!this.match("punc", ")")) throw new Error("Expected ')'");
      return inner;
    }
    if (t.type === "punc" && t.value === "[") {
      const arr: unknown[] = [];
      if (!this.match("punc", "]")) {
        do {
          arr.push(this.parseTernary());
        } while (this.match("punc", ","));
        if (!this.match("punc", "]")) throw new Error("Expected ']'");
      }
      return arr;
    }
    throw new Error(`Unexpected token "${t.value}"`);
  }
}

export function evalExpression(expr: string, scope: Record<string, unknown>): unknown {
  const tokens = tokenize(expr.trim());
  return new Parser(tokens, scope).parse();
}

const WHOLE_TEMPLATE_RE = /^\$\{\{([\s\S]+?)\}\}$/;
const INLINE_TEMPLATE_RE = /\$\{\{([\s\S]+?)\}\}/g;

export function resolveTemplate(value: unknown, scope: Record<string, unknown>): unknown {
  if (typeof value === "string") {
    const trimmed = value.trim();
    const whole = WHOLE_TEMPLATE_RE.exec(trimmed);
    if (whole && whole[1] !== undefined && !trimmed.slice(whole[0].length)) {
      // Ensure there is only a single `${{ ... }}` wrapping the whole string
      const count = trimmed.match(INLINE_TEMPLATE_RE)?.length ?? 0;
      if (count === 1) {
        return evalExpression(whole[1], scope);
      }
    }
    if (!value.includes("${{")) return value;
    return value.replace(INLINE_TEMPLATE_RE, (_, expr: string) => {
      const evaluated = evalExpression(expr, scope);
      return evaluated === null || evaluated === undefined ? "" : String(evaluated);
    });
  }
  if (Array.isArray(value)) {
    return value.map((v) => resolveTemplate(v, scope));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveTemplate(v, scope);
    }
    return out;
  }
  return value;
}
