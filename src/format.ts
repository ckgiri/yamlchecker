import type { CheckResult, Issue } from "./check.js";

export interface FrameOptions {
  /** Lines to show before and after. Default: 2. */
  context?: number;
}

/**
 * The lines around an issue, with line numbers and a caret under the column.
 *
 * ```
 *   2 |   "name": "Ann",
 * > 3 |   "age": 30
 *     |            ^
 *   4 |   "city": "Pune"
 * ```
 */
export function codeFrame(text: string, issue: Pick<Issue, "line" | "column">, options: FrameOptions = {}): string {
  const lines = String(text).split(/\r\n|\r|\n/);
  const ctx = Math.max(0, options.context ?? 2);
  const first = Math.max(1, issue.line - ctx);
  let last = Math.min(lines.length, issue.line + ctx);
  // Don't show empty lines after the problem, such as the final newline of a file.
  while (last > issue.line && !(lines[last - 1] ?? "").trim()) last--;
  const width = String(last).length;
  const out: string[] = [];
  for (let n = first; n <= last; n++) {
    const raw = lines[n - 1] ?? "";
    // Long lines (minified JSON) are cut around the column so the caret stays visible.
    let shown = raw;
    let caretAt = issue.column - 1;
    if (raw.length > 120 && n === issue.line) {
      const from = Math.max(0, caretAt - 60);
      shown = (from > 0 ? "…" : "") + raw.slice(from, from + 120) + (from + 120 < raw.length ? "…" : "");
      caretAt = caretAt - from + (from > 0 ? 1 : 0);
    } else if (raw.length > 120) {
      shown = raw.slice(0, 120) + "…";
    }
    out.push(`${n === issue.line ? ">" : " "} ${String(n).padStart(width)} | ${shown}`);
    if (n === issue.line) {
      // Keep tabs so the caret lines up under the same character.
      const pad = shown.slice(0, caretAt).replace(/[^\t]/g, " ");
      out.push(`  ${" ".repeat(width)} | ${pad}^`);
    }
  }
  return out.join("\n");
}

const PAINT = {
  red: (s: string) => `\u001b[31m${s}\u001b[39m`,
  yellow: (s: string) => `\u001b[33m${s}\u001b[39m`,
  dim: (s: string) => `\u001b[2m${s}\u001b[22m`,
  bold: (s: string) => `\u001b[1m${s}\u001b[22m`,
};
const PLAIN = { red: (s: string) => s, yellow: (s: string) => s, dim: (s: string) => s, bold: (s: string) => s };

export interface FormatOptions extends FrameOptions {
  /** Shown before the line and column, e.g. "config.json". Default: none. */
  file?: string;
  /** Use terminal colours. Default: false. */
  color?: boolean;
}

/** A readable report of a check result, with a code frame and a hint for each error and warning. Empty when there are none. */
export function format(text: string, result: CheckResult, options: FormatOptions = {}): string {
  const p = options.color ? PAINT : PLAIN;
  const one = (issue: Issue, kind: "error" | "warning") => {
    const where = `${options.file ? options.file + ":" : ""}${issue.line}:${issue.column}${result.documents > 1 ? ` · document ${issue.document + 1}` : ""}`;
    const head = kind === "error" ? p.red(p.bold("✖ " + issue.message)) : p.yellow(p.bold("⚠ " + issue.message));
    const lines = [`${head} ${p.dim(`${where} · ${issue.path} · ${issue.code}`)}`, codeFrame(text, issue, options)];
    if (issue.hint) lines.push(`  ${p.bold("Hint:")} ${issue.hint}`);
    return lines.join("\n");
  };
  const parts: string[] = [];
  for (const e of result.errors) parts.push(one(e, "error"));
  for (const w of result.warnings) parts.push(one(w, "warning"));
  return parts.join("\n\n");
}
