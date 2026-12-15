# OpenScan

A local, plugin-driven security scanner: one open framework over open-source security tools, one
finding schema, and a traceable run for every scan. OpenScan maps to OWASP Top 10:2025
([top10.owasp.org](https://owasp.org/Top10/2025/)) — it is not certified against any standard and
does not claim to be one.

## What it does (in plain words)

```mermaid
flowchart TD
  A["You pick a target and run openscan scan"] --> B["OpenScan loads its plugins (one per tool)"]
  B --> C{"Is the tool installed?"}
  C -- "no" --> D["Report 'tool unavailable' + the install hint. Never installs it."]
  C -- "yes" --> E["Run the tool with a clean environment and a time limit"]
  E --> F["Read the tool's output into one finding schema"]
  F --> G["Map each finding to OWASP Top 10:2025 via CWE, dedupe, score relevance"]
  G --> H["Write JSON / SARIF / PDF and keep the raw evidence"]
  H --> I["Read the plain-English overview, or open the local UI"]
```

## Quick start

```bash
pnpm install
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format pdf
node src/cli.ts serve          # http://127.0.0.1:3001
```

The lab target is deliberately vulnerable and local-only: it binds `127.0.0.1:3000` and must never
be deployed. Its own README is at `targets/owasp-lab/README.md`.

## Commands

```bash
node src/cli.ts scan --target <dir|url> [--plugin <id>]... [--format json|sarif|pdf]
     [--output <file>] [--sort relevance|severity] [--explain] [--fail-on <severity>]
     [--allow-active] [--allow-remote]
node src/cli.ts plugins list [--json] | plugins validate <dir> | plugins init <id>
node src/cli.ts targets list [--json]
node src/cli.ts trace <runId> [--json]
node src/cli.ts config validate
node src/cli.ts serve [--port 3001]
```

- `--explain` prints one plain-English block per finding: **What this means** and **Next step**.
- `--sort relevance|severity` orders findings; `relevance` is the default (severity → confidence →
  corroboration → fixable → new since the last run).
- `--fail-on <severity>` exits `2` when a finding is at or above the threshold, `0` otherwise;
  `1` means usage or run error.
- `--format pdf` writes `openscan-<runId>.pdf` (or `--output`); it is deterministic and
  dependency-free.
- `--allow-active` is required before any DAST plugin (like `nuclei`) will run.

## Severity in plain words

| severity | what it means | what to do |
|---|---|---|
| critical | an attacker could take over the system or destroy data with little effort | fix before anything else ships |
| high | a real attacker could exploit this without unusual conditions | fix in this release |
| medium | a real weakness that needs a specific condition to be exploited | plan a fix soon |
| low | a small weakness or hardening gap | fix when you next touch that code |
| info | nothing is broken: context, or a tool that could not run | read it; no action required |

Severity says how bad a finding is *if* exploited; it is not a risk score for your setup.

## Plugin model

A plugin is a directory with a validated `plugin.json`: either a **command adapter** (argv, a
built-in parser, declared exit codes) or a **code plugin** (TypeScript exporting `run(ctx)`).
Manifests are versioned (`schemaVersion: 1`), plugins are inert until enabled, `links` and `valueAdd`
carry the back-link and the value OpenScan adds, and a missing binary becomes one
`plugin-unavailable` finding quoting `install.hint` — OpenScan never installs a tool.

Start your own with `node src/cli.ts plugins init my-plugin`; read [`docs/plugins.md`](docs/plugins.md)
for the contract, a worked example and the security model, and [`docs/architecture.md`](docs/architecture.md)
for the pipeline and trace checkpoints. The design is [`docs/openscan-design.md`](docs/openscan-design.md).

## Value add over the tools themselves

| tool | what OpenScan adds |
|---|---|
| semgrep | CWE metadata normalised into one schema and mapped to OWASP Top 10:2025 |
| gitleaks | secrets redacted in findings, kept only in raw evidence, deduped by fingerprint |
| trivy | vulnerability, misconfiguration and secret results merged, with fixed-version hints |
| osv-scanner | advisory severity on the shared scale, advisory ids as rules, OWASP mapping |
| pnpm audit | runs in the target workspace with no new binary, mapped to the shared scale |
| nuclei | DAST matches normalised behind an explicit `--allow-active` guard |
| lab | the lab's own exploit suite as OWASP-mapped findings with evidence |

## Coverage matrix

| capability | tool | output parser | default enabled |
|---|---|---|---|
| sast | semgrep | `semgrep-json` | yes |
| secrets | gitleaks | `gitleaks-json` | yes |
| dependencies, container, iac | trivy | `trivy-json` | yes |
| dependencies | osv-scanner | `osv-json` | yes |
| dependencies | pnpm-audit | `pnpm-audit-json` | yes |
| dast | nuclei | `nuclei-jsonl` | yes, requires `--allow-active` |
| lab | lab | vitest JSON (code plugin) | via `--plugin lab` |

## Known limitations

- A plugin is trusted local code: it runs with your privileges and OpenScan is not a sandbox.
- Output parsers are fixture-tested; a tool whose output format changes will surface as one
  `plugin-parse-error` finding rather than silently dropping findings.
- The CWE → OWASP Top 10:2025 table is maintained by this project; MITRE does not yet publish a
  2025 view.
- Trivy and OSV-Scanner may need their databases; offline operation is not solved in v1.
- A finding with no CWE and no explicit override is counted as **unmapped**, never guessed.
- Evidence can contain secrets: `.openscan/` is gitignored and written private (0700/0600).

## Safety

OpenScan plugins are trusted local code. Only enable plugins you have reviewed. The web UI binds
`127.0.0.1` only, is read-only, and requires the `x-openscan-request: 1` header on every API call.

## Contributing and security

See [`CONTRIBUTING.md`](CONTRIBUTING.md) (DCO sign-off, plugin-over-core) and [`SECURITY.md`](SECURITY.md)
(vulnerability reporting). Tool credits and licences are in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

## Layout

| path | contents |
|---|---|
| `src/core/` | contract, schemas, config, registry, runner, findings, trace, parsers, reports |
| `src/cli.ts`, `src/web/` | the CLI and the loopback UI/API |
| `plugins/<id>/` | one directory per tool adapter or code plugin |
| `targets/<id>/` | a target descriptor plus the application under test |
| `templates/plugin/` | the third-party starting point |
| `docs/` | design, addendum, plugin authoring, architecture |
