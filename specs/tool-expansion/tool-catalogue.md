# OpenScan tool catalogue — 76 open-source candidates that fill the identified gaps

**Depth: cross-cutting.** Companion to `specs/tool-expansion/gap-analysis.md`. Every row was gathered
by one of seven domain researchers (2026-12-16) from primary repository/README/release/LICENSE pages.
`W1`/`W2`/`W3` are the shortlist waves defined in `specs/tool-expansion/shortlist.md`.
Anything that could not be opened at field level is marked `unverified` and must be checked before
it is stated as fact or shipped.

Columns: **#** · tool · SPDX licence · latest release (date) · machine-readable output · adapter
fit · wave · gap closed.

## SAST and language-specific static analysis (1-13)

| # | tool | licence | latest release | output | fit | wave | gap closed |
|---|---|---|---|---|---|---|---|
| 1 | Opengrep (github.com/opengrep/opengrep) | LGPL-2.1 | v2.1.0 (2026-11-25) | SARIF 2.1.0 / JSON | command+parser (shared `sarif`) | W2 | cross-file taint; C#/Kotlin/Ruby/PHP/Shell via one engine (duplicate-of-semgrep decision) |
| 2 | Joern / `joern-scan` (github.com/joernio/joern) | Apache-2.0 | v4.0.712 (2026-12-16) | JSON/CSV (SARIF via converter) | code plugin (JDK 21 runtime prerequisite) | W2 | interprocedural taint C/C++, Java/Kotlin, JS/TS, Python, PHP |
| 3 | SpotBugs + Find Security Bugs | LGPL-2.1 + LGPL-3.0 | FSB 1.14.0 (2025-06-17); SpotBugs 4.10.5 (2026-10-12) | SARIF 2.1.0 | command+parser (shared `sarif`) | W2 | Java/Kotlin/Groovy/Scala injection, crypto, deserialization (needs bytecode) |
| 4 | Psalm (github.com/vimeo/psalm) | MIT | 7.42.0 (2026-12-16) | SARIF / JSON | command+parser (shared `sarif`) | W1 | PHP taint: XSS, SQLi, shell, path traversal, unserialize, SSRF |
| 5 | Cppcheck (github.com/danmar/cppcheck) | GPL-3.0-or-later | 2.23.0 (2026-12-11) | SARIF (on stderr) / XML | code plugin | W1 | C/C++ memory, UB, dangerous-API defects (GPL flag; no CWE) |
| 6 | DevSkim (github.com/microsoft/DevSkim) | MIT | v1.0.103 (2026-11-13) | SARIF / JSON | command+parser (shared `sarif`) | W1 | banned-API / weak-crypto across C#, C/C++, Java, JS/TS, Go, Python, Ruby, PHP, Shell |
| 7 | ShellCheck (github.com/koalaman/shellcheck) | GPL-3.0-or-later | v0.12.0 (2026-12-03) | `json1` / checkstyle | code plugin | W1 | shell quoting, injection, eval, robustness (GPL flag) |
| 8 | SQLFluff (github.com/sqlfluff/sqlfluff) | MIT | 4.6.0 (2026-12-03) | JSON | code plugin | W1 | SQL dialect-aware anti-pattern rules (needs dialect flag) |
| 9 | Flawfinder (github.com/flawfinder/flawfinder) | GPL-2.0 `unverified` | no GH releases (commit 2026-05) | text/CSV/SARIF | weak | W3 | C/C++ dangerous APIs — superseded by 5 + semgrep |
| 10 | Sighthound (github.com/Corgea/Sighthound) | MIT | 1.0 (2026-07-09) | JSON/SARIF | weak | W3 | cross-language taint — young, no C/C++, SQL unparsed |
| 11 | OpenTaint (github.com/seqra/opentaint) | Apache-2.0 core / MIT CLI | v0.6.0 (2026-09-04) `unverified` | JSON/SARIF | weak | W3 | interprocedural taint — young, AI-coupled rule authoring |
| 12 | UAST-Grep (github.com/Variably-Constant/UAST-Grep) | MIT | `unverified` | SARIF 2.1.0 | weak | W3 | multi-language built-in rule pack — 1 star, unproven |
| 13 | Nyx (github.com/getnyx/nyx) | GPL-3.0-or-later | v0.9.0 (2026-12-02) | JSON/SARIF | weak | W3 | cross-file taint — GPL + pre-1.0 |

## Secrets and repository history (14-23)

| # | tool | licence | latest release | output | fit | wave | gap closed |
|---|---|---|---|---|---|---|---|
| 14 | gitleaks `git` mode — new adapter on the existing binary | MIT | v8.30.1 (2026-03-21) | JSON (existing `gitleaks-json` parser) | command+parser, new manifest | W1 | git-history, archives, staged-diff |
| 15 | Betterleaks (github.com/betterleaks/betterleaks) | MIT | v2.0.2 (2026-12-15); v1.10.1 (2026-11-12) | JSON/JSONL (v1 also SARIF+baseline) | command+parser — pin v1.x | W2 | git-history, opt-in validation, rule breadth |
| 16 | Kingfisher (github.com/mongodb/kingfisher) | Apache-2.0 | v2.22.0 (2026-12-08) | JSON / SARIF | command+parser (--no-validate) | W1 | validation, archives, images, git-history |
| 17 | Titus (github.com/praetorian-inc/titus) | Apache-2.0 | v1.3.1 (2026-12-03) | JSON / SARIF | command+parser (--no-validate) | W1 | git-history + archive/binary extraction + opt-in validation |
| 18 | Kubera (github.com/dmdhrumilmistry/kubera) | MIT | v0.3.0 (2026-11) | SARIF / JSON | command+parser | W2 | git-history, images, conversations |
| 19 | secretlint (github.com/secretlint/secretlint) | MIT | v14.1.0 (2026-11-22) | JSON / SARIF formatter | command+parser | W1 | IaC/config credential lint, pre-commit |
| 20 | patty (github.com/teemow/patty) | MIT | v0.20.9 (2026-12-15) | JSON | command+parser | W2 | repo metadata, PR refs, issues, force-pushed commits |
| 21 | leaktk (github.com/leaktk/leaktk) | MIT | v0.3.13 (2026-10-20) | JSONL | weak | W3 | git/fs scan — pre-1.0 API |
| 22 | git-pkgs/secrets | MIT | `unverified` (pushed 2026-12-11) | JSON/SARIF | weak | W3 | git-history — 4 stars, unverified |
| 23 | go-public (github.com/b0yko/go-public) | Apache-2.0 | `unverified` | report | weak | W3 | repo metadata, unreachable blobs — 0 stars |

## Supply chain and dependencies (24-37)

| # | tool | licence | latest release | output | fit | wave | gap closed |
|---|---|---|---|---|---|---|---|
| 24 | syft (github.com/anchore/syft) | Apache-2.0 | v1.57.2 (2026-11-16) | CycloneDX/SPDX JSON | code plugin (BOM artefact contract decision) | W2 | SBOM generation |
| 25 | grant (github.com/anchore/grant) | Apache-2.0 | v0.8.0 (2026-11-16) | JSON | command+parser | W1 | licence allow/deny policy |
| 26 | guarddog (github.com/DataDog/guarddog) | Apache-2.0 | no GH release (commit 2026-01-15) | SARIF / JSON | command+parser, opt-in (network) | W2 | malicious/typosquat heuristics (PyPI/npm/Go/RubyGems) |
| 27 | pip-audit (github.com/pypa/pip-audit) | Apache-2.0 | v2.10.1 (2026-06-10) | JSON / CycloneDX | command+parser | W1 | Python dependency audit |
| 28 | cargo-audit (github.com/rustsec/rustsec) | Apache-2.0 OR MIT | crate 0.24.0 (tag 2026-12-04) | JSON | command+parser | W2 | Rust advisory audit |
| 29 | cargo-deny (github.com/EmbarkStudios/cargo-deny) | Apache-2.0 OR MIT | 0.22.3 (2026-12-03) | SARIF | command+parser (shared `sarif`) | W1 | Rust advisories + licences + bans + sources, --offline |
| 30 | govulncheck (github.com/golang/vuln) | BSD-3-Clause | v1.1.4 (2025-01-13) | SARIF / JSON | command+parser (shared `sarif`) | W1 | Go audit with call-graph reachability |
| 31 | cyclonedx-cli (github.com/CycloneDX/cyclonedx-cli) | Apache-2.0 | v0.33.1 (2026-07-23) | JSON | command+parser | W2 | SBOM validate / convert / diff |
| 32 | owasp-dep-scan (github.com/owasp-dep-scan/dep-scan) | MIT | v6.3.2 (2026-11-12) | JSON (--offline) | command+parser | W2 | combined supply-chain scan (heavy transitive deps) |
| 33 | capslock (github.com/google/capslock) | BSD-style `unverified` | no release (commit 2026-11-17) | JSON | weak | W3 | Go capability analysis — triage signal, not a finding |
| 34 | microsoft/component-detection | MIT | v9.1.2 (2026-12-15) | graph JSON / SPDX / CycloneDX | weak (.NET SDK) | W3 | polyglot detection |
| 35 | lockfile-lint (github.com/lirantal/lockfile-lint) | Apache-2.0 | v5.1.1 (2026-11-25) | text (JSON `unverified`) | weak (no pnpm) | W3 | lockfile host/HTTPS validation |
| 36 | cdxgen (github.com/CycloneDX/cdxgen) | Apache-2.0 | v13.10.1 (2026-12-16) | CycloneDX | command+parser / code plugin | W2 | SBOM generation (heavy; overlaps 24) |
| 37 | cosign (github.com/sigstore/cosign) | Apache-2.0 | v3.1.6 (2026-11-25) | JSON + exit code | code plugin / new image target | W2 | signature and attestation verification (SLSA) |

## Containers, Kubernetes, cloud and IaC (38-47)

| # | tool | licence | latest release | output | fit | wave | gap closed |
|---|---|---|---|---|---|---|---|
| 38 | kube-linter (github.com/stackrox/kube-linter) | Apache-2.0 | v0.8.3 (2026-03-10) | JSON / SARIF | command+parser | W3 (CVE-2026-33186 `unverified` — verify fixed release before adoption) | K8s manifest policy, Helm + Kustomize rendering |
| 39 | kubeconform (github.com/yannh/kubeconform) | Apache-2.0 | v0.8.0 (2026-06-04) | JSON / SARIF | command+parser (bundled local schema dir to stay offline) | W2 | K8s schema / API validation |
| 40 | kube-score (github.com/zegl/kube-score) | MIT | v1.20.0 (2025-04-28) | JSON / SARIF | command+parser / code plugin (stdin for Helm/Kustomize) | W2 | K8s security + reliability scoring |
| 41 | tflint (github.com/terraform-linters/tflint) | MPL-2.0 + BUSL-1.1 component | v0.66.0 (2026-11-08) | JSON / SARIF | command+parser (--init needs network; BUSL-1.1 component) | W2 | Terraform linting |
| 42 | conftest (github.com/open-policy-agent/conftest) | Apache-2.0 | v0.71.1 (2026-10-06) | JSON / SARIF | command+parser (needs bundled policy dir) | W2 | Rego policy-as-code over YAML/HCL/JSON |
| 43 | kics (github.com/Checkmarx/kics) | Apache-2.0 | v2.2.3 (2026-12-04) | JSON / SARIF | command+parser (--disable-full-descriptions) | W2 | IaC breadth: Ansible, ARM, CDK, Pulumi, Compose, Helm, Bicep (overlaps checkov/trivy) |
| 44 | ansible-lint (github.com/ansible/ansible-lint) | GPL-3.0-or-later | v26.11.1 (2026-11-25) | SARIF | command+parser (--offline, opt-in) | W2 | Ansible playbook/role lint |
| 45 | tflint-ruleset-aws | MPL-2.0 `unverified` | `unverified` | via tflint JSON | companion plugin | W3 | AWS provider-aware Terraform |
| 46 | tflint-ruleset-azurerm | MPL-2.0 `unverified` | `unverified` | via tflint JSON | companion plugin | W3 | Azure provider-aware Terraform |
| 47 | tflint-ruleset-google | MPL-2.0 `unverified` | `unverified` | via tflint JSON | companion plugin | W3 | GCP provider-aware Terraform |

## DAST, web and API security (48-54)

| # | tool | licence | latest release | output | fit | wave | gap closed |
|---|---|---|---|---|---|---|---|
| 48 | katana (github.com/projectdiscovery/katana) | MIT | v1.9.0 (2026-12-02) | JSONL | parser (crawl/endpoint primitive, not findings) | W2 (URL, passive default) | JS/headless crawl, endpoint inventory |
| 49 | httpx (github.com/projectdiscovery/httpx) | MIT | v1.13.1 (2026-12-07) | JSONL | command+parser | W2 (URL, passive) | status/title/tech fingerprint |
| 50 | schemathesis (github.com/schemathesis/schemathesis) | MIT | v4.36.2 (2026-12-16) | JUnit / NDJSON | code plugin | W2 (active, `--allow-active`, examples phase) | OpenAPI/GraphQL spec-driven testing |
| 51 | ffuf (github.com/ffuf/ffuf) | MIT | v2.3.0 (2026-09-09) | JSON | command+parser (needs bundled wordlist) | W2 (active) | parameter/directory discovery |
| 52 | gobuster (github.com/OJ/gobuster) | Apache-2.0 | v3.8.2 (2025-09-04) | JSON (`--format json`) | command+parser (needs wordlist) | W2 (active) | directory/artifact discovery |
| 53 | wafw00f (github.com/EnableSecurity/wafw00f) | BSD-3-Clause | v2.4.2 (2026-01-26) | JSON | command+parser | W2 (mixed traffic) | WAF fingerprint |
| 54 | nikto (github.com/sullo/nikto) | GPL-3.0-only | 2.6.1 (2026-07-31) | JSON | command+parser | W2 (GPL + restricted DB licence, active) | server misconfiguration / default files |

## Network, host, OS hardening and TLS (55-68)

| # | tool | licence | latest release | output | fit | wave | gap closed |
|---|---|---|---|---|---|---|---|
| 55 | testssl.sh (github.com/testssl/testssl.sh) | GPL-2.0 | v3.2.5 (2026-11-04) | JSON | command+parser | W2 (host:port, active) | TLS/cipher/certificate grading |
| 56 | ssh-audit (github.com/jtesta/ssh-audit) | MIT | v3.9.0 (2026-07-04) | JSON (`-j`) | command+parser | W2 (host:port; never --dheat) | SSH server config/KEX audit |
| 57 | humble (github.com/rfc-st/humble) | MIT | 1.70 (2026-12-06) | JSON / CSV | command+parser | W2 (URL, passive GET) | HTTP security headers / CSP |
| 58 | mdn-http-observatory (github.com/mdn/mdn-http-observatory) | MPL-2.0 | v1.7.2 (2026-10-26) | JSON | command+parser (Node bin) | W2 (URL, passive) | header grade/score |
| 59 | sslyze (github.com/nabla-c0d3/sslyze) | AGPL-3.0 | `unverified` (README 6.1.0) | JSON | command+parser, opt-in | W3 (AGPL flag) | TLS incl. StartTLS |
| 60 | naabu (github.com/projectdiscovery/naabu) | MIT | v2.8.0 (2026-12-02) | JSONL | command+parser (new host target) | W2 (host/CIDR, root for SYN) | port discovery |
| 61 | lynis (github.com/CISOfy/lynis) | GPL-3.0 | 3.1.7 (2026-06-25) | report file / timeline | code plugin | W2 (local host target) | host hardening audit |
| 62 | OpenSCAP / oscap (github.com/OpenSCAP/openscap) | LGPL-2.1 | 1.4.6 (2026-10-22) | XML / ARF | command+parser (XML) | W2 (host/image target; content separate) | CIS/STIG benchmark evaluation |
| 63 | sshlint (github.com/rfc1180/sshlint) | MIT | v0.1.0 (2026-12-08) | JSON | command+parser (path target fits) | W3 (very new; 0 stars) | `sshd_config` static lint |
| 64 | sshd config linters: sshd-audit / sshd-lint / sshdguard | MIT `unverified` | sshd-lint v1.5.2 (2026-10-02); others 2026-11 | JSON; sshdguard SARIF | command+parser | W3 (immature) | `sshd_config` lint alternatives |
| 65 | iptables-analyzer (github.com/c0m4r/iptables-analyzer) | AGPL-3.0 (metadata; README says GPLv3 — conflict) | 0.8.0 (2026-11-26) | JSON | command+parser (path: saved rules file) | W2 (AGPL flag) | firewall rule analysis |
| 66 | checkdmarc (github.com/domainaware/checkdmarc) | Apache-2.0 | 6.0.4 (2026-10-13) | JSON / CSV | command+parser (new domain target) | W2 | SPF/DKIM/DMARC/DNS posture |
| 67 | seclens (github.com/42Sec-Pte-Ltd/seclens) | Apache-2.0 | no release (created 2026-07) | JSON / JSONL | command+parser | W3 (1 star, new) | email/DNS posture |
| 68 | rustscan (github.com/rustscan/rustscan) | `unverified` | 2.4.1 (2025-02-23) | delegates to nmap XML | weak | W3 | port scan speed (secondary to 60) |

## Mobile, binary/malware and firmware (69-76)

| # | tool | licence | latest release | output | fit | wave | gap closed |
|---|---|---|---|---|---|---|---|
| 69 | MobSF (github.com/MobSF/Mobile-Security-Framework-MobSF) | `unverified` | v4.7.1 (2026-12-07) | REST JSON | code plugin (static mode only) | W3 | APK/IPA static analysis |
| 70 | quark-engine (github.com/quark-engine/quark-engine) | GPL-3.0 | v26.12.1 (2026-12-02) | JSON (`-j`) | command+parser | W2 (GPL flag) | Android APK taint/malware behaviour rules |
| 71 | yara (github.com/VirusTotal/yara) | BSD-3-Clause | v4.6.0 (2026-10-27) | JSON | command+parser | W2 | YARA rule scanning |
| 72 | yara-x (github.com/VirusTotal/yara-x) | BSD-3-Clause `unverified` (yara-x) | v1.25.0 (2026-11-26) | JSON (`--output-format json`) | command+parser | W3 | YARA rule scanning, native JSON |
| 73 | capa (github.com/mandiant/capa) | Apache-2.0 | v10.0.0 (2026-10-16) | JSON (`-j`) | command+parser | W2 | binary capability classification |
| 74 | FLOSS (github.com/mandiant/flare-floss) | Apache-2.0 | v3.2.0 (2026-10-16) | JSON (`-j`) | command+parser (redact strings) | W2 | obfuscated string/indicator extraction |
| 75 | binwalk (github.com/ReFirmLabs/binwalk) | MIT `unverified` | v3.1.0 (2024-10-31) | JSON (v3) | command+parser | W3 (stale ~2y) | firmware signature/filesystem extraction |
| 76 | ipsw (github.com/blacktop/ipsw) | `unverified` | v3.1.763 (2026-12-16) `unverified` | JSON | code plugin (large) | W3 (macOS-oriented) | iOS IPA/IPSW analysis |

## Rejected / excluded after review (40)

Not part of the 76. Each failed a hard criterion: non-OSI or non-OSS licence, abandoned/archived,
no machine-readable output, needs a live cluster/cloud account, a GUI/server platform, or fails the
local-execution safety model.

| # | tool | reason |
|---|---|---|
| X1 | Brakeman | Brakeman Public Use License — non-OSI; commercial distribution needs a paid licence |
| X2 | CodeQL CLI | GitHub CodeQL Terms, not open source; paid for private code |
| X3 | Bearer CLI | Elastic-2.0 source-available; interprocedural analysis is the paid tier |
| X4 | WPScan | WPScan Public Source License (non-free) + WPScan API token required for vuln data |
| X5 | docker scout | Docker Subscription Service Agreement (not OSS); registry account |
| X6 | Nipper | closed-source commercial |
| X7 | nmap | NPSL (non-OSI); XML output only |
| X8 | Socket CLI / `sfw` | Socket account/API key required; install-time wrapper |
| X9 | Semgrep CE/Pro | already wrapped; CE intraprocedural, Pro commercial |
| X10 | Security Code Scan | EOL — no release since 5.6.7 (2022) |
| X11 | Horusec | abandoned (2022 release, last commit 2023) |
| X12 | detect-secrets | dormant since 2024-05; baseline stores raw secret values |
| X13 | git-secrets | no release since 2019; hook-only; no machine-readable output |
| X14 | Nosey Parker | archived 2026-04-24, superseded by Titus (17) |
| X15 | Talisman | last release 2025-05; hook-oriented |
| X16 | ripsecrets | text-only output; last release 2025-05 |
| X17 | scancode-toolkit | full source scan is minutes-long and drags a large Python dependency tree (code plugins default 300 s, command adapters 120 s) |
| X18 | LicenseFinder | no JSON output; stale (2024-05) |
| X19 | bomber | stale (2024-09); overlaps grype `sbom:` |
| X20 | tfsec | folded into Trivy (already wrapped) |
| X21 | terrascan | archived 2025-11-20 |
| X22 | container-structure-test | needs Docker image/tar; maintenance mode |
| X23 | kubescape | live cluster / kubeconfig required |
| X24 | kubeaudit | live cluster |
| X25 | Gatekeeper | live cluster admission controller |
| X26 | Kyverno | live cluster policy engine |
| X27 | ASan/UBSan | compiler runtime, not a standalone tool |
| X28 | AFL++ | AGPL-3.0; executes untrusted code; long-running vs 300 s budget |
| X29 | oss-fuzz | infrastructure (Docker/cluster), not a CLI scanner |
| X30 | DefectDojo | Django server platform |
| X31 | FACT_core | Docker Compose server platform |
| X32 | secureCodeBox | Kubernetes operator |
| X33 | Ghidra | headless needs custom scripts; no native JSON |
| X34 | vulture | dead-code finder, not a security finding; text-only |
| X35 | BFAC | abandoned (2017) |
| X36 | changedetection.io | GUI monitoring service, not a scanner |
| X37 | kiterunner | AGPL-3.0; last release 2021 |
| X38 | sqlmap | GPL-3.0; exploitation-grade/write risk; no native JSON results flag |
| X39 | ciscoconfparse2 | library; predecessor EOL; no scanner CLI |
| X40 | mozilla observatory-cli | archived; superseded by mdn-http-observatory (58) |

**Unverified flags to check before shipping an adapter** (from the briefs): SPDX/field-level shape
for rows 9, 11, 12, 22, 23, 33, 35, 45-47, 59, 64, 68, 69, 72, 75, 76; exact JSON payload shape of
`grant check`, `cargo-audit --json`, `capslock` output flag, `lockfile-lint` JSON; `kubeconform
-skip-schema-fetch` flag spelling; `kube-linter` JSON schema fields; `trivy config` with a vendored
checks bundle offline; MobSF licence text (LICENSE file was not fetched). The commit dates of rows
76 (v3.1.763) and 26 (guarddog) are as the researcher reported them.
