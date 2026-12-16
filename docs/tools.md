---
layout: default
title: "OpenScan tool catalogue — 28 open-source security tools"
description: "OpenScan tool catalogue: 28 open-source adapters plus the lab demo plugin, binary, parser, exit codes and default-enabled status."
---
# OpenScan tool catalogue: 28 open-source security tools

Everything OpenScan can run, in one table. Run `node src/cli.ts doctor [--json]` to check which
tools are installed on this machine, their versions and the install hint for any missing one.
OpenScan never installs a tool: an absent binary becomes one `plugin-unavailable` finding quoting
the hint, and no process is started. The catalogue lists 28 tool adapters — 23 command adapters and
5 code plugins — plus the `lab` demo code plugin.

Related pages: [OWASP Top 10:2025 mapping](owasp-top10-2025.html) ·
[SARIF 2.1.0 report](sarif-report.html) · [CI integration](ci-integration.html).

| tool | capability | binary | install hint | parser | default enabled |
|---|---|---|---|---|---|
| semgrep | sast | `semgrep` | `pipx install semgrep` | `semgrep-json` | yes |
| gitleaks | secrets | `gitleaks` | `brew install gitleaks` (or release binary) | `gitleaks-json` | yes |
| trivy | dependencies, container, iac | `trivy` | `brew install trivy` | `trivy-json` | yes |
| osv-scanner | dependencies | `osv-scanner` | `go install github.com/google/osv-scanner/v2/cmd/osv-scanner@latest` | `osv-json` | yes |
| pnpm-audit | dependencies | `pnpm` | pnpm is already required | `pnpm-audit-json` | yes |
| nuclei | dast | `nuclei` | `go install github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest` | `nuclei-jsonl` | yes (needs `--allow-active`) |
| bandit | sast | `bandit` | `pipx install bandit` | `bandit-json` | yes |
| njsscan | sast | `njsscan` | `pipx install njsscan` | `njsscan-json` | yes |
| gosec | sast | `gosec` | `go install github.com/securego/gosec/v2/cmd/gosec@latest` | `sarif` (shared) | no |
| trufflehog | secrets | `trufflehog` | `go install github.com/trufflesecurity/trufflehog/v3@latest` | `trufflehog-jsonl` | no |
| grype | dependencies, container | `grype` | `brew install grype` | `grype-json` | no |
| checkov | iac | `checkov` | `pipx install checkov` | `checkov-json` | no |
| hadolint | iac | `hadolint` | `brew install hadolint` | `hadolint-json` | no |
| zap-full | dast (active) | `zap-full-scan.py` | ZAP full scan script (container ships ZAP locally) | `zap-json` | no (needs `--allow-active`) |
| zap-baseline | dast | `zap-baseline.py` | Host: ZAP's `zap-baseline.py` (needs Docker and `pip install zaproxy`); the container image installs ZAP locally with no Docker daemon (docs/container.md) | `zap-json` | no (needs `--allow-active`) |
| psalm | sast | `psalm` | `composer global require vimeo/psalm` | `sarif` (shared) | no |
| devskim | sast | `devskim` | `dotnet tool install --global Microsoft.CST.DevSkim.CLI` | `sarif` (shared) | no |
| cppcheck | sast | `cppcheck` | `apt install cppcheck` (or a release binary) | `sarif` (shared, code plugin) | no |
| shellcheck | sast | `shellcheck` | `apt install shellcheck` (or `brew install shellcheck`) | JSON (`json1`, code plugin) | no |
| sqlfluff | sast | `sqlfluff` | `pipx install sqlfluff` | JSON (code plugin) | no |
| gitleaks-git | secrets | `gitleaks` | `brew install gitleaks` (or release binary) | `gitleaks-json` | no |
| kingfisher | secrets | `kingfisher` | release binary | `kingfisher-json` | no |
| titus | secrets | `titus` | release binary | `titus-json` | no |
| secretlint | secrets | `secretlint` | `pnpm add -g secretlint @secretlint/secretlint-rule-preset-recommend` | `secretlint-json` | no |
| grant | dependencies | `grant` | `brew install anchore/grant/grant` (or a release binary) | `grant-json` | no |
| pip-audit | dependencies | `pip-audit` | `pipx install pip-audit` | `pip-audit-json` | no |
| cargo-deny | dependencies | `cargo-deny` | `cargo install cargo-deny` | `sarif` (shared) | no |
| govulncheck | dependencies | `govulncheck` | `go install golang.org/x/vuln/cmd/govulncheck@latest` | `sarif` (shared) | no |
| lab | lab (demo code plugin) | `node`, `pnpm` | `pnpm install` in `targets/owasp-lab` | vitest JSON via the code plugin | via `--plugin lab` |

```mermaid
pie showData
  title Command adapters: default-enabled vs opt-in
  "default-enabled" : 8
  "opt-in" : 15
```

## How OpenScan wraps any tool

```mermaid
flowchart LR
  MAN["plugin.json<br/>argv · parser · exitCodes · cwd"] --> SUB["substitute {target} {workDir} {evidenceDir}"]
  SUB --> GUARD{"enabled · target kind matches<br/>safety flags allow it?"}
  GUARD -- "binary missing" --> UNAV["plugin-unavailable finding<br/>quotes install.hint · no process spawned"]
  GUARD -- "implicit DAST without --allow-active" --> SKIP["skipped and traced<br/>explicit --plugin request: CLI error exit 1"]
  GUARD -- "allowed" --> RUN["runner.ts<br/>argv array (no shell) · env allowlist<br/>output caps · process-group timeout"]
  RUN --> EXIT{"exit code in<br/>exitCodes.findings?"}
  EXIT -- "yes" --> PARSE["named parser<br/>cap stdout · JSON depth 64<br/>→ RawFinding[]"]
  EXIT -- "no" --> ERR["plugin-error finding<br/>(fatal or undeclared exit)"]
  PARSE -- "throws" --> PERR["plugin-parse-error finding"]
  PARSE -- "ok" --> NORM["core normaliser<br/>severity · CWE→OWASP Top 10:2025 · fingerprint"]
  NORM --> OUT["dedupe · relevance · JSON/SARIF/PDF<br/>trace.jsonl + private evidence"]
```

## Per-tool wrapper diagrams

Each diagram shows the exact invocation from `plugins/<id>/plugin.json`, the parser, the exit-code
policy and the value OpenScan adds. Tools marked **opt-in** are not in the default
`plugins.enable` list; see `openscan.config.json`.

### semgrep — SAST

```mermaid
flowchart LR
  T["path target"] --> CMD["semgrep --json --config auto -- target<br/>findings exits: 0, 1"]
  CMD --> OUT["JSON findings on stdout"]
  OUT --> P["semgrep-json parser<br/>ERROR→high · WARNING→medium · INFO→low"]
  P --> F["RawFinding<br/>rule · severity · message · file/line · CWE"]
  F --> N["core: CWE → OWASP Top 10:2025<br/>fingerprint · dedupe"]
  CMD -.-> NET["registry rules fetched on first run"]
```

### gitleaks — secrets

```mermaid
flowchart LR
  T["path target"] --> CMD["gitleaks detect --no-git --source=target<br/>--report-format json --report-path /dev/stdout<br/>--redact --exit-code 0 · findings exit: 0"]
  CMD --> OUT["JSON report on stdout<br/>logs on stderr"]
  OUT --> P["gitleaks-json parser<br/>verified→critical · otherwise high"]
  P --> F["RawFinding<br/>secret value redacted in finding"]
  F --> N["duplicate leaks deduped by fingerprint"]
  CMD --> E["raw report kept in evidence only"]
```

### trivy — dependencies, container, IaC

```mermaid
flowchart LR
  T["path target"] --> CMD["trivy fs --format json<br/>--scanners vuln,misconfig,secret -- target<br/>findings exit: 0"]
  CMD --> OUT["JSON report<br/>vulns + misconfigs + secrets"]
  OUT --> P["trivy-json parser<br/>CRITICAL/HIGH/MEDIUM/LOW → shared scale"]
  P --> F["RawFinding<br/>fixed-version hints"]
  F --> N["merged into one schema<br/>CWE → OWASP Top 10:2025"]
  CMD -.-> DB["may download/refresh vulnerability DB"]
```

### osv-scanner — dependencies

```mermaid
flowchart LR
  T["path target"] --> CMD["osv-scanner --format json -r -- target<br/>findings exits: 0, 1"]
  CMD --> OUT["JSON advisories"]
  OUT --> P["osv-json parser<br/>CVSS score → shared scale<br/>advisory ids become rules"]
  P --> F["RawFinding<br/>advisory id as rule"]
  F --> N["no CWE extracted → unmapped finding"]
  CMD -.-> DB["may query/download OSV database"]
```

### pnpm-audit — dependencies

```mermaid
flowchart LR
  T["path target (workspace root)"] --> CMD["pnpm audit --json<br/>cwd: target · findings exits: 0, 1"]
  CMD --> OUT["JSON advisories"]
  OUT --> P["pnpm-audit-json parser<br/>critical→critical · high→high · moderate→medium · low→low"]
  P --> F["RawFinding<br/>no extra binary needed"]
  F --> N["shared severity scale<br/>CWE → OWASP Top 10:2025"]
  CMD -.-> NET["queries the npm registry"]
```

### nuclei — DAST

```mermaid
flowchart LR
  U["URL target"] --> G{"--allow-active?"}
  G -- "no" --> S["implicit: skipped and traced<br/>explicit --plugin request: CLI error exit 1"]
  G -- "yes" --> CMD["nuclei -u=target -jsonl -silent -rl 10 -c 10 -ni<br/>bounded rate · no OOB callbacks · no time cap<br/>extra flags via plugins.args<br/>exclusive: runs alone · findings exit: 0"]
  CMD --> OUT["JSONL matches"]
  OUT --> P["nuclei-jsonl parser<br/>severity level mapped directly"]
  P --> F["RawFinding<br/>matched rule and URL"]
  F --> N["no CWE extracted → unmapped finding"]
```

### bandit — SAST

```mermaid
flowchart LR
  T["path target"] --> CMD["bandit -r -f json -q -- target<br/>findings exits: 0, 1"]
  CMD --> OUT["JSON issues"]
  OUT --> P["bandit-json parser<br/>severity · CWE ids · file/line"]
  P --> F["RawFinding<br/>source excerpts never copied"]
  F --> N["shared schema + OWASP mapping"]
```

### gosec — SAST (opt-in)

```mermaid
flowchart LR
  T["Go path target"] --> CMD["gosec -fmt=sarif ./...<br/>cwd: target · findings exits: 0, 1"]
  CMD --> OUT["SARIF report"]
  OUT --> P["shared sarif parser<br/>same scale as every adapter"]
  P --> F["RawFinding<br/>rules · locations · CWE"]
  F --> N["OWASP Top 10:2025 mapping"]
  CMD -.-> NOTE["non-Go target exits non-zero → opt-in"]
```

### njsscan — SAST

```mermaid
flowchart LR
  T["path target"] --> CMD["njsscan --json -- target<br/>findings exits: 0, 1"]
  CMD --> OUT["rule-keyed JSON maps<br/>nodejs + templates"]
  OUT --> P["njsscan-json parser<br/>flattens maps · CWE metadata"]
  P --> F["RawFinding"]
  F --> N["shared schema + OWASP mapping"]
```

### trufflehog — secrets (opt-in)

```mermaid
flowchart LR
  T["path target"] --> CMD["trufflehog filesystem --json<br/>--no-verification --fail target"]
  CMD --> OUT["JSONL detections<br/>findings exits: 0, 183"]
  OUT --> P["trufflehog-jsonl parser<br/>raw value never in findings"]
  P --> F["RawFinding<br/>redacted secret finding"]
  F --> N["shared schema · dedupe by fingerprint<br/>AGPL-3.0 · heavier scan"]
```

### grype — dependencies, container (opt-in)

```mermaid
flowchart LR
  T["path target"] --> CMD["grype dir:target -o json<br/>findings exit: 0"]
  CMD --> OUT["JSON vulnerability matches"]
  OUT --> P["grype-json parser<br/>severity scale · fix-version data"]
  P --> F["RawFinding<br/>fixable + fixed-version remediation"]
  F --> N["no CWE extracted → unmapped finding"]
  CMD -.-> DB["downloads vulnerability DB on first use"]
```

### checkov — IaC (opt-in)

```mermaid
flowchart LR
  T["path target"] --> CMD["checkov --directory=target -o json<br/>findings exits: 0, 1"]
  CMD --> OUT["framework results<br/>object or array shapes"]
  OUT --> P["checkov-json parser<br/>failed checks flattened"]
  P --> F["RawFinding<br/>check id · file · line start<br/>guideline remediation link"]
  F --> N["shared schema<br/>no CWE extracted → unmapped"]
  CMD -.-> NOTE["large policy packs · slower first run"]
```

### hadolint — IaC (opt-in)

```mermaid
flowchart LR
  T["Dockerfile at target root"] --> CMD["hadolint --format json Dockerfile<br/>cwd: target · findings exits: 0, 1"]
  CMD --> OUT["JSON lint results"]
  OUT --> P["hadolint-json parser<br/>rule codes · level mapping"]
  P --> F["RawFinding"]
  F --> N["shared schema<br/>no CWE extracted → unmapped"]
  CMD -.-> NOTE["missing Dockerfile → plugin-parse-error, exit 1<br/>GPL-3.0"]
```

### zap-baseline — DAST (opt-in)

```mermaid
flowchart LR
  U["URL target"] --> G{"--allow-active?"}
  G -- "no" --> S["implicit: skipped and traced<br/>explicit --plugin request: CLI error exit 1"]
  G -- "yes" --> CMD["zap-baseline.py -J /dev/stdout -t{target}<br/>exclusive: runs alone · findings exits: 0, 1, 2"]
  CMD --> OUT["JSON alerts on stdout<br/>progress lines tolerated"]
  OUT --> P["zap-json parser<br/>string riskcode/cweid coerced"]
  P --> F["RawFinding<br/>passive baseline alert"]
  F --> N["shared schema + OWASP mapping"]
  CMD -.-> DOCKER["needs Docker daemon + zaproxy + network"]
```

### lab — demo code plugin

```mermaid
flowchart LR
  T["targets/owasp-lab"] --> RUN["lab code plugin run(ctx)<br/>in-process TypeScript"]
  RUN --> CMD["pnpm exec vitest run --reporter=json<br/>--outputFile=ctx.evidenceDir/vitest.json<br/>cwd: target · 240 s timeout"]
  CMD --> OUT["vitest JSON report"]
  OUT --> MAP["mapTestResults()<br/>A01/A05-SQLi/LLM01 → OWASP id<br/>passed exploit→high · not reproduced→info"]
  MAP --> F["RawFinding"]
  F --> E["evidence: lab/vitest.json"]
  F --> N["shared schema + dedupe"]
```
The self-contained container image (`docs/container.md`) bundles 15 of the tool adapters (13 command adapters plus the `zap-baseline` and `zap-full` code plugins; the other 13 adapters are host-only) with
pinned versions in `container/versions.json`; `--preset owasp-l1` and `--preset owasp-l2` select
the OWASP ASVS-oriented tool sets (see `docs/owasp-asvs.md`).

### zap-full — DAST (active)

```mermaid
flowchart LR
  T["URL target"] --> G{"--allow-active?"}
  G -- "no" --> X["refused (DAST guard)"]
  G -- "yes" --> CMD["zap-full-scan.py -J &lt;evidence&gt;/zap.json -t&lt;target&gt;<br/>exclusive: runs alone · code-plugin budget is the cap"]
  CMD --> P["zap-json parser<br/>riskcode 3..0 → severity"]
  P --> F["RawFinding (evidence zap-full/zap.json)"]
```

It performs real attacks (active scan), so it is opt-in and needs `--allow-active`; set
`scan.codeTimeoutMs` above the exec timeout. Extra ZAP options travel through `plugins.args`.

## Why some tools are not default-enabled

- **gosec** runs `gosec -fmt=sarif ./...` in the target directory and exits non-zero on a non-Go
  target ("No packages found"), so enabling it by default would make ordinary scans fail on
  non-Go projects.
- **trufflehog** is a heavier filesystem scan than gitleaks (which already covers secrets) and is
  AGPL-3.0; it runs with `--no-verification --fail`.
- **grype** downloads and updates its vulnerability database on first use.
- **checkov** policy packs are large and slower on the first run.
- **hadolint** expects a `Dockerfile` at the target root; a target without one produces a
  `plugin-parse-error` and exit 1.
- **psalm** needs a PHP runtime (Psalm 7 requires PHP >= 8.3.16 plus the target's Composer autoloader) and runs in the target directory; it loads the target's `psalm.xml` and Composer autoloader, which can execute PHP from the scanned target, so only scan targets you trust.
- **devskim** needs the .NET tool runtime and is a rule-based scanner, not dataflow.
- **cppcheck** and **shellcheck** are GPL-3.0-or-later (opt-in like hadolint); **shellcheck** only
  scans discovered shell files and **cppcheck** reads C/C++ sources with its own configuration files.
- **sqlfluff** needs a Python runtime and a SQL dialect (defaults to `ansi`; override with
  `plugins.args`).
- **gitleaks-git** scans git history and needs a git repository target; it is slower than the default
  working-tree gitleaks scan.
- **kingfisher**, **titus** and **secretlint** are extra secret engines; `secretlint` runs with an
  inline JSON config naming the preset from its install hint, so target `.secretlintrc` files are
  never loaded or executed; `--no-gitignore` keeps a target `.gitignore` from hiding files.
- **grant**, **pip-audit**, **cargo-deny** and **govulncheck** are ecosystem/licence tools that need a
  matching project file (a directory or SBOM for grant, a `pyproject.toml` project, a `Cargo.toml`, a
  Go module) and network advisory data; `pip-audit` project mode installs the target's declared
  dependencies into a temporary virtual environment, so only scan Python projects you trust.
- **Options via `plugins.args`**: extra arguments are appended after the target and any `--`. For
  adapters whose argv ends in a standalone `{target}` (gitleaks-git, grant, pip-audit, kingfisher,
  titus) a flag cannot be passed that way, because it would be read as a path; those adapters run
  with their fixed argv.
- **zap-baseline** is DAST against a live URL; in the container image ZAP is installed locally
  (no Docker daemon; see `docs/container.md`), a host install needs ZAP and the `zaproxy` Python
  package, and network is needed to reach the target (add-ons update on first run). Like every DAST
  plugin it also requires `--allow-active`.

## Network and database notes

- **trivy**, **osv-scanner** and **grype** may download or refresh vulnerability databases; cache
  them for offline operation.
- **semgrep** `--config auto` fetches registry rules (under the Semgrep Rules License; point it at
  local rules if that matters).
- **nuclei**, **zap-baseline** and **zap-full** need network access to reach a live URL target.
- **pnpm audit** queries the npm registry; the release e2e test uses `--plugin lab` only so it
  stays offline.
- **pip-audit** queries PyPI/OSV advisory data, **govulncheck** reaches vuln.go.dev and
  **cargo-deny** fetches the RustSec advisory database.
- **kingfisher** runs with `--no-validate` and **titus** never passes `--validate`, so no secret is
  sent to a provider API; **gitleaks-git** scans local git history and **grant** reads local files.
- Everything else (`bandit`, `gosec`, `njsscan`, `trufflehog --no-verification`, `checkov`,
  `hadolint`, `psalm`, `devskim`, `cppcheck`, `shellcheck`, `sqlfluff`, `secretlint`) runs locally
  on files.
