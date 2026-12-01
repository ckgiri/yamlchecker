import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { check, codeFrame, format, isValid } from "../src/index";

const BS = String.fromCharCode(92); // a backslash, built without an escape sequence

const err = (text: string, options = {}) => {
  const r = check(text, options);
  expect(r.valid, `expected an error for ${JSON.stringify(text)}`).toBe(false);
  return r.error!;
};
const warn = (text: string) => check(text).warnings;

describe("valid YAML", () => {
  it("returns the same value as the yaml package", () => {
    const samples = [
      "a: 1\nb: [1, 2]\nc: {d: e}\n",
      "list:\n  - one\n  - two: 2\n",
      "text: |\n  line 1\n  line 2\nfolded: >\n  a\n  b\n",
      "anchor: &x {a: 1}\ncopy: *x\n",
      "quoted: \"x: y\"\nsingle: 'it''s'\n",
      "on:\n  push:\n    branches: [main]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n",
      "# only a comment\nempty:\nnull_value: null\n",
      "__proto__: {polluted: true}\n",
    ];
    for (const s of samples) {
      const r = check(s);
      expect(r.valid, s).toBe(true);
      expect(r.errors).toEqual([]);
      expect(r.value, s).toStrictEqual(parse(s));
    }
  });

  it("never pollutes prototypes", () => {
    const r = check("__proto__: {polluted: true}\n");
    expect(Object.prototype.hasOwnProperty.call(r.value, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("handles several documents and empty text", () => {
    const r = check("a: 1\n---\nb: 2\n");
    expect(r).toMatchObject({ valid: true, documents: 2, value: [{ a: 1 }, { b: 2 }] });
    expect(check("")).toMatchObject({ valid: true, documents: 0, value: null });
    expect(check("# just a comment\n")).toMatchObject({ valid: true, value: null });
  });
});

describe("errors", () => {
  it("tabs", () => {
    expect(err("a:\n\tb: 1\n")).toMatchObject({ code: "tab-indent", line: 2, column: 1, hint: "Replace the tab with spaces." });
  });

  it("a missing space after the colon", () => {
    expect(err("name: Ann\nport:8080\n")).toMatchObject({ code: "missing-space-after-colon", line: 2, column: 6, hint: "Write port: 8080" });
  });

  it("a colon inside a value", () => {
    expect(err("url: http://x.com: 8080\n")).toMatchObject({ code: "colon-in-value", path: "$.url", hint: 'Put the value in quotes: url: "http://x.com: 8080"' });
  });

  it("indentation", () => {
    expect(err("a:\n  b: 1\n   c: 2\n")).toMatchObject({ code: "bad-indent", line: 2 });
    expect(err("a:\n  - 1\n  b: 2\n")).toMatchObject({ code: "bad-indent", line: 3, path: "$.a" });
    expect(check("a:\n  b: 1\n   c: 2\n").errors).toHaveLength(1);
  });

  it("quotes, pointing at the opening quote", () => {
    expect(err('a: "hello\nb: 1\n')).toMatchObject({ code: "unclosed-quote", line: 1, column: 4, hint: 'Add the closing " on line 1, or remove the opening one.' });
    expect(err("a: 'hello\nb: 1\n")).toMatchObject({ code: "unclosed-quote", column: 4 });
  });

  it("brackets", () => {
    expect(err("a: [1, 2\nb: 1\n")).toMatchObject({ code: "unclosed-bracket", hint: "Add ] at the end of the list." });
  });

  it("escapes in double quotes", () => {
    expect(err(`a: "C:${BS}data"\n`)).toMatchObject({ code: "invalid-escape", path: "$" });
    expect(check(`a: 'C:${BS}data'\n`).valid).toBe(true);
  });

  it("duplicate keys, with both positions", () => {
    const r = check("a: 1\nb:\n  x: 1\n  x: 2\na: 3\n");
    expect(r.errors.map((e) => [e.code, e.path, e.line])).toEqual([
      ["duplicate-key", "$.b.x", 4],
      ["duplicate-key", "$.a", 5],
    ]);
    expect(r.errors[1]!.hint).toBe("The first is at line 1, column 1. Most parsers keep only the last one.");
    const w = check("a: 1\na: 2\n", { duplicateKeys: "warn" });
    expect(w).toMatchObject({ valid: true, value: { a: 2 } });
    expect(w.warnings[0]!.code).toBe("duplicate-key");
    expect(check("a: 1\na: 2\n", { duplicateKeys: "ignore" })).toMatchObject({ valid: true, warnings: [] });
  });

  it("aliases", () => {
    expect(err("a: *nope\n")).toMatchObject({ code: "unknown-alias", message: "The alias *nope has no matching anchor.", column: 4 });
    const laughs = 'a: &a ["x","x","x","x","x","x","x","x","x"]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]\n';
    expect(err(laughs).code).toBe("too-many-aliases");
    expect(check(laughs, { maxAliasCount: -1 }).valid).toBe(true);
  });

  it("reports errors in later documents", () => {
    const e = err("a: 1\n---\nb:\n\tc: 2\n");
    expect(e).toMatchObject({ code: "tab-indent", document: 1, line: 4 });
  });

  it("never throws", () => {
    for (const bad of [null, undefined, 42, {}, []]) expect(() => check(bad as never)).not.toThrow();
    expect(check(null as never).valid).toBe(false);
  });
});

describe("portability warnings", () => {
  it("the Norway problem: booleans in YAML 1.1", () => {
    const w = warn("country: NO\nenabled: yes\nmode: off\n");
    expect(w.map((i) => [i.code, i.path])).toEqual([
      ["yaml11-boolean", "$.country"],
      ["yaml11-boolean", "$.enabled"],
      ["yaml11-boolean", "$.mode"],
    ]);
    expect(w[0]!.message).toContain("read it as false");
    expect(w[0]!.hint).toBe('Quote it ("NO") to keep it text everywhere, or write false if you meant a boolean.');
  });

  it("not for keys, quoted values or real booleans", () => {
    expect(warn('on:\n  push: {}\ncountry: "NO"\nok: true\nname: Norway\n')).toEqual([]);
  });

  it("versions that lose a trailing zero", () => {
    expect(warn("python-version: 3.10\n")[0]).toMatchObject({ code: "number-loses-digits", message: "3.10 becomes the number 3.1, losing the trailing zero.", hint: 'Quote it if it\'s a version: "3.10".' });
    expect(warn("node: 20\nratio: 1.5\nversion: \"3.10\"\n")).toEqual([]);
  });

  it("leading zeros and base-60 numbers", () => {
    expect(warn("mode: 0755\n")[0]).toMatchObject({ code: "yaml11-octal", message: "0755 is the number 755 here, but YAML 1.1 tools read it as octal (493)." });
    expect(warn("zip: 0189\n")[0]!.message).toBe("0189 is the number 189 here, but YAML 1.1 tools read it as octal.");
    expect(warn("ports:\n  - 22:22\n")[0]).toMatchObject({ code: "yaml11-base60", path: "$.ports[0]" });
    expect(warn('ports:\n  - "22:22"\n  - 8080:80\n')).toHaveLength(0);
  });

  it("list items that are missing a space after the colon", () => {
    expect(warn("env:\n  - NODE_ENV:production\n  - A: 1\n")[0]).toMatchObject({ code: "missing-space-after-colon", path: "$.env[0]", hint: "Write NODE_ENV: production" });
    // Plain values with colons are fine when the list has no key/value items
    expect(warn("images:\n  - nginx:latest\n  - redis:7\n")).toEqual([]);
    expect(warn("links:\n  - https://example.com\n  - a: 1\n")).toEqual([]);
  });

  it("can be turned off", () => {
    expect(check("country: NO\n", { portability: false }).warnings).toEqual([]);
  });
});

describe("isValid", () => {
  it("checks syntax and unique keys only", () => {
    expect(isValid("country: NO\n")).toBe(true);
    expect(isValid("a: 1\na: 2\n")).toBe(false);
    expect(isValid("a:\n\tb: 1\n")).toBe(false);
  });
});

describe("codeFrame and format", () => {
  it("formats every error and warning", () => {
    const text = "name: Ann\nport:8080\n";
    const out = format(text, check(text), { file: "app.yml" });
    expect(out).toContain('✖ "port:8080" needs a space after the colon to be a key and a value. app.yml:2:6');
    expect(out).toContain("> 2 | port:8080");
    expect(out).toContain("Hint: Write port: 8080");
    expect(format("a: 1\n", check("a: 1\n"))).toBe("");
    const multi = "a: 1\n---\ncountry: NO\n";
    expect(format(multi, check(multi))).toContain("document 2");
  });

  it("draws a caret", () => {
    expect(codeFrame("a: 1\nb:\tx\n", { line: 2, column: 3 }, { context: 0 })).toBe("> 2 | b:\tx\n    |   ^");
  });
});
