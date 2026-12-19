# OpenScan

[![npm version](https://img.shields.io/npm/v/@simonmak-ascent/openscan?label=npm)](https://www.npmjs.com/package/@simonmak-ascent/openscan)
[![MIT licence](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Node.js >= 24](https://img.shields.io/badge/node-%3E%3D24-green.svg)](package.json)
[![OWASP Top 10:2025](https://img.shields.io/badge/OWASP-Top%2010%3A2025-blueviolet)](https://owasp.org/Top10/2025/)

OpenScan is a local, plugin-driven **security scanner** over 62 open-source security tools: one open
framework, one finding schema, OWASP Top 10:2025 mapping and a traceable run for every scan.
OpenScan maps findings to OWASP Top 10:2025 ([top10.owasp.org](https://owasp.org/Top10/2025/)) — it
is not certified against any standard and does not claim to be one.

**Try it:** `pnpm dlx @simonmak-ascent/openscan doctor` (or from a checkout: `pnpm install && node src/cli.ts doctor`).

**Documentation site:** <https://simonmak-ascent.github.io/openscan/> ·
**npm:** [`@simonmak-ascent/openscan`](https://www.npmjs.com/package/@simonmak-ascent/openscan) ·
**Discussions:** <https://github.com/simonmak-ascent/openscan/discussions>

- [OWASP Top 10:2025 mapping](https://simonmak-ascent.github.io/openscan/owasp-top10-2025.html) ·
  [SARIF 2.1.0 report](https://simonmak-ascent.github.io/openscan/sarif-report.html) ·
  [CI integration](https://simonmak-ascent.github.io/openscan/ci-integration.html)
- [Example reports](docs/examples/) — JSON, SARIF and PDF from a real offline lab scan
- [Coverage matrix](#coverage-matrix)

## Table of contents

- [What it does (in plain words)](#what-it-does-in-plain-words)
- [Architecture at a glance](#architecture-at-a-glance)
- [One scan, step by step](#one-scan-step-by-step)
- [Tools, parsers and capabilities](#tools-parsers-and-capabilities)
- [Quick start](#quick-start)
- [Use it with an LLM](#use-it-with-an-llm)
- [Container (the tool set bundled)](#container-the-tool-set-bundled)
- [OWASP ASVS 5.0 Level 1/2](#owasp-asvs-50-level-12)
- [Commands](#commands)
- [Severity in plain words](#severity-in-plain-words)
- [Plugin model](#plugin-model)
- [The complete tool catalogue](#the-complete-tool-catalogue)
- [Coverage matrix](#coverage-matrix)
- [Known limitations](#known-limitations)
- [Safety](#safety)
- [Verification](#verification)
- [Licence, contributing and security](#licence-contributing-and-security)
- [Layout](#layout)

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

## Architecture at a glance

```mermaid
flowchart TB
  subgraph ENTRY["Entry points"]
    CLI["CLI: openscan scan · doctor · trace · serve"]
    WEBUI["Local web UI and API<br/>127.0.0.1:3001 · read-only"]
  end

  subgraph CORE["Core framework (src/core)"]
    CFG["config.ts<br/>openscan.config.json"]
    REG["registry.ts<br/>discover · validate · enable"]
    TGT["target.ts<br/>path or URL preflight"]
    RUNNER["runner.ts<br/>argv · env allowlist · caps · timeout"]
    PARSER["parsers/*.ts<br/>raw output → RawFinding"]
    NORM["findings.ts + owasp.ts<br/>severity · CWE → OWASP Top 10:2025<br/>fingerprint · dedupe"]
    REL["relevance.ts + report/*<br/>relevance sort · JSON/SARIF/PDF"]
  end

  subgraph PLUGINS["Plugin layer (plugins/)"]
    ADAPTER["Command adapter<br/>plugin.json: argv + parser + exitCodes"]
    CODEPLG["Code plugin<br/>index.ts: run(ctx)"]
  end

  subgraph EXTERNAL["External inputs"]
    TOOLS["Open-source tools<br/>62 adapters"]
    FILES["Target files or URL"]
  end

  CLI --> CFG
  CFG --> REG
  CLI --> TGT
  REG --> RUNNER
  TGT --> RUNNER
  RUNNER --> ADAPTER
  RUNNER --> CODEPLG
  ADAPTER --> TOOLS
  TOOLS --> PARSER
  PARSER --> NORM
  CODEPLG --> NORM
  NORM --> REL
  REL --> STORE[".openscan/runs/runId<br/>run.json · findings.json<br/>trace.jsonl · evidence"]
  STORE --> WEBUI
  STORE --> CLI
  FILES -.-> RUNNER
```

## One scan, step by step

```mermaid
sequenceDiagram
  autonumber
  actor User as You
  participant CLI as CLI
  participant Core as Core: config · registry · target
  participant Runner as Runner
  participant Plugin as Plugin
  participant Tool as Tool process
  participant Norm as Parser + normaliser
  participant Out as Reports + trace

  User->>CLI: openscan scan --target ... --format sarif
  CLI->>Core: load config · preflight target · discover plugins
  Core-->>CLI: selected plugins + validated target
  CLI->>CLI: DAST guard: explicit request without --allow-active exits 1, implicit is skipped and traced
  CLI->>Runner: run selected plugins
  loop each enabled plugin
    Runner->>Runner: check binary or code entry availability (never installs)
    alt binary or entry missing
      Runner-->>Norm: plugin-unavailable finding quoting install.hint
    else code plugin
      Runner->>Plugin: run(ctx) in-process
      Plugin-->>Norm: RawFinding[]
    else command adapter
      Runner->>Plugin: spawn argv (no shell)
      Plugin->>Tool: execute command
      Tool-->>Plugin: stdout, stderr, exit code
      Plugin-->>Runner: raw output
      Runner-->>Norm: parse with named parser
    end
    Norm->>Norm: severity, CWE → OWASP, fingerprint · baseline · dedupe
    Norm-->>Out: findings + trace checkpoint
  end
  Out->>Out: relevance sort
  Out-->>User: JSON, SARIF or PDF report · exit 0, 2 (--fail-on) or 1
```

## Tools, parsers and capabilities

```mermaid
flowchart LR
  subgraph SAST["SAST · static analysis"]
    semgrep["semgrep → semgrep-json"]
    bandit["bandit → bandit-json"]
    njsscan["njsscan → njsscan-json"]
    gosec["gosec → sarif (shared)"]
  end
  subgraph SECRETS["Secrets"]
    gitleaks["gitleaks → gitleaks-json"]
    trufflehog["trufflehog → trufflehog-jsonl"]
  end
  subgraph DEPS["Dependencies, containers and IaC"]
    trivy["trivy → trivy-json"]
    osv["osv-scanner → osv-json"]
    pnpm["pnpm audit → pnpm-audit-json"]
    grype["grype → grype-json"]
    checkov["checkov → checkov-json"]
    hadolint["hadolint → hadolint-json"]
    dockle["dockle → dockle-json"]
    kics["kics → kics-json"]
    kubescape["kubescape → kubescape-json"]
  end
  subgraph DAST["DAST · active ones require --allow-active"]
    nuclei["nuclei → nuclei-jsonl"]
    zap["zap-baseline / zap-full → zap-json"]
    httpx["httpx → httpx-jsonl"]
    wafw00f["wafw00f → wafw00f-json"]
    dalfox["dalfox → dalfox-json"]
    wapiti["wapiti → wapiti-json"]
    nikto["nikto → nikto-xml"]
  end
  subgraph LAB["Demo code plugin"]
    lab["lab → vitest JSON mapped in index.ts"]
  end
  SAST --> PARSERS["Named parser per adapter"]
  SECRETS --> PARSERS
  DEPS --> PARSERS
  DAST --> PARSERS
  LAB --> RAW
  PARSERS --> RAW["RawFinding<br/>rule · severity · message · location · CWE · remediation"]
  RAW --> CORE["Core normaliser<br/>OWASP Top 10:2025 · fingerprints · dedupe"]
  CORE --> REPORT["relevance sort · JSON / SARIF / PDF<br/>+ trace + evidence"]
```

```mermaid
pie showData
  title Tool-capability pairs in the catalogue
  "sast" : 4
  "secrets" : 2
  "dependencies" : 4
  "container" : 4
  "iac" : 5
  "dast" : 8
  "lab" : 1
```

Per-tool invocation, parser and exit-code diagrams are in [`docs/tools.md`](docs/tools.md#per-tool-wrapper-diagrams);
the component and trust-boundary diagrams are in [`docs/architecture.md`](docs/architecture.md).

## Quick start

```bash
pnpm install
node src/cli.ts doctor                                        # what is installed?
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format pdf
node src/cli.ts serve                                         # http://127.0.0.1:3001
```

The lab target is deliberately vulnerable and local-only: it binds `127.0.0.1:3000` and must never
be deployed. Its own README is at `targets/owasp-lab/README.md`.

**One-command install:** `curl -fsSL https://raw.githubusercontent.com/simonmak-ascent/openscan/main/install.sh | sh` (or `./install.sh` after cloning). The script checks for Node 24 or newer, adds the scoped package to the global bin and runs `openscan doctor`. Piping a remote script is a supply-chain trade-off, mitigated by HTTPS and by reading `install.sh` first.

**Install from a package instead:** `pnpm add -g @simonmak-ascent/openscan` (or
`pnpm dlx @simonmak-ascent/openscan --help`), then `openscan doctor`. Build the tarball locally
with `pnpm pack`; `pnpm run check:pack` verifies its contents, and `pnpm test:e2e` runs the offline
release end-to-end check. The release checklist is [`docs/release.md`](docs/release.md).

## Use it with an LLM

OpenScan is built to be driven by an LLM agent as well as by hand: the scan and run-inspection commands have machine-readable output (`scan --format json|sarif`, `doctor`/`trace`/`compare`/`ai explain --json`) and every command has a documented exit code (`0` ok, `1` usage/run error, `2` with `--fail-on`). Install it, then paste a prompt like one of these into your agent:

```text
Run `openscan doctor --json` and list the missing tools with their install hints. Do not install anything.
```

```text
Scan this repository read-only with `openscan scan --target . --format json --output
/tmp/openscan.json` (a path target is a directory containing `target.json`, e.g.
`{"id":"repo","kind":"path","path":"."}` at the repo root), then report the exit code and the five
highest-relevance findings with file:line and a one-line next step.
```

Keep an agent on a leash: it must never add `--allow-active` or `--allow-remote` without your explicit approval, it must quote each command's exit code, and its summary is advisory. For the full prompt set (local-model triage, comparing runs, a reusable template) see [`docs/use-with-llms.md`](docs/use-with-llms.md) or the [rendered page](https://simonmak-ascent.github.io/openscan/use-with-llms.html).

## Container (the tool set bundled)

The self-contained image bundles the pinned container tool set (25 of the 63 plugins, including nuclei and ZAP 2.17.1; KICS, Kubescape and the adapters added later are not bundled) with
pinned versions in `container/versions.json`:

```bash
docker pull ghcr.io/simonmak-ascent/openscan:1.1.0
docker run --rm ghcr.io/simonmak-ascent/openscan:1.1.0 doctor --json
docker run --rm -v "$PWD/project:/work/project" ghcr.io/simonmak-ascent/openscan:1.1.0 \
  scan --target /work/project --plugin gitleaks --format json
```

Use `--user "$(id -u):$(id -g)"` together with a writable work root and `HOME` (e.g. `-w /work -v "$PWD:/work" -e HOME=/tmp`) when bind-mounted output should be owned by your user. See
[`docs/container.md`](docs/container.md) for build, run contract, cache envs, ZAP notes and the
pinned versions table.

## OWASP ASVS 5.0 Level 1/2

`scan --preset owasp-l1` / `--preset owasp-l2` selects the ASVS-oriented tool set. Findings carry
`asvs` requirement ids and reports include a conservative L1/L2 coverage block (`reported`,
`checked-no-finding`, `not-covered` — never certified or compliant). See
[`docs/owasp-asvs.md`](docs/owasp-asvs.md); the threat model and SSDF mapping are in
[`docs/threat-model.md`](docs/threat-model.md).

## Commands

```bash
node src/cli.ts scan --target <dir|url> [--plugin <id>]... [--preset owasp-l1|owasp-l2] [--format json|sarif|pdf]
     [--output <file>] [--sort relevance|severity] [--explain] [--fail-on <severity>]
     [--scope-note <text>] [--scope-owner <who>] [--authorization <file>] [--changed-only <git-range>]
     [--allow-active] [--allow-remote] [--max-duration <ms>]
node src/cli.ts doctor [--json]       # every tool's availability, version and install hint
node src/cli.ts plugins list [--json] | plugins validate <dir> | plugins init <id>
node src/cli.ts targets list [--json]
node src/cli.ts trace <runId> [--json]
node src/cli.ts compare <runA> <runB> [--json]   # new, fixed and unchanged findings between two runs
node src/cli.ts ai explain <runId> [--json] [--base-url <url>] [--model <name>] [--api-key-env <NAME>]
     [--allow-egress] [--max-findings <n>]        # advisory AI triage of a finished run (opt-in)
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
- `--allow-active` is required before any DAST plugin (like `nuclei`, `zap-baseline` or `zap-full`) will run.
- `--max-duration <ms>` bounds the whole run (0 = off); a killed adapter keeps its partial findings.
- `report --targets <file> [--target-concurrency <n>]` scans targets through a bounded pool and
  prunes runs once at the end.
- `--authorization <file>` bounds a run to a recorded authorisation scope (hosts, ports, path
  prefixes, validity window). It never replaces `--allow-active` / `--allow-remote`.
- `--changed-only <git-range>` keeps only findings on the lines that `git diff <range>` added
  (a file-level finding survives when its file changed). `summary.outsideDiff` counts what was
  left out. It is a review aid, not a scope control: the authorisation and consent flags still
  apply.
- `doctor [--json]` checks every catalogued tool and never installs anything.
- `ai explain <runId>` sends a redacted finding projection to an explicitly configured
  OpenAI-compatible endpoint and writes `.openscan/runs/<runId>/ai/annotations.json` plus
  `summary.md`. It is advisory: it cannot change a finding, a baseline or an exit code. A
  non-loopback endpoint needs `--allow-egress` and `https`; the key is named by `--api-key-env`, never stored.
  See [docs/ai-assistance.md](docs/ai-assistance.md).

## Severity in plain words

| severity | what it means | what to do |
|---|---|---|
| critical | an attacker could take over the system or destroy data with little effort | fix before anything else ships |
| high | a real attacker could exploit this without unusual conditions | fix in this release |
| medium | a real weakness that needs a specific condition to be exploited | plan a fix soon |
| low | a small weakness or hardening gap | fix when you next touch that code |
| info | nothing is broken: context, or a tool that could not run | read it; no action required |

Severity says how bad a finding is *if* exploited; it is not a risk score for your setup.

Use the [security report handoff template](https://simonmak-ascent.github.io/openscan/guides/reporting-handoff.html)
to assign an owner, agree on a deadline and record what evidence will close the ticket.

## Plugin model

A plugin is a directory with a validated `plugin.json`: either a **command adapter** (argv, a
built-in parser, declared exit codes) or a **code plugin** (TypeScript exporting `run(ctx)`).
Manifests are versioned (`schemaVersion: 1`), plugins are inert until enabled, `links` and `valueAdd`
carry the back-link and the value OpenScan adds, and a missing binary becomes one
`plugin-unavailable` finding quoting `install.hint` — OpenScan never installs a tool.

Start your own with `node src/cli.ts plugins init my-plugin`; read [`docs/plugins.md`](docs/plugins.md)
for the contract, a worked example and the security model, and [`docs/architecture.md`](docs/architecture.md)
for the pipeline and trace checkpoints. The design is [`docs/openscan-design.md`](docs/openscan-design.md).

## The complete tool catalogue

The full catalogue — tool, capability, binary, install hint, parser and default-enabled flag — is
[`docs/tools.md`](docs/tools.md). The release ships 45 command adapters, seventeen tool code plugins (`zap-baseline`, `zap-full`, `kics`, `wapiti`, `nikto`, `kubescape`, `kube-score`, `spotbugs`, `cppcheck`, `shellcheck`, `sqlfluff`, `syft`, `cdxgen`, `cyclonedx`, `schemathesis`, `yara-x`, `capa`) and the `lab` demo code plugin.

| tool | what OpenScan adds |
|---|---|
| [semgrep](https://semgrep.dev) | CWE metadata normalised into one schema and mapped to OWASP Top 10:2025 |
| [gitleaks](https://gitleaks.io) | secrets redacted in findings, kept only in raw evidence, deduped by fingerprint |
| [trivy](https://trivy.dev) | vulnerability, misconfiguration and secret results merged, with fixed-version hints |
| [osv-scanner](https://google.github.io/osv-scanner/) | advisory severity on the shared scale, advisory ids as rules; parser does not extract CWE → unmapped |
| pnpm audit | runs in the target workspace with no new binary, mapped to the shared scale |
| [nuclei](https://docs.projectdiscovery.io/opensource/nuclei/overview) | DAST matches normalised behind an explicit `--allow-active` guard |
| [bandit](https://bandit.readthedocs.io) | Python SAST normalised with CWE ids; report source excerpts are never copied into findings |
| [gosec](https://securego.io) | Go SAST through the shared SARIF parser and OWASP mapping |
| [njsscan](https://github.com/ajinabraham/njsscan) | Node rule maps flattened into the shared schema |
| [trufflehog](https://trufflesecurity.com/trufflehog) | redacted secret findings (raw value only in evidence); `--no-verification --fail` with exit 183 |
| [grype](https://anchore.com/opensource/) | dependency/container findings with fixed-version remediation |
| [checkov](https://www.checkov.io) | IaC failed checks flattened with line starts and guideline links |
| [hadolint](https://hadolint.github.io/hadolint/) | Dockerfile lint results with level mapping |
| [zap-baseline](https://www.zaproxy.org/) | passive DAST alerts behind `--allow-active`, string-typed ZAP JSON |
| [zap-full](https://www.zaproxy.org/) | active ZAP scan behind `--allow-active`, report parsed from evidence |
| [httpx](https://projectdiscovery.io) | inventory rows for every HTTP response (status, title, server, tech) |
| [wafw00f](https://github.com/EnableSecurity/wafw00f) | WAF fingerprint recorded as a structured finding |
| [dalfox](https://dalfox.hahwul.com) | XSS findings with parameter, severity and CWE |
| [dockle](https://github.com/goodwithtech/dockle) | container image lint levels mapped to the shared scale |
| [kics](https://www.kics.io) | IaC query results with file, line and CWE beside Checkov/Trivy |
| [wapiti](https://wapiti-scanner.github.io/) | web attack results with module, level and CWE |
| [nikto](https://cirt.net/Nikto2) | Nikto XML entries normalised with a derived severity |
| [kubescape](https://kubescape.io) | Kubernetes posture failed controls with file and failed paths |
| [ssh-audit](https://github.com/jtesta/ssh-audit) | SSH server algorithm and configuration findings on a host target |
| [tlsx](https://github.com/projectdiscovery/tlsx) | TLS handshake and certificate data on a host target |
| [psalm](https://psalm.dev) | PHP taint analysis through the shared SARIF parser |
| [devskim](https://github.com/microsoft/DevSkim) | banned-API and weak-crypto checks across nine languages via shared SARIF |
| [cppcheck](https://cppcheck.sourceforge.io) | C/C++ defect findings from SARIF written to a file; raw report kept as evidence |
| [shellcheck](https://www.shellcheck.net) | shell quoting/injection findings with file discovery; no source excerpts |
| [sqlfluff](https://sqlfluff.com) | dialect-aware SQL lint findings (`ansi` default, override via `plugins.args`) |
| [gitleaks-git](https://gitleaks.io) | git-history secret scan on the existing gitleaks binary with `--redact` |
| [kingfisher](https://github.com/mongodb/kingfisher) | secret findings with the snippet dropped and validation off |
| [titus](https://github.com/praetorian-inc/titus) | secret findings with snippets dropped and validation off |
| [secretlint](https://github.com/secretlint/secretlint) | masked credential-lint findings with an inline rule config |
| [grant](https://github.com/anchore/grant) | licence-policy violations from grant JSON |
| [pip-audit](https://github.com/pypa/pip-audit) | Python advisories as high findings with fix versions as remediation |
| [cargo-deny](https://github.com/EmbarkStudios/cargo-deny) | Rust advisories, licences, bans and sources via shared SARIF |
| [govulncheck](https://go.dev/doc/security/vuln/) | Go advisories with reachability via shared SARIF |
| [lab](https://github.com/simonmak-ascent/openscan) | the lab's own exploit suite as OWASP-mapped findings with evidence |
| [opengrep](https://opengrep.dev) | cross-file taint and multi-language patterns via the shared SARIF parser (LGPL-2.1) |
| [kube-score](https://github.com/zegl/kube-score) | Kubernetes manifest security/reliability scoring as SARIF |
| [tflint](https://github.com/terraform-linters/tflint) | Terraform linting through the shared SARIF parser |
| [ansible-lint](https://ansible.readthedocs.io/projects/lint/) | Ansible playbook linting offline as SARIF (GPL opt-in) |
| [kubera](https://github.com/dmdhrumilmistry/kubera) | redacted secret findings from SARIF; validation never enabled |
| [spotbugs](https://spotbugs.github.io) | Java bytecode analysis over outermost class roots, SARIF evidence 0600 |
| [betterleaks](https://github.com/betterleaks/betterleaks) | redacted secret findings; match values never copied |
| [patty](https://github.com/teemow/patty) | history-aware secret detection with provider attribution |
| [cargo-audit](https://rustsec.org) | RustSec advisories with patched-version remediation |
| [syft](https://github.com/anchore/syft) | CycloneDX SBOM artefact in evidence |
| [cdxgen](https://cyclonedx.github.io/cdxgen/) | CycloneDX SBOM artefact in evidence |
| [cyclonedx](https://cyclonedx.org) | BOM schema validation with the echoed BOM kept in evidence |
| [katana](https://projectdiscovery.io) | JS-aware endpoint inventory from a bounded crawl |
| [ffuf](https://github.com/ffuf/ffuf) | wordlist-driven path discovery with status-coded findings |
| [schemathesis](https://schemathesis.readthedocs.io) | spec-driven API probes; failing checks as findings, report in evidence |
| [naabu](https://projectdiscovery.io) | open-port inventory from a connect scan on a host target |
| [checkdmarc](https://domainaware.github.io/checkdmarc/) | SPF/DMARC posture findings for a domain |
| [gobuster](https://github.com/OJ/gobuster) | text-mode directory discovery normalised into findings |
| [floss](https://github.com/mandiant/flare-floss) | obfuscated-string extraction summarised as counts; values stay in evidence |
| [kubeconform](https://github.com/yannh/kubeconform) | manifest schema/API validation offline against pinned schemas |
| [conftest](https://www.conftest.dev) | org-owned Rego policy failures with the query as the rule |
| [yara-x](https://virustotal.github.io/yara-x/) | YARA rule matches with bundled base rules; matched bytes never copied |
| [guarddog](https://github.com/DataDog/guarddog) | malicious-package heuristics; source excerpts kept out of findings |
| [capa](https://mandiant.github.io/capa/) | binary capability matches with namespace severity; captures never copied |

## Coverage matrix

| capability | tools | output parsers | default enabled |
|---|---|---|---|
| sast | semgrep, bandit, njsscan | `semgrep-json`, `bandit-json`, `njsscan-json` | yes |
| sast | opengrep | `sarif` (shared) | no |
| sast (Go) | gosec | `sarif` (shared) | no |
| secrets | gitleaks | `gitleaks-json` | yes |
| secrets | kubera | `sarif` (shared) | no |
| secrets | trufflehog | `trufflehog-jsonl` | no |
| dependencies, container, iac, secrets | trivy | `trivy-json` | yes |
| dependencies | osv-scanner, pnpm-audit | `osv-json`, `pnpm-audit-json` | yes |
| dependencies, container | grype | `grype-json` | no |
| container | dockle | `dockle-json` | no |
| iac | kics, kubescape | `kics-json`, `kubescape-json` | no |
| iac | kube-score, tflint, ansible-lint | `sarif` (shared) | no |
| sast (Java) | spotbugs | `sarif` (shared) | no |
| sast | psalm, devskim, cppcheck, shellcheck, sqlfluff | `sarif` (shared); code plugins (JSON) | no |
| secrets | gitleaks-git, kingfisher, titus, secretlint | `gitleaks-json`, `kingfisher-json`, `titus-json`, `secretlint-json` | no |
| dependencies | grant, pip-audit, cargo-deny, govulncheck | `grant-json`, `pip-audit-json`, `sarif` (shared) | no |
| dast (host) | ssh-audit, tlsx | `ssh-audit-json`, `tlsx-jsonl` | no |
| secrets | betterleaks, patty | `betterleaks-json`, `patty-json` | no |
| dependencies | cargo-audit, syft, cdxgen, cyclonedx | `cargo-audit-json`; CycloneDX BOM (code plugins) | no |
| iac | hadolint | `hadolint-json` | no |
| iac, secrets | checkov | `checkov-json` | no |
| dast | nuclei, zap-baseline, zap-full, httpx, wafw00f, dalfox, wapiti, nikto, katana, ffuf | `nuclei-jsonl`, `zap-json`, `httpx-jsonl`, `wafw00f-json`, `dalfox-json`, `wapiti-json`, `nikto-xml`, `katana-jsonl`, `ffuf-jsonl` | nuclei (needs `--allow-active`); others no |
| lab | lab | vitest JSON (code plugin) | via `--plugin lab` |

## Known limitations

- A plugin is trusted local code: it runs with your privileges and OpenScan is not a sandbox.
- Output parsers are fixture-tested; a tool whose output format changes will surface as one
  `plugin-parse-error` finding rather than silently dropping findings.
- The CWE → OWASP Top 10:2025 table is maintained by this project and is not an official OWASP
  mapping.
- Trivy, OSV-Scanner and Grype may need their databases; offline operation is not solved in v1.
- A finding with no CWE and no explicit override is counted as **unmapped**, never guessed.
- Evidence can contain secrets: `.openscan/` is gitignored and written private (0700/0600).
- Some tools are not default-enabled for good reasons (gosec needs Go packages, hadolint needs a
  root Dockerfile, grype/checkov/trufflehog/zap-baseline/zap-full need network or runtime assets); see
  `docs/tools.md`.

## Safety

OpenScan plugins are trusted local code. Only enable plugins you have reviewed. The web UI binds
`127.0.0.1` only, is read-only, and requires the `x-openscan-request: 1` header on every API call.

**Local and no telemetry.** OpenScan sends no telemetry and the CLI has no phone-home behaviour;
run output and evidence stay under `.openscan/` on your machine.

## Verification

The commands used to verify a change in this tree:

```bash
pnpm test
pnpm typecheck
pnpm --filter owasp-lab test
pnpm test:e2e
pnpm run check:pack
node scripts/check-docs-site.mjs
node scripts/check-marketing-claims.mjs
node scripts/generate-example-reports.mjs --check
```

The final gate on this tree printed:

- `pnpm typecheck` → clean
- `pnpm --filter owasp-lab test` → 21 passed
- `pnpm test:e2e` → `release e2e: ok (12 findings, 11 OWASP ids, SARIF 1.1.0, PDF, trace, doctor, template, AI review)`
- `pnpm run check:pack` → `pack-check: ok (all required entries present, no forbidden content, packed bin runs)`
- `node scripts/check-docs-site.mjs` → `docs-site smoke: ok`
- `node scripts/check-marketing-claims.mjs` → `marketing claims: ok (17 files scanned)`
- `node scripts/generate-example-reports.mjs --check` → `example reports: ok (3 files checked)`
- `pnpm test --testTimeout=15000` → 180 files passed, 889 passed | 42 skipped
- `pnpm test:coverage` → 87.2% statements, 79.9% branches, 90.1% functions, 89.8% lines

See [`docs/release.md`](docs/release.md) for the full release checklist.

## Licence, contributing and security

OpenScan is released under the [MIT licence](LICENSE). See [`CONTRIBUTING.md`](CONTRIBUTING.md)
(DCO sign-off, plugin-over-core) and [`SECURITY.md`](SECURITY.md) (vulnerability reporting). Tool
credits and licences are in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

## Layout

| path | contents |
|---|---|
| `src/core/` | contract, schemas, config, registry, runner, findings, trace, doctor, parsers, reports |
| `src/cli.ts`, `src/cli/`, `src/web/` | the CLI dispatcher, its command modules, and the loopback UI/API |
| `src/e2e/`, `src/release/` | the release end-to-end check and packaging contents check |
| `plugins/<id>/` | one directory per tool adapter or code plugin |
| `targets/<id>/` | a target descriptor plus the application under test (not shipped in the package) |
| `templates/plugin/` | the third-party starting point |
| `docs/` | design, addendum, release plan, tool catalogue, plugin authoring, architecture, OWASP mapping, SARIF/CI pages, examples, release checklist |
