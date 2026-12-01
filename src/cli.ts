#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { check } from "./check.js";
import { format } from "./format.js";

const HELP = `yamlchecker: check YAML files, with clear errors and fix hints

Usage
  yamlchecker <file>...        Check files
  yamlchecker -                Check standard input
  cat config.yml | yamlchecker Same

Options
  --no-portability  Don't warn about values other YAML parsers read differently (NO, yes, 0755, 3.10, 22:22)
  --dupes-warn      Report duplicate keys as warnings instead of errors
  --strict          Treat warnings as errors
  --json            Print results as JSON
  --quiet           Print errors only, no warnings or "ok" lines

Exit code: 0 when every file is valid, 1 when any file has an error, 2 for usage problems.`;

const KNOWN = ["--no-portability", "--dupes-warn", "--strict", "--json", "--quiet", "--help"];

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function main(argv: string[]) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const files = argv.filter((a) => !a.startsWith("--"));
  if (flags.has("--help") || argv.includes("-h")) {
    console.log(HELP);
    return 0;
  }
  const unknown = [...flags].filter((f) => !KNOWN.includes(f));
  if (unknown.length) {
    console.error(`Unknown option ${unknown[0]}.\n\n${HELP}`);
    return 2;
  }
  if (!files.length) {
    if (process.stdin.isTTY) {
      console.log(HELP);
      return 2;
    }
    files.push("-");
  }

  const color = !flags.has("--json") && !!process.stdout.isTTY && !process.env.NO_COLOR;
  const strict = flags.has("--strict");
  const results: unknown[] = [];
  let failed = false;
  for (const file of files) {
    let text: string;
    try {
      text = file === "-" ? await readStdin() : readFileSync(file, "utf8");
    } catch (e) {
      console.error(`${file}: can't read the file (${(e as NodeJS.ErrnoException).code ?? "error"}).`);
      failed = true;
      continue;
    }
    const result = check(text, { portability: !flags.has("--no-portability"), duplicateKeys: flags.has("--dupes-warn") ? "warn" : "error" });
    if (!result.valid || (strict && result.warnings.length)) failed = true;
    const name = file === "-" ? "stdin" : file;
    if (flags.has("--json")) {
      results.push({ file: name, valid: result.valid, documents: result.documents, errors: result.errors, warnings: result.warnings });
      continue;
    }
    const shown = flags.has("--quiet") ? { ...result, warnings: [] } : result;
    const report = format(text, shown, { file: name, color });
    if (report) console.log(report + "\n");
    else if (!flags.has("--quiet")) console.log(`${color ? "\u001b[32m✔\u001b[39m" : "✔"} ${name}`);
  }
  if (flags.has("--json")) console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
  return failed ? 1 : 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(2);
  },
);
