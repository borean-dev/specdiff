# SpecDiff

> Diff OpenAPI 3.0 & 3.1 contracts in CI — block breaking API changes before merge, compute semver impact, and emit Markdown changelogs and SARIF reports.

**Live Browser Diff Tool & Hosted Team Workspaces:** [https://specdiff.borean.dev](https://specdiff.borean.dev)

## Features

- **18 Semantic OpenAPI Rules (`SD001`–`SD018`)** — detects removed paths/methods, new required request fields, narrowed request constraints, widened/removed response fields, changed status codes, enum mutations, type changes (`3.0 nullable` ↔ `3.1` type arrays), and tightened security requirements.
- **Built-In YAML 1.2 + JSON Parser & Local `$ref` Resolver** — zero external dependencies, deterministic output.
- **Multiple Output Formats** — `text`, `markdown` (PR changelog), `json`, `sarif`, and `github` workflow annotations.

## Quick Start (CLI)

```bash
bun run src/cli.ts diff openapi-old.yaml openapi-new.yaml --format markdown --fail-on breaking
```

## GitHub Action

```yaml
- uses: borean-dev/specdiff@v1
  with:
    old: openapi-base.yaml
    new: openapi-head.yaml
    fail-on: breaking
```

## Model Context Protocol (MCP) Server

Run over stdio (`specdiff mcp` or via the `.mcpb` Desktop Extension in Releases):

- `diff_openapi_specs` — compares two OpenAPI 3.0/3.1 specs and returns breaking/risky/non-breaking findings and recommended semver bump.
- `generate_api_changelog` — formats a Markdown release changelog from two OpenAPI specs.

## License

MIT — © 2026 [Borea](https://borean.dev)
