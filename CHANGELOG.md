# Changelog

## 1.0.0

First release.

- `check()`: validates YAML with the yaml package and explains every error in plain English, with line, column, path, document and a fix hint. Duplicate keys, missing anchors and alias bombs are reported clearly.
- Portability warnings for values YAML 1.1 tools read differently: `NO`, `yes`, `on`, `off`, `0755`, `22:22`, versions like `3.10`, and list items missing a space after the colon.
- `format()` and `codeFrame()` for readable reports.
- `yamlchecker` command: checks files or standard input and exits with code 1 on errors (or warnings with `--strict`).
