<div align="center">

<h1>yamlchecker</h1>

<h3>Check YAML, and know exactly what's wrong, and what other tools will read differently.</h3>

<p>
  <a href="https://www.npmjs.com/package/@yamlchecker/yamlchecker"><img src="https://img.shields.io/npm/v/@yamlchecker/yamlchecker?color=blue" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@yamlchecker/yamlchecker"><img src="https://img.shields.io/npm/types/@yamlchecker/yamlchecker" alt="TypeScript types included"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/@yamlchecker/yamlchecker" alt="MIT license"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/contributions-welcome-brightgreen" alt="contributions welcome"></a>
</p>

<p>
  <a href="#installation">Installation</a> ·
  <a href="#command-line">Command line</a> ·
  <a href="#in-your-code">In your code</a> ·
  <a href="#what-it-explains">What it explains</a> ·
  <a href="#portability-warnings">Portability warnings</a> ·
  <a href="#in-ci">In CI</a> ·
  <a href="#api">API</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#sponsors">Sponsors</a>
</p>

</div>

**yamlchecker** checks YAML files, such as GitHub Actions workflows, Docker Compose files, Kubernetes manifests and app configs, and explains every mistake in plain English: the line, the column, where in the data it happened, the code around it, and how to fix it. It also warns about values that **other YAML tools read differently**, like the famous "Norway problem", where `country: NO` turns into `false`.

```bash
npx @yamlchecker/yamlchecker docker-compose.yml
```

```
✖ "port:8080" needs a space after the colon to be a key and a value. docker-compose.yml:2:6 · $ · missing-space-after-colon
  1 | name: shop
> 2 | port:8080
    |      ^
  Hint: Write port: 8080

⚠ 3.10 becomes the number 3.1, losing the trailing zero. .github/workflows/ci.yml:8:27 · $.jobs.test.steps[0].with["python-version"] · number-loses-digits
  6 |       - uses: actions/setup-python@v5
  7 |         with:
> 8 |           python-version: 3.10
    |                           ^
  Hint: Quote it if it's a version: "3.10".
```

## ✨ Features

- 🎯 **Exact location**: line, column, offset, document, and the path in the data, such as `$.jobs.build.steps[2]`
- 🖍️ **Code frame**: the lines around the problem, with a caret under it
- 💡 **Plain-English messages and fix hints** for the classic mistakes: tabs, `key:value` without a space, a `: ` inside a value, misaligned indentation, unclosed quotes and brackets, `C:\data` in double quotes, duplicate keys, missing anchors
- 🇳🇴 **Portability warnings** for values that YAML 1.1 tools (PyYAML, Go's yaml.v2, many CI and DevOps tools) read differently: `NO`, `yes`, `on`, `off`, `0755`, `22:22`, and versions like `3.10` that silently become `3.1`
- ✅ **Correct**: built on [yaml](https://www.npmjs.com/package/yaml), the standard YAML 1.2 parser for JavaScript. Tested on 251 real-world YAML files with no false errors
- 🛡️ **Safe**: protects against "billion laughs" alias bombs, keeps `__proto__` keys as plain data, and never throws
- 📦 **One small dependency** ([yaml](https://www.npmjs.com/package/yaml), which has none of its own). Node.js 18+, browsers, Deno, Bun and edge runtimes, ESM and CommonJS, with TypeScript types

## Installation

```bash
npm install @yamlchecker/yamlchecker
```

The command is called `yamlchecker` once installed. Without installing: `npx @yamlchecker/yamlchecker <file>`.

## Command line

```bash
yamlchecker config.yml                    # one file
yamlchecker .github/workflows/*.yml       # several files
cat k8s.yaml | yamlchecker                # standard input
yamlchecker config.yml --json             # results as JSON
yamlchecker config.yml --strict           # warnings fail too
yamlchecker config.yml --no-portability   # skip YAML 1.1 warnings
yamlchecker config.yml --dupes-warn       # duplicate keys as warnings
yamlchecker config.yml --quiet            # errors only
```

Exit code `0` means every file is valid, `1` means at least one has an error (or a warning with `--strict`), and `2` means a usage problem.

## In your code

```js
import { check, format, isValid } from "@yamlchecker/yamlchecker";

const result = check("name: Ann\nport:8080\n");
// {
//   valid: false,
//   error: {
//     code: "missing-space-after-colon",
//     message: '"port:8080" needs a space after the colon to be a key and a value.',
//     hint: "Write port: 8080",
//     line: 2, column: 6, offset: 15, path: "$", document: 0
//   },
//   errors: [ … ],
//   warnings: [],
//   documents: 1
// }

check("country: NO\n");
// { valid: true, value: { country: "NO" }, warnings: [{ code: "yaml11-boolean", message: '"NO" is text here, but YAML 1.1 tools … read it as false.', … }], … }

isValid("a: 1\n");                    // true
console.log(format(text, result, { file: "app.yml" })); // the readable report shown above
```

Several documents in one file (separated by `---`) give an array as `value`, and each issue has a `document` number.

## What it explains

| Input | Code | Message and hint |
|---|---|---|
| `⇥b: 1` (a tab) | `tab-indent` | YAML doesn't allow tabs for indentation. *Replace the tab with spaces.* |
| `port:8080` | `missing-space-after-colon` | "port:8080" needs a space after the colon. *Write port: 8080* |
| `url: http://x.com: 80` | `colon-in-value` | This value contains ": ". *Put the value in quotes.* |
| keys that don't line up | `bad-indent` | These lines don't line up. *Items in the same map or list must start at the same column.* |
| `a: "hello` | `unclosed-quote` | This double-quoted string is never closed. *Add the closing " on line 1.* (It points at the opening quote.) |
| `a: [1, 2` | `unclosed-bracket` | This [ list is never closed. *Add ] at the end of the list.* |
| `path: "C:\data"` | `invalid-escape` | Invalid escape in a double-quoted string. *Double the backslash, or use single quotes.* |
| a key twice | `duplicate-key` | The key "a" appears twice in this map. *The first is at line 1, column 1.* |
| `a: *nope` | `unknown-alias` | The alias *nope has no matching anchor. |
| an alias bomb | `too-many-aliases` | The aliases (*name) expand to too much data. |

Other parser errors are reported as `syntax`, with the parser's own message.

## Portability warnings

YAML 1.2 (used by yamlchecker, Node.js tools and newer parsers) and YAML 1.1 (still used by PyYAML, Go's yaml.v2, Ruby and many CI and DevOps tools) read some plain values differently. The same file can mean different things in different tools. yamlchecker warns about these values, and quoting them makes the file mean the same thing everywhere.

| Value | YAML 1.2 | YAML 1.1 | Code |
|---|---|---|---|
| `country: NO` | `"NO"` | `false` | `yaml11-boolean` |
| `enabled: yes` / `on` / `off` | text | `true` / `false` | `yaml11-boolean` |
| `mode: 0755` | `755` | `493` (octal) | `yaml11-octal` |
| `port: 22:22` | `"22:22"` | `1342` (base 60) | `yaml11-base60` |
| `python-version: 3.10` | `3.1` | `3.1` | `number-loses-digits` |
| `- NODE_ENV:production` next to `- KEY: value` items | one text value | one text value | `missing-space-after-colon` |

Keys (like GitHub Actions' `on:`) and quoted values are never warned about. Turn the warnings off with `portability: false` or `--no-portability`.

When checking 251 real YAML files, the only warning it raised was a genuine bug: a `.travis.yml` testing Node version `0.10`, which YAML reads as `0.1`.

## In CI

```yaml
- run: npx @yamlchecker/yamlchecker $(git ls-files '*.yml' '*.yaml')
```

Add `--strict` to fail on portability warnings too.

## API

| Export | What it does |
|---|---|
| `check(text, options?)` | `{ valid, value?, documents, error?, errors, warnings }`. Never throws |
| `isValid(text)` | `true` for valid YAML with unique keys |
| `format(text, result, options?)` | A readable report with code frames and hints. Options: `file`, `color`, `context` |
| `codeFrame(text, issue, options?)` | Just the lines around one issue, with a caret |

`check()` options:

| Option | Default | What it does |
|---|---|---|
| `duplicateKeys` | `"error"` | `"error"` (as the YAML spec requires), `"warn"` or `"ignore"` |
| `portability` | `true` | Warn about values YAML 1.1 tools read differently |
| `maxAliasCount` | `100` | Most aliases allowed while building the value; `-1` for no limit |

Each issue has `code`, `message`, `hint` (when there's a common fix), `line`, `column`, `offset`, `path` and `document`.

## Related

For JSON, see [@jsonchecker/jsonchecker](https://www.npmjs.com/package/@jsonchecker/jsonchecker): the same clear errors and fix hints, with zero dependencies.

## Contributing

**yamlchecker is open source and contributions are welcome.** The best contribution is a YAML mistake that deserves a clearer message: send the broken YAML and the message you'd want.

```bash
git clone https://github.com/ckgiri/yamlchecker.git
cd yamlchecker
npm install
npm test
npx tsx scripts/corpus.ts <folder>   # compare against the yaml package on every YAML file in a folder
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the project layout and the rules that keep yamlchecker reliable. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Sponsors

**Free and open source, MIT-licensed.** If this project saves you or your team time, sponsoring is the best way to give back. It funds maintenance, security fixes and new features across all my open-source packages, so they stay reliable, independent and free for everyone.

<p>
  <a href="https://github.com/sponsors/ckgiri"><img src="https://img.shields.io/badge/Sponsor-ckgiri-ea4aaa?logo=githubsponsors&logoColor=white" alt="Sponsor ckgiri on GitHub"></a>
</p>

| Sponsor as | You get |
|---|---|
| **A company** | Your logo here, with a link to your site, and early answers on issues that affect you |
| **An individual** | Your name here, and my thanks |

Thank you to everyone who supports this work. Your logo or name could be the first one here: [become a sponsor](https://github.com/sponsors/ckgiri).

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © CK Giri
