import { isMap, isPair, isScalar, isSeq, parseAllDocuments, visit, type Document, type YAMLError } from "yaml";

/** One problem found in the text. Lines and columns start at 1; columns count UTF-16 code units, like most editors. */
export interface Issue {
  /** A stable identifier, e.g. "tab-indent" or "yaml11-boolean". */
  code: IssueCode;
  /** What is wrong, in one sentence. */
  message: string;
  /** How to fix it, when there is a common fix. */
  hint?: string;
  line: number;
  column: number;
  /** Position in the text, counted from 0. */
  offset: number;
  /** Where in the data it happened, e.g. "$.jobs.build.steps[2]". "$" is the top level. */
  path: string;
  /** Which document, counted from 0, when the text has several (separated by ---). */
  document: number;
}

export type IssueCode =
  | "tab-indent"
  | "missing-space-after-colon"
  | "missing-value"
  | "colon-in-value"
  | "bad-indent"
  | "multiline-key"
  | "unclosed-quote"
  | "unclosed-bracket"
  | "invalid-escape"
  | "duplicate-key"
  | "unknown-alias"
  | "too-many-aliases"
  | "syntax"
  | "yaml11-boolean"
  | "yaml11-octal"
  | "yaml11-base60"
  | "number-loses-digits";

export interface CheckOptions {
  /** What to do with a key that appears twice in one map. YAML requires unique keys. Default: "error". */
  duplicateKeys?: "error" | "warn" | "ignore";
  /** Warn about values that other YAML parsers read differently (NO, yes, 0755, 3.10, 22:22). Default: true. */
  portability?: boolean;
  /** Most aliases (*name) allowed while building the value, to stop "billion laughs" attacks. Default: 100. */
  maxAliasCount?: number;
}

export interface CheckResult {
  valid: boolean;
  /** The parsed value when valid: one document's value, or an array when the text has several documents. */
  value?: unknown;
  /** How many documents the text holds. */
  documents: number;
  /** The first error, when not valid. */
  error?: Issue;
  /** Every error, in order. */
  errors: Issue[];
  /** Problems that don't stop parsing, such as values other parsers read differently. */
  warnings: Issue[];
}

const SAFE_KEY = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const step = (p: string | number) => (typeof p === "number" ? `[${p}]` : SAFE_KEY.test(p) ? `.${p}` : `[${JSON.stringify(p)}]`);
const preview = (v: string) => (v.length > 30 ? v.slice(0, 27) + "…" : v);

function lineStarts(text: string) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10) starts.push(i + 1);
    else if (c === 13) {
      if (text.charCodeAt(i + 1) === 10) i++;
      starts.push(i + 1);
    }
  }
  return starts;
}

/** The data path from visit()'s ancestor list. */
function pathFrom(ancestors: readonly unknown[], node: unknown): string {
  let s = "$";
  const chain = [...ancestors, node];
  for (let i = 0; i < chain.length; i++) {
    const n = chain[i];
    if (isPair(n)) {
      const k = isScalar(n.key) ? n.key.value : n.key;
      s += step(String(k));
    } else if (isSeq(n) && i + 1 < chain.length) {
      const idx = n.items.indexOf(chain[i + 1] as never);
      if (idx >= 0) s += step(idx);
    }
  }
  return s;
}

/**
 * The path of the deepest map or list containing `offset`. Only collections are used, because around a syntax error
 * the parser's guesses about keys and scalars can be misleading.
 */
function pathAt(doc: Document, offset: number): string {
  let best = "$";
  let bestSize = Infinity;
  visit(doc, {
    Node(_key, node, ancestors) {
      const r = node.range;
      if (!r || !(isMap(node) || isSeq(node))) return;
      if (offset >= r[0] && offset <= r[2] && r[2] - r[0] <= bestSize) {
        bestSize = r[2] - r[0];
        best = pathFrom(ancestors, node);
      }
    },
  });
  return best;
}

class Checker {
  private starts: number[];
  constructor(readonly text: string) {
    this.starts = lineStarts(text);
  }

  pos(offset: number) {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - this.starts[lo]! + 1 };
  }

  lineText(line: number) {
    const from = this.starts[line - 1] ?? 0;
    const to = this.starts[line] ?? this.text.length;
    return this.text.slice(from, to).replace(/\r?\n$|\r$/, "");
  }

  issue(code: IssueCode, offset: number, message: string, hint: string | undefined, path: string, document: number): Issue {
    const { line, column } = this.pos(offset);
    return { code, message, ...(hint ? { hint } : {}), line, column, offset, path, document };
  }

  /** Turns one of the yaml package's errors into a plain-English issue. */
  fromYaml(e: YAMLError, doc: Document, index: number): Issue {
    const at = e.pos[0];
    const first = e.message.split("\n")[0]!;
    const { line } = this.pos(at);
    const src = this.lineText(line);
    const path = pathAt(doc, at);
    const make = (code: IssueCode, message: string, hint?: string, offset = at) => this.issue(code, offset, message, hint, path, index);

    switch (e.code) {
      case "TAB_AS_INDENT":
        return make("tab-indent", "YAML doesn't allow tabs for indentation.", "Replace the tab with spaces.");
      case "BAD_DQ_ESCAPE":
        return make("invalid-escape", "Invalid escape in a double-quoted string.", 'Double the backslash (C:\\\\data), or use single quotes, which keep backslashes as they are: \'C:\\data\'.');
      case "DUPLICATE_KEY":
        return make("duplicate-key", "This key appears twice in the same map.", "Remove or rename one of them.");
      case "MULTILINE_IMPLICIT_KEY":
        return make("multiline-key", "A key can't continue onto the next line.", "Check the indentation here and on the line above, or end the key with a colon.");
      case "MISSING_CHAR": {
        if (/closing "quote/.test(first)) return this.unclosedQuote('"', at, path, index);
        if (/closing 'quote/.test(first)) return this.unclosedQuote("'", at, path, index);
        if (/Implicit map keys need to be followed by map values/.test(first)) {
          const m = /^(\s*(?:-\s+)?)([^\s:#'"][^\s:#]*):(\S.*)$/.exec(src);
          if (m) {
            const offset = this.starts[line - 1]! + m[1]!.length + m[2]!.length + 1;
            return make("missing-space-after-colon", `"${preview(m[2]! + ":" + m[3]!)}" needs a space after the colon to be a key and a value.`, `Write ${m[2]}: ${preview(m[3]!)}`, offset);
          }
          return make("missing-value", "This line looks like a key, but there's no colon after it.", 'Add ": value" after the key, or check the indentation of this line and the one above.');
        }
        if (/\]|\}/.test(first)) return make("unclosed-bracket", "A [ ] or { } list is never closed.", "Add the closing bracket.");
        return make("syntax", first);
      }
      case "BLOCK_AS_IMPLICIT_KEY": {
        const parts = src.split(/:\s+/);
        if (parts.length > 2 && !/^\s*-?\s*$/.test(parts[0]!)) {
          const key = parts[0]!.trim().replace(/^-\s+/, "");
          const value = src.slice(src.indexOf(":") + 1).trim();
          return make("colon-in-value", 'This value contains ": ", which YAML reads as another key.', `Put the value in quotes: ${key}: "${preview(value)}"`);
        }
        return make("bad-indent", "This line is indented differently from the lines around it.", "Items in the same map or list must start at the same column.");
      }
      case "BAD_INDENT": {
        if (/Flow sequence/.test(first)) return make("unclosed-bracket", "This [ list is never closed.", "Add ] at the end of the list.");
        if (/Flow mapping/.test(first)) return make("unclosed-bracket", "This { map is never closed.", "Add } at the end of the map.");
        return make("bad-indent", "These lines don't line up.", "Items in the same map or list must start at the same column.");
      }
      default:
        return make("syntax", first);
    }
  }

  /** Points at the opening quote of a string that never closes. */
  private unclosedQuote(q: string, at: number, path: string, index: number): Issue {
    let open = at;
    for (let i = Math.min(at, this.text.length) - 1; i >= 0; i--) {
      if (this.text[i] === q && (i === 0 || /[\s:\-[{,]/.test(this.text[i - 1]!))) {
        open = i;
        break;
      }
    }
    const { line } = this.pos(open);
    return this.issue(
      "unclosed-quote",
      open,
      `This ${q === '"' ? "double" : "single"}-quoted string is never closed.`,
      `Add the closing ${q} on line ${line}, or remove the opening one.`,
      path,
      index,
    );
  }
}

const YAML11_TRUE = /^(y|Y|yes|Yes|YES|on|On|ON)$/;
const YAML11_FALSE = /^(n|N|no|No|NO|off|Off|OFF)$/;

/**
 * Check YAML text, and explain any problem in plain English.
 *
 * ```js
 * check("name: Ann\nport:8080\n")
 * // { valid: false, error: { code: "missing-space-after-colon", message: '"port:8080" needs a space after the colon…',
 * //   hint: "Write port: 8080", line: 2, column: 6, path: "$", … }, … }
 * ```
 * Never throws: anything that isn't a string is reported as an error.
 */
export function check(text: string, options: CheckOptions = {}): CheckResult {
  const empty = { documents: 0, errors: [] as Issue[], warnings: [] as Issue[] };
  if (typeof text !== "string") {
    const error: Issue = { code: "syntax", message: `Expected text, got ${text === null ? "null" : typeof text}.`, line: 1, column: 1, offset: 0, path: "$", document: 0 };
    return { ...empty, valid: false, error, errors: [error] };
  }
  const dupes = options.duplicateKeys ?? "error";
  const portability = options.portability !== false;
  const c = new Checker(text);
  const errors: Issue[] = [];
  const warnings: Issue[] = [];

  const docs = parseAllDocuments(text, { uniqueKeys: false, prettyErrors: false });
  const list = Array.isArray(docs) ? docs : [docs];

  list.forEach((doc, index) => {
    for (const e of doc.errors) errors.push(c.fromYaml(e, doc, index));

    visit(doc, {
      Map(_key, map, ancestors) {
        if (dupes === "ignore") return;
        const seen = new Map<string, number>();
        for (const pair of map.items) {
          if (!isScalar(pair.key)) continue;
          const k = String(pair.key.value);
          const at = pair.key.range?.[0] ?? 0;
          const first = seen.get(k);
          if (first === undefined) {
            seen.set(k, at);
            continue;
          }
          const where = c.pos(first);
          const issue = c.issue("duplicate-key", at, `The key "${preview(k)}" appears twice in this map.`, `The first is at line ${where.line}, column ${where.column}. Most parsers keep only the last one.`, pathFrom(ancestors, map) + step(k), index);
          (dupes === "error" ? errors : warnings).push(issue);
        }
      },
      Seq(_key, seq, ancestors) {
        if (!portability || !seq.items.some((item) => isMap(item))) return;
        seq.items.forEach((item, i) => {
          if (!isScalar(item) || item.type !== "PLAIN" || !item.range) return;
          const src = text.slice(item.range[0], item.range[1]).trim();
          const m = /^([A-Za-z_][\w.-]*):([^\s/].*)$/.exec(src);
          if (!m) return;
          warnings.push(
            c.issue("missing-space-after-colon", item.range[0], `"${preview(src)}" is one text value, not a key and a value, because there's no space after the colon.`, `Write ${m[1]}: ${preview(m[2]!)}`, pathFrom(ancestors, seq) + step(i), index),
          );
        });
      },
      Scalar(key, node, ancestors) {
        if (!portability || key === "key" || node.type !== "PLAIN" || !node.range) return;
        const src = text.slice(node.range[0], node.range[1]).trim();
        const path = pathFrom(ancestors, node);
        const at = node.range[0];
        if (YAML11_TRUE.test(src) || YAML11_FALSE.test(src)) {
          const as = YAML11_TRUE.test(src) ? "true" : "false";
          warnings.push(c.issue("yaml11-boolean", at, `"${src}" is text here, but YAML 1.1 tools (PyYAML, Go yaml.v2 and others) read it as ${as}.`, `Quote it ("${src}") to keep it text everywhere, or write ${as} if you meant a boolean.`, path, index));
        } else if (/^[-+]?0[0-9]+$/.test(src)) {
          const digits = src.replace(/^[-+]?0+/, "") || "0";
          const octal = /^[-+]?0[0-7]+$/.test(src) ? ` (${parseInt(src, 8)})` : "";
          warnings.push(c.issue("yaml11-octal", at, `${src} is the number ${digits} here, but YAML 1.1 tools read it as octal${octal}.`, `Quote it if it's a code, ID or file mode written as text: "${src}".`, path, index));
        } else if (/^[-+]?\d+(:[0-5]?\d)+$/.test(src)) {
          warnings.push(c.issue("yaml11-base60", at, `"${src}" is text here, but YAML 1.1 tools read it as a base-60 number.`, `Quote it, as Docker recommends for ports and times: "${src}".`, path, index));
        } else if (typeof node.value === "number" && /^[-+]?\d+\.\d*0$/.test(src)) {
          warnings.push(c.issue("number-loses-digits", at, `${src} becomes the number ${node.value}, losing the trailing zero.`, `Quote it if it's a version: "${src}".`, path, index));
        }
      },
    });
  });

  let value: unknown;
  if (!errors.length) {
    try {
      const values = list.map((d) => d.toJS({ maxAliasCount: options.maxAliasCount ?? 100 }));
      value = values.length === 1 ? values[0] : values.length === 0 ? null : values;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const alias = /Unresolved alias[^"]*"?([^"\s]+)?/i.exec(msg);
      if (/alias/i.test(msg) && /excessive|count/i.test(msg)) {
        errors.push(c.issue("too-many-aliases", 0, "The aliases (*name) expand to too much data.", "This protects against \"billion laughs\" attacks. Raise maxAliasCount only for files you trust.", "$", 0));
      } else if (alias) {
        const name = text.match(/\*([^\s,\]}]+)/)?.[1];
        const at = name ? text.indexOf("*" + name) : 0;
        errors.push(c.issue("unknown-alias", Math.max(0, at), `The alias *${name ?? "?"} has no matching anchor.`, `Define it first with &${name ?? "name"}, or fix the spelling.`, "$", 0));
      } else {
        errors.push(c.issue("syntax", 0, msg, undefined, "$", 0));
      }
    }
  }

  errors.sort((a, b) => a.offset - b.offset);
  // The parser can report one mistake twice at the same spot; keep the first explanation.
  for (let i = errors.length - 1; i > 0; i--) if (errors[i]!.offset === errors[i - 1]!.offset) errors.splice(i, 1);
  warnings.sort((a, b) => a.offset - b.offset);
  return {
    valid: errors.length === 0,
    ...(errors.length ? {} : { value }),
    documents: list.length,
    ...(errors.length ? { error: errors[0] } : {}),
    errors,
    warnings,
  };
}

/** True when the text is valid YAML with unique keys. */
export function isValid(text: string): boolean {
  return check(text, { portability: false }).valid;
}
