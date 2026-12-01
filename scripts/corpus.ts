import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseAllDocuments } from "yaml";
import { check } from "../src/index.ts";
// Usage: npx tsx scripts/corpus.ts <folder>. Checks every YAML file in the folder and compares with the yaml package.
const roots = [process.argv[2] ?? "."];
const files: string[] = [];
const walk = (d: string, depth = 0) => {
  if (depth > 12 || files.length > 4000) return;
  let entries: string[] = [];
  try { entries = readdirSync(d); } catch { return; }
  for (const e of entries) {
    if (e === ".git" || e === ".next") continue;
    const p = join(d, e);
    let s; try { s = statSync(p); } catch { continue; }
    if (s.isDirectory()) walk(p, depth + 1);
    else if (/\.ya?ml$/i.test(e) && s.size < 2_000_000) files.push(p);
  }
};
for (const r of roots) walk(r);
let agree = 0, falseError = 0, missedError = 0, warnFiles = 0;
const codes: Record<string, number> = {};
const mismatches: string[] = [];
const seen = new Set<string>();
for (const f of files) {
  const text = readFileSync(f, "utf8");
  if (seen.has(text)) continue; seen.add(text);
  const docs = parseAllDocuments(text, { uniqueKeys: true });
  const list = Array.isArray(docs) ? docs : [docs];
  const theirsValid = list.every((d) => d.errors.length === 0);
  const ours = check(text);
  if (ours.valid === theirsValid) agree++;
  else if (!ours.valid) { falseError++; mismatches.push(`FALSE ERROR ${f}: ${ours.error?.code} ${ours.error?.message}`); }
  else { missedError++; mismatches.push(`MISSED ${f}`); }
  if (ours.warnings.length) warnFiles++;
  for (const w of ours.warnings) codes[w.code] = (codes[w.code] ?? 0) + 1;
}
console.log(`files found: ${files.length}, unique: ${seen.size}`);
console.log(`agree with yaml: ${agree}, false errors: ${falseError}, missed errors: ${missedError}`);
console.log(`files with portability warnings: ${warnFiles}`, JSON.stringify(codes));
console.log(mismatches.slice(0, 10).join("\n"));
