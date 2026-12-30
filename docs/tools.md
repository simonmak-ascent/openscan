---
layout: default
title: "OpenScan tool catalogue — 62 open-source security tools"
description: "OpenScan tool catalogue: 62 open-source adapters plus the lab demo plugin, binary, parser, exit codes and default-enabled status."
---
# OpenScan tool catalogue: 62 open-source security tools

Everything OpenScan can run, in one table. Run `node src/cli.ts doctor [--json]` to check which
tools are installed on this machine, their versions and the install hint for any missing one.
OpenScan never installs a tool: an absent binary becomes one `plugin-unavailable` finding quoting
the hint, and no process is started.

Related pages: [OWASP Top 10:2025 mapping](owasp-top10-2025.html) ·
[SARIF 2.1.0 report](sarif-report.html) · [CI integration](ci-integration.html).

| tool | capability | binary | install hint | parser | default enabled |
|---|---|---|---|---|---|
| [semgrep](https://semgrep.dev) | sast | `semgrep` | `pipx install semgrep` | `semgrep-json` | yes |
| [gitleaks](https://gitleaks.io) | secrets | `gitleaks` | `brew install gitleaks` (or release binary) | `gitleaks-json` | yes |
| [trivy](https://trivy.dev) | dependencies, container, iac, secrets | `trivy` | `brew install trivy` | `trivy-json` | yes |
| [osv-scanner](https://google.github.io/osv-scanner/) | dependencies | `osv-scanner` | `go install github.com/google/osv-scanner/v2/cmd/osv-scanner@latest` | `osv-json` | yes |
| [pnpm-audit](https://pnpm.io/cli/audit) | dependencies | `pnpm` | pnpm is already required | `pnpm-audit-json` | yes |
| [nuclei](https://docs.projectdiscovery.io/opensource/nuclei/overview) | dast | `nuclei` | `go install github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest` | `nuclei-jsonl` | yes (needs `--allow-active`) |
| [bandit](https://bandit.readthedocs.io) | sast | `bandit` | `pipx install bandit` | `bandit-json` | yes |
| [njsscan](https://github.com/ajinabraham/njsscan) | sast | `njsscan` | `pipx install njsscan` | `njsscan-json` | yes |
| [gosec](https://securego.io) | sast | `gosec` | `go install github.com/securego/gosec/v2/cmd/gosec@latest` | `sarif` (shared) | no |
| [trufflehog](https://trufflesecurity.com/trufflehog) | secrets | `trufflehog` | `go install github.com/trufflesecurity/trufflehog/v3@latest` | `trufflehog-jsonl` | no |
| [grype](https://anchore.com/opensource/) | dependencies, container | `grype` | `brew install grype` | `grype-json` | no |
| [checkov](https://www.checkov.io) | iac, secrets | `checkov` | `pipx install checkov` | `checkov-json` | no |
| [hadolint](https://hadolint.github.io/hadolint/) | iac | `hadolint` | `brew install hadolint` | `hadolint-json` | no |
| [zap-full](https://www.zaproxy.org/) | dast (active) | `zap-full-scan.py` | ZAP full scan script (container ships ZAP locally) | `zap-json` | no (needs `--allow-active`) |
| [zap-baseline](https://www.zaproxy.org/) | dast | `zap-baseline.py` | Host: ZAP's `zap-baseline.py` (needs Docker and `pip install zaproxy`); the container image installs ZAP locally with no Docker daemon (docs/container.md) | `zap-json` | no (needs `--allow-active`) |
| [lab](https://github.com/simonmak-ascent/openscan) | lab (demo code plugin) | `node`, `pnpm` | `pnpm install` in `targets/owasp-lab` | vitest JSON via the code plugin | via `--plugin lab` |
| [httpx](https://projectdiscovery.io) | dast | `httpx` | go install github.com/projectdiscovery/httpx/cmd/httpx@latest | `httpx-jsonl` | no |
| [wafw00f](https://github.com/EnableSecurity/wafw00f) | dast | `wafw00f` | pipx install wafw00f | `wafw00f-json` | no |
| [dalfox](https://dalfox.hahwul.com) | dast | `dalfox` | go install github.com/hahwul/dalfox/v2@latest | `dalfox-json` | no |
| [dockle](https://github.com/goodwithtech/dockle) | container | `dockle` | brew install goodwithtech/r/dockle | `dockle-json` | no |
| [wapiti](https://wapiti-scanner.github.io/) | dast | `wapiti` | pipx install wapiti3 | `wapiti-json` | no |
| [nikto](https://cirt.net/Nikto2) | dast | `nikto` | Install Nikto (Perl) | `nikto-xml` | no |
| [kubescape](https://kubescape.io) | iac, container | `kubescape` | Kubescape release binary | `kubescape-json` | no |
| [kics](https://www.kics.io) | iac | `kics` | KICS release binary | `kics-json` | no |
| [ssh-audit](https://github.com/jtesta/ssh-audit) | dast | `ssh-audit` | `pipx install ssh-audit` | `ssh-audit-json` | no (host target) |
| [tlsx](https://github.com/projectdiscovery/tlsx) | dast | `tlsx` | `go install github.com/projectdiscovery/tlsx/cmd/tlsx@latest` | `tlsx-jsonl` | no (host target) |
| [psalm](https://psalm.dev) | sast | `psalm` | `composer global require vimeo/psalm` | `sarif` (shared) | no |
| [devskim](https://github.com/microsoft/DevSkim) | sast | `devskim` | `dotnet tool install --global Microsoft.CST.DevSkim.CLI` | `sarif` (shared) | no |
| [cppcheck](https://cppcheck.sourceforge.io) | sast | `cppcheck` | `apt install cppcheck` (or a release binary) | `sarif` (shared, code plugin) | no |
| [shellcheck](https://www.shellcheck.net) | sast | `shellcheck` | `apt install shellcheck` (or `brew install shellcheck`) | JSON (`json1`, code plugin) | no |
| [sqlfluff](https://sqlfluff.com) | sast | `sqlfluff` | `pipx install sqlfluff` | JSON (code plugin) | no |
| [gitleaks-git](https://gitleaks.io) | secrets | `gitleaks` | `brew install gitleaks` (or release binary) | `gitleaks-json` | no |
| [kingfisher](https://github.com/mongodb/kingfisher) | secrets | `kingfisher` | release binary | `kingfisher-json` | no |
| [titus](https://github.com/praetorian-inc/titus) | secrets | `titus` | release binary | `titus-json` | no |
| [secretlint](https://github.com/secretlint/secretlint) | secrets | `secretlint` | `pnpm add -g secretlint @secretlint/secretlint-rule-preset-recommend` | `secretlint-json` | no |
| [grant](https://github.com/anchore/grant) | dependencies | `grant` | `brew install anchore/grant/grant` (or a release binary) | `grant-json` | no |
| [pip-audit](https://github.com/pypa/pip-audit) | dependencies | `pip-audit` | `pipx install pip-audit` | `pip-audit-json` | no |
| [cargo-deny](https://github.com/EmbarkStudios/cargo-deny) | dependencies | `cargo-deny` | `cargo install cargo-deny` | `sarif` (shared) | no |
| [govulncheck](https://go.dev/doc/security/vuln/) | dependencies | `govulncheck` | `go install golang.org/x/vuln/cmd/govulncheck@latest` | `sarif` (shared) | no |
| [opengrep](https://opengrep.dev) | sast | `opengrep` | release binary | `sarif` (shared) | no |
| [kube-score](https://github.com/zegl/kube-score) | iac | `kube-score` | release binary | `sarif` (shared, code plugin) | no |
| [tflint](https://github.com/terraform-linters/tflint) | iac | `tflint` | release binary | `sarif` (shared) | no |
| [ansible-lint](https://ansible.readthedocs.io/projects/lint/) | iac | `ansible-lint` | `pipx install ansible-lint` | `sarif` (shared) | no |
| [betterleaks](https://github.com/betterleaks/betterleaks) | secrets | `betterleaks` | release binary | `betterleaks-json` | no |
| [patty](https://github.com/teemow/patty) | secrets | `patty` | release binary | `patty-json` | no |
| [cargo-audit](https://rustsec.org) | dependencies | `cargo-audit` | `cargo install cargo-audit` | `cargo-audit-json` | no |
| [syft](https://github.com/anchore/syft) | dependencies | `syft` | release binary | CycloneDX BOM (code plugin) | no |
| [cdxgen](https://cyclonedx.github.io/cdxgen/) | dependencies | `cdxgen` | `npm install -g @cdxgen/cdxgen` | CycloneDX BOM (code plugin) | no |
| [cyclonedx](https://cyclonedx.org) | dependencies | `cyclonedx` | release binary | validation report (code plugin) | no |
| [katana](https://projectdiscovery.io) | dast | `katana` | `go install github.com/projectdiscovery/katana/cmd/katana@latest` | `katana-jsonl` | no (needs `--allow-active`) |
| [ffuf](https://github.com/ffuf/ffuf) | dast | `ffuf` | `go install github.com/ffuf/ffuf/v2@latest` | `ffuf-jsonl` | no (needs `--allow-active`) |
| [schemathesis](https://schemathesis.readthedocs.io) | dast | `schemathesis` | `pipx install schemathesis` | NDJSON (code plugin) | no (needs `--allow-active`) |
| [naabu](https://projectdiscovery.io) | dast | `naabu` | `go install github.com/projectdiscovery/naabu/v2/cmd/naabu@latest` | `naabu-jsonl` | no (needs `--allow-active`) |
| [checkdmarc](https://domainaware.github.io/checkdmarc/) | dast | `checkdmarc` | `pipx install checkdmarc` | `checkdmarc-json` | no (needs `--allow-active`) |
| [gobuster](https://github.com/OJ/gobuster) | dast | `gobuster` | `go install github.com/OJ/gobuster/v3@latest` | `gobuster-text` | no (needs `--allow-active`) |
| [floss](https://github.com/mandiant/flare-floss) | binary | `floss` | `pipx install flare-floss` | `floss-json` | no |
| [kubeconform](https://github.com/yannh/kubeconform) | iac | `kubeconform` | release binary | `kubeconform-json` | no |
| [conftest](https://www.conftest.dev) | iac | `conftest` | release binary | `conftest-json` | no |
| [yara-x](https://virustotal.github.io/yara-x/) | binary | `yr` | `cargo install --locked yara-x-cli` | `yara-json` | no |
| [guarddog](https://github.com/DataDog/guarddog) | dependencies | `guarddog` | `pipx install guarddog` | `guarddog-json` | no |
| [capa](https://mandiant.github.io/capa/) | binary | `capa` | `pipx install flare-capa` (+ capa-rules via `plugins.args`) | `capa-json` | no |
| [kubera](https://github.com/dmdhrumilmistry/kubera) | secrets | `kubera` | release binary | `sarif` (shared) | no |
| [spotbugs](https://spotbugs.github.io) | sast | `spotbugs` | SpotBugs release + Find Security Bugs jar (needs a JRE) | `sarif` (shared, code plugin) | no |

Adapters whose raw stdout can echo source or secrets carry `"cacheExcluded": true` (bandit,
semgrep, opengrep, njsscan, gosec, devskim, psalm) and are never read from or written to the
incremental cache; their reporting capabilities are unchanged (`sast`).

```mermaid
pie showData
  title Command adapters: default-enabled vs opt-in (45)
  "default-enabled" : 8
  "opt-in" : 37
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

### trivy — dependencies, container, IaC, secrets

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
  T["path target (manifest + lockfile)"] --> ISO["isolated cwd<br/>copied package/lockfile · empty npmrc"]
  ISO --> CMD["pnpm audit --json<br/>pinned public registry · findings exits: 0, 1"]
  CMD --> OUT["JSON advisories"]
  OUT --> P["pnpm-audit-json parser<br/>critical→critical · high→high · moderate→medium · low→low"]
  P --> F["RawFinding<br/>no extra binary needed"]
  F --> N["shared severity scale<br/>CWE → OWASP Top 10:2025"]
  CMD -.-> NET["queries the pinned npm registry"]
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

### checkov — IaC, secrets (opt-in)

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
  G -- "yes" --> CMD["zap-baseline.py -J &lt;evidence&gt;/zap.json -t{target}<br/>exclusive: runs alone · findings exits: 0, 1, 2"]
  CMD --> OUT["JSON report written to the evidence file, not stdout<br/>progress lines tolerated"]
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
The self-contained container image (`docs/container.md`) bundles the pinned container tool set (25 of the 64 plugins) with
pinned versions in `container/versions.json`; `--preset owasp-l1` and `--preset owasp-l2` select
the OWASP ASVS-oriented tool sets (see `docs/owasp-asvs.md`).

The `attack` code plugin is built in and wraps no external tool: it sends an operator-authored
request template (§marker§ payload sets) in an Intruder-style mode behind `--allow-active` (see
`docs/plugins.md`).

### zap-full — DAST (active)

```mermaid
flowchart LR
  T["URL target"] --> G{"--allow-active?"}
  G -- "no" --> X["refused (DAST guard)"]
  G -- "yes" --> CMD["zap-full-scan.py -J &lt;evidence&gt;/zap.json -t&lt;target&gt;<br/>exclusive: runs alone · code-plugin budget is the cap"]
  CMD --> P["zap-json parser<br/>riskcode 3..0 → severity"]
  P --> F["RawFinding (evidence zap-full/zap.json)"]
```

It performs real attacks (active scan), so it is opt-in and needs `--allow-active`;
`scan.codeTimeoutMs` is the only wall-clock bound (the script runs uncapped). Extra ZAP options
travel through `plugins.args`, e.g. `-z "-config database.response.bodysize=67108864"` for
responses larger than ZAP's 16 MiB default. The plugin also points `ZAP_DATA_DIR` at its work
directory and removes it after the run, so ZAP's add-ons and session database do not accumulate
under `$HOME`.

## Pentest non-goals

The suite covers scanners and enumerators that a local framework can drive safely. The following
open-source tools are deliberately **not** adapters; each row gives the reason. "Not a fit" means
the tool is an attack platform, needs hardware, needs live credentials, or is unmaintained - not
that it was untested.

| tool or family | category | reason it is not an adapter |
|---|---|---|
| Metasploit, msfvenom, ysoserial, commix, BeEF | exploitation / payload | active exploitation console and payload generators; exploitation must stay operator-driven |
| Sliver, Mythic, Havoc (archived), Empire (unsupported) | C2 frameworks | their purpose is command-and-control, not assessment |
| hydra (archived), medusa, patator, ncrack (deprecated), kerbrute password modes, spraycharles, TREVORspray | credential attacks | automated guessing/spraying can lock accounts; never a scanner default |
| Responder, NetExec | network attacks / lateral movement | poison the network or execute on hosts; change target state |
| john, hashcat, hashid, hcxtools | offline cracking | consume captured hashes/handshakes, not a live target |
| aircrack-ng, hcxdumptool, kismet, bettercap, wifite, reaver, wifiphisher | wireless | need monitor-mode/injecting radio hardware and transmit |
| Proxmark3, HackRF, GNU Radio, ChipWhisperer, USB Rubber Ducky/BadUSB | hardware / RF / side-channel | require physical hardware and firmware |
| evilginx2, GoPhish, SET | social engineering | server- and human-driven phishing platforms with consent/legal risk |
| frida, objection, drozer | device-runtime mobile | attach to a running app on a device or emulator |
| Prowler, ScoutSuite, Pacu, cloudfox, AzureHound, MicroBurst | live cloud | need cloud credentials (revisit if a credential envelope is added) |
| OpenVAS/GVM, Lynis | server stack / host-local | a Greenbone server stack and a host audit, not CLI finding emitters |
| kube-hunter (dormant), SpiderFoot, recon-ng, assetfinder, waybackurls, hakrawler, fierce | dormant / stale / interactive | unmaintained, interactive-only, or no machine-readable findings |
| searchsploit | deferred | needs a CVE/title input rather than a target |
| testssl.sh, naabu, subfinder, dnsx | deferred | need a `host`/`domain`/`cidr` target kind |
| enum4linux-ng, windapsearch, ldapdomaindump, BloodHound.py, certipy, MobSF | deferred | credentialed tools that wait for the Phase 3 credential guard |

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
- **zap-baseline** is DAST against a live URL; in the container image ZAP is installed locally
  (no Docker daemon; see `docs/container.md`), a host install needs ZAP and the `zaproxy` Python
  package, and network is needed to reach the target (add-ons update on first run). Like every DAST
  plugin it also requires `--allow-active`.

## Network and database notes

- **trivy**, **osv-scanner** and **grype** may download or refresh vulnerability databases; cache
  them for offline operation.
- **semgrep** `--config auto` fetches registry rules (under the Semgrep Rules License; point it at
  local rules if that matters).
- **nuclei**, **zap-baseline**, **zap-full**, **httpx**, **wafw00f**, **dalfox**, **wapiti** and **nikto** need network access to reach a live URL target.
- **pnpm audit** queries the npm registry; the release e2e test uses `--plugin lab` only so it
  stays offline.
- Everything else (`bandit`, `gosec`, `njsscan`, `trufflehog --no-verification`, `checkov`,
  `hadolint`) runs locally on files.
