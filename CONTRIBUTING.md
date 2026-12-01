# Contributing to yamlchecker

Thanks for helping! yamlchecker checks YAML and explains every mistake in plain English. Every clearer message makes broken YAML quicker to fix for everyone.

## Ways to contribute

| You can… | How |
|---|---|
| Suggest a clearer message or hint | [Open an issue](https://github.com/ckgiri/yamlchecker/issues/new?template=feature-request.yml) with the broken YAML and the message you'd want |
| Report a false error | [Open a bug report](https://github.com/ckgiri/yamlchecker/issues/new?template=bug-report.yml): valid YAML reported as broken is always a bug |
| Suggest a portability warning | Show a value that two well-known YAML tools read differently, with links |
| Improve the docs | Typos, clearer wording, better examples. Small PRs are welcome without an issue |

## Set up

You need Node.js 18 or later.

```bash
git clone https://github.com/ckgiri/yamlchecker.git
cd yamlchecker
npm install
npm test                             # all tests
npm run typecheck                    # TypeScript
npm run build                        # builds dist/
npx tsx scripts/corpus.ts <folder>   # check every YAML file in a folder against the yaml package
```

## Project layout

| Path | What's in it |
|---|---|
| [src/check.ts](src/check.ts) | Parsing with yaml, the plain-English messages, duplicate keys and portability warnings |
| [src/format.ts](src/format.ts) | `codeFrame()` and `format()` |
| [src/cli.ts](src/cli.ts) | The `yamlchecker` command |
| [test/yamlchecker.test.ts](test/yamlchecker.test.ts) | Tests |
| [scripts/corpus.ts](scripts/corpus.ts) | Compares results with the yaml package on real files |

## Rules that keep yamlchecker reliable

1. **No false errors.** Valid YAML must always pass. Run the corpus script on a folder of real YAML before changing how errors are found.
2. **Warnings must be real.** A portability warning needs two well-known tools that read the value differently. Keys and quoted values are never warned about.
3. **Plain English.** Messages say what is wrong in one sentence; hints say what to type.
4. **Never throw.** Bad input gives an error result.

## Tests

For every new message, add the broken input, the expected code, position and hint, and valid YAML that must stay valid. Run `npm test` and `npm run typecheck` before opening a PR.

## Pull requests

- Keep each PR focused on one thing; several small PRs beat one large one.
- All checks must pass on Node 18, 20, 22 and 24.
- Don't bump the version or edit the changelog; that happens at release time.

## Code of conduct

Be kind and assume good intent. Everyone taking part agrees to the [Code of Conduct](CODE_OF_CONDUCT.md).
