# OpenScan

[![npm version](https://img.shields.io/npm/v/@simonmak-ascent/openscan?label=npm)](https://www.npmjs.com/package/@simonmak-ascent/openscan)
[![ci](https://github.com/simonmak-ascent/openscan/actions/workflows/ci.yml/badge.svg)](https://github.com/simonmak-ascent/openscan/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-blue.svg)](https://github.com/simonmak-ascent/openscan/blob/main/LICENSE)
[![Node.js >= 24](https://img.shields.io/badge/node-%3E%3D24-green.svg)](https://github.com/simonmak-ascent/openscan/blob/main/package.json)
[![OWASP Top 10:2025](https://img.shields.io/badge/OWASP-Top%2010%3A2025-blueviolet)](https://owasp.org/Top10/2025/)

Local, plugin-driven security scanner: 62 tools, one finding schema, OWASP Top 10:2025 mapping.

OpenScan runs the open-source security tools you already have, normalises their output into one
finding schema, maps it to OWASP Top 10:2025 and ASVS 5.0, dedupes by fingerprint and writes JSON,
SARIF 2.1.0 or a deterministic PDF. It is local: no telemetry, no upload. It is not certified
against any standard.

[Docs site](https://simonmak-ascent.github.io/openscan/) ·
[npm](https://www.npmjs.com/package/@simonmak-ascent/openscan) ·
[Discussions](https://github.com/simonmak-ascent/openscan/discussions) ·
[Example reports](https://github.com/simonmak-ascent/openscan/tree/main/docs/examples)

## Install

```bash
pnpm add -g @simonmak-ascent/openscan   # Node.js >= 24
```

- Without installing: `pnpm dlx @simonmak-ascent/openscan --help`.
- From a checkout: `pnpm install` then `node src/cli.ts --help`.
- Docker: `docker pull ghcr.io/simonmak-ascent/openscan:1.2.0`; the image bundles the pinned
  container tool set ([container docs](https://simonmak-ascent.github.io/openscan/container.html)).
- One-command installer:
  `curl -fsSL https://raw.githubusercontent.com/simonmak-ascent/openscan/main/install.sh | sh`.
  Piping a remote script is a supply-chain trade-off: read `install.sh` first.

## Quick start

```bash
openscan doctor                 # every tool's availability and version; installs nothing
openscan scan --target <dir|url|host:name> --format pdf
openscan serve                  # read-only UI at http://127.0.0.1:3001
```

A path target is a directory containing a `target.json` descriptor. From a checkout, scan the demo
lab:

```bash
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json
```

Exit codes: `0` ok, `1` usage or run error, `2` when `--fail-on` is set and its threshold is hit.

## Safety

> **Only scan systems you own or are authorised to test.** Active (DAST) plugins need
> `--allow-active`; non-loopback URLs need `--allow-remote`. An `--authorization` record bounds a
> run but never replaces those flags.

> **`targets/owasp-lab/` is deliberately vulnerable.** It binds `127.0.0.1` only and must never be
> deployed or exposed.

> **Reports are advisory.** OpenScan maps findings to OWASP Top 10:2025 and is not certified
> against any standard. Plugins are trusted local code: OpenScan is not a sandbox.

## What you get

- **One schema over many tools.** 62 tool adapters (45 command adapters, 17 tool code plugins and
  the `lab` demo plugin) feed one finding shape; a missing tool becomes one `plugin-unavailable`
  finding quoting its install hint, never an install.
- **A priority view, not just a count.** Findings are ordered by a documented relevance key
  (severity -> confidence -> corroboration -> fixable -> new since baseline), the summary states
  what changed since the last run, and a triage policy, diff scoping, first-seen dates and code
  flows are carried into the report.
- **Reports you keep.** JSON is canonical, SARIF 2.1.0 feeds code scanning, and the PDF is
  deterministic and dependency-free. Each run keeps `run.json`, `findings.json`, `trace.jsonl` and
  private evidence under `.openscan/runs/<runId>/`.
- **A local UI.** Read-only, loopback only, every API call gated by `x-openscan-request: 1`.
- **LLM assistance, opt-in.** `ai explain` triages a finished run through an OpenAI-compatible
  endpoint; [prompt recipes](https://simonmak-ascent.github.io/openscan/use-with-llms.html) cover
  driving OpenScan from an agent.
- **ASVS 5.0 L1/L2 coverage.** `--preset owasp-l1|owasp-l2` selects the tool set and reports a
  conservative coverage block, never a certification.

## Severity in plain words

| severity | what it means | what to do |
|---|---|---|
| critical | an attacker could take over the system or destroy data with little effort | fix before anything else ships |
| high | a real attacker could exploit this without unusual conditions | fix in this release |
| medium | a real weakness that needs a specific condition to be exploited | plan a fix soon |
| low | a small weakness or hardening gap | fix when you next touch that code |
| info | nothing is broken: context, or a tool that could not run | read it; no action required |

Severity says how bad a finding is *if* exploited; it is not a risk score for your setup.

## Known limitations

- A plugin is trusted local code: it runs with your privileges, and OpenScan is not a sandbox.
- Parsers are fixture-tested: a tool whose output format changes surfaces as one
  `plugin-parse-error` finding rather than silently dropping findings.
- The CWE -> OWASP Top 10:2025 table is maintained by this project; it is not an official OWASP
  mapping.
- Trivy, OSV-Scanner and Grype may need their databases; offline operation is not fully solved.
- A finding with no CWE and no explicit override is counted as unmapped, never guessed.
- Evidence can contain secrets: `.openscan/` is gitignored and written private (0700/0600).

## Tools

62 tool adapters across SAST, secrets, dependencies, containers, IaC and DAST. The full catalogue
(tool, capability, binary, install hint, parser, default state) is
[docs/tools.md](https://github.com/simonmak-ascent/openscan/blob/main/docs/tools.md).

<details>
<summary>Coverage at a glance</summary>

| capability | tools | output parsers | default enabled |
|---|---|---|---|
| sast | semgrep, bandit, njsscan | `semgrep-json`, `bandit-json`, `njsscan-json` | yes |
| sast | opengrep, gosec, psalm, devskim, cppcheck, shellcheck, sqlfluff, spotbugs | `sarif` (shared); code plugins (JSON) | no |
| secrets | gitleaks | `gitleaks-json` | yes |
| secrets | trufflehog, kubera, gitleaks-git, kingfisher, titus, secretlint, betterleaks, patty | their JSON parsers, `sarif` (shared) | no |
| dependencies, container, iac, secrets | trivy | `trivy-json` | yes |
| dependencies | osv-scanner, pnpm-audit | `osv-json`, `pnpm-audit-json` | yes |
| dependencies, container | grype | `grype-json` | no |
| dependencies | grant, pip-audit, cargo-deny, govulncheck, cargo-audit, syft, cdxgen, cyclonedx | JSON, `sarif` (shared), CycloneDX BOM | no |
| container | dockle | `dockle-json` | no |
| iac | kics, kubescape, kube-score, tflint, ansible-lint, hadolint, checkov | JSON parsers, `sarif` (shared) | no |
| dast | nuclei, zap-baseline, zap-full, httpx, wafw00f, dalfox, wapiti, nikto, katana, ffuf | JSON/JSONL/XML parsers | nuclei (needs `--allow-active`); others no |
| dast (host) | ssh-audit, tlsx | `ssh-audit-json`, `tlsx-jsonl` | no |
| lab | lab | vitest JSON (code plugin) | via `--plugin lab` |

</details>

## Commands

```bash
openscan scan --target <dir|url|host:name> [--plugin <id>]... [--preset owasp-l1|owasp-l2] [--policy <name>]
     [--format json|sarif|pdf] [--output <file>] [--sort relevance|severity] [--explain]
     [--fail-on <severity>] [--fail-on-new <severity>] [--changed-only <git-range>] [--authorization <file>]
     [--scope-note <text>] [--scope-owner <who>] [--allow-active] [--allow-credentialed]
     [--allow-remote] [--max-duration <ms>] [--api-spec <path|url>] [--attack-spec <file>]
openscan report --targets <file> [--format json|sarif|pdf] [--output-dir <dir>] [--keep-going]
openscan doctor [--json]
openscan plugins list [--json] | plugins validate <dir> | plugins init <id>
openscan targets list [--json]
openscan trace <runId> [--json]          # the checkpoints a run recorded
openscan compare <runA> <runB> [--json]  # new, fixed and unchanged findings
openscan retest <runId> [scan flags]     # re-run a finished run's plugins on the same target
openscan replay send <request-file> [--edit <file>] [--login <file>] [--timeout <ms>] [--allow-remote] [--allow-credentialed] [--authorization <file>] [--json]   # resend a saved raw HTTP request (Repeater-style)
openscan replay diff <replayA> <replayB> [--json]   # compare two recorded responses (Comparer-style)
openscan ai explain <runId> [--json] [--base-url <url>] [--model <name>] [--api-key-env <NAME>]
openscan config validate
openscan serve [--port 3001]
openscan --version   # print the version and exit (-V is the short form)
```

`--changed-only <git-range>` keeps only findings on lines the range added (a review aid, not a
scope control). `--fail-on <severity>` is the CI gate. `replay` is a manual single-request tool
(no `--allow-active`; `--allow-remote` off loopback, `--authorization` bounds the resolved URL) and
records under `.openscan/replays/` (gitignored, 0600, newest 100). `replay send --login <file>`
runs a declarative login sequence first (credentialed consent required; a step may add a TOTP
`totp` block with a `{env:}`/`{file:}` secret; the in-memory cookie jar and extracted variables
feed the target request; the record carries a names-only login summary).
Details for every flag are in the
[CLI reference](https://simonmak-ascent.github.io/openscan/architecture.html) and the
[CI integration guide](https://simonmak-ascent.github.io/openscan/ci-integration.html).

## Configuration

`openscan.config.json` is optional; every key has a default:

```json
{
  "pluginDirs": ["./plugins"],
  "plugins": { "enable": [], "disable": [], "override": {}, "args": {} },
  "scan": { "concurrency": 4, "keepRuns": 10 },
  "safety": { "allowActive": false, "allowRemote": false, "allowEgress": false },
  "triage": { "suppress": [{ "rule": "example-rule", "path": "test/**", "reason": "test fixture" }] }
}
```

The [architecture page](https://simonmak-ascent.github.io/openscan/architecture.html) documents the
triage policy, diff scoping and the authorization scope record.

## Documentation

| Page | What it covers |
|---|---|
| [Architecture](https://simonmak-ascent.github.io/openscan/architecture.html) | Pipeline, trace checkpoints, trust model, report formats, triage and diff scope |
| [Tool catalogue](https://simonmak-ascent.github.io/openscan/tools.html) | Every adapter, parser, install hint and default state |
| [Plugin authoring](https://simonmak-ascent.github.io/openscan/plugins.html) | Command adapters, code plugins and the manifest contract |
| [OWASP Top 10:2025 mapping](https://simonmak-ascent.github.io/openscan/owasp-top10-2025.html) | How CWE maps, and what unmapped means |
| [SARIF 2.1.0 report](https://simonmak-ascent.github.io/openscan/sarif-report.html) | What the SARIF carries |
| [CI integration](https://simonmak-ascent.github.io/openscan/ci-integration.html) | Exit codes, `--fail-on`, SARIF upload |
| [Using OpenScan with an LLM](https://simonmak-ascent.github.io/openscan/use-with-llms.html) | Prompt recipes and guardrails for agents |
| [AI assistance](https://simonmak-ascent.github.io/openscan/ai-assistance.html) | `ai explain`: what is sent, egress rules, eval harness |
| [Container](https://simonmak-ascent.github.io/openscan/container.html) | The image and its pinned tool set |
| [OWASP ASVS coverage](https://simonmak-ascent.github.io/openscan/owasp-asvs.html) | L1/L2 tagging and presets |
| [Threat model](https://simonmak-ascent.github.io/openscan/threat-model.html) | Trust boundaries and SSDF mapping |
| [Report handoff template](https://simonmak-ascent.github.io/openscan/guides/reporting-handoff.html) | Turn a report into an owned decision |
| [Release checklist](https://simonmak-ascent.github.io/openscan/release.html) | How a release is cut |

## Development

```bash
pnpm install
pnpm test                 # the root suite
pnpm typecheck            # tsc --noEmit
pnpm --filter owasp-lab test
pnpm test:e2e             # offline release end-to-end check
pnpm test:coverage        # vitest with V8 coverage
pnpm run check:pack       # pack the tarball, assert its contents, run the packed bin
```

Key directories: `src/core/` (contracts, runner, normaliser, parsers, reports), `src/cli/` and
`src/web/` (command modules and the loopback UI), `plugins/<id>/` (one per tool), `targets/`
(the lab, never shipped), `docs/` (the Pages site). See
[AGENTS.md](https://github.com/simonmak-ascent/openscan/blob/main/AGENTS.md) for the repository's
working rules.

## Verification

Every change in this tree is verified with:

```bash
pnpm test --testTimeout=15000 && pnpm typecheck && pnpm --filter owasp-lab test \
  && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs \
  && node scripts/check-marketing-claims.mjs && node scripts/generate-example-reports.mjs --check
```

The last recorded gate: `pnpm test` -> 180 files, 889 passed | 42 skipped; coverage 87.2%
statements, 79.9% branches; `pnpm typecheck` clean; lab 21 passed; e2e ok; pack-check ok; docs smoke
ok; marketing ok.

## Contributing, security and licence

- [CONTRIBUTING.md](https://github.com/simonmak-ascent/openscan/blob/main/CONTRIBUTING.md) - DCO
  sign-off, plugin-over-core.
- [SECURITY.md](https://github.com/simonmak-ascent/openscan/blob/main/SECURITY.md) - report a
  vulnerability privately.
- [CODE_OF_CONDUCT.md](https://github.com/simonmak-ascent/openscan/blob/main/CODE_OF_CONDUCT.md).
- [MIT licence](https://github.com/simonmak-ascent/openscan/blob/main/LICENSE); tool credits and
  licences are in
  [THIRD-PARTY-NOTICES.md](https://github.com/simonmak-ascent/openscan/blob/main/THIRD-PARTY-NOTICES.md).
