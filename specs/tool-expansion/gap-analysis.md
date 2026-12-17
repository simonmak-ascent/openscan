# OpenScan tool-gap analysis

**Depth: cross-cutting.** Discovery on what OpenScan 1.0.2 wraps today, where the coverage stops, and
the structural limits any new adapter must work within. Research input: seven parallel domain
briefs (SAST; secrets & history; supply chain; container/K8s/cloud/IaC; DAST/API; network/host/TLS;
mobile/binary/fuzzing/compliance) gathered 2026-12-16. Companion artefacts:
`specs/tool-expansion/tool-catalogue.md` (76 candidate tools) and `specs/tool-expansion/shortlist.md`
(reviewed shortlist and integration waves).

## 1. What OpenScan runs today (evidence)

- 15 tool adapters plus the `lab` demo, across six capability values
  (`src/core/plugin.ts:4`): `sast`, `secrets`, `dependencies`, `container`, `iac`, `dast`, plus `lab`.
- Default-enabled set (`openscan.config.json:4`): semgrep, gitleaks, trivy, osv-scanner, pnpm-audit,
  nuclei, bandit, njsscan. Opt-in: gosec, trufflehog, grype, checkov, hadolint, zap-baseline,
  zap-full (`docs/tools.md:16-33`).
- Targets were a path or a URL only when this analysis was written (`src/core/plugin.ts:14` now also has `host`).
- Presets `owasp-l1` / `owasp-l2` select subsets of the same adapters (`src/core/presets.ts:6-23`).
- Runner contract: argv array with no shell, env allowlist, stdout 10 MiB / stderr 1 MiB caps,
  process-group timeout, code plugins default 300 s; a missing binary yields one
  `plugin-unavailable` finding and never spawns (`src/core/runner.ts:4-5,362-372`).
- DAST tools are gated by `--allow-active` (and `--allow-remote` for non-loopback URLs); secrets
  are redacted in findings (gitleaks runs `--redact`, `plugins/gitleaks/plugin.json:33`).

## 2. Structural constraints every candidate must meet

1. **Capability vocabulary is closed.** No value exists for network, host, TLS, binary, mobile, API
   spec, fuzzing or policy — anything outside the six needs a deliberate enum extension.
2. **Target kinds are `path` and `url` only.** Host/CIDR/domain/image/spec-file/single-config-file
   targets (TLS grading, port scan, DMARC, APK, `sshd_config` outside a project dir) need a model
   decision.
3. **No shell, no install, no new npm dependency.** Every adapter is an argv list plus a parser id
   or an in-process TypeScript code plugin; zod stays the only runtime dependency.
4. **Machine-readable output is a hard requirement.** A tool with text-only or XML-only output needs
   a parser written and tested, or is rejected.
5. **Licence visibility.** The package is MIT; AGPL/GPL/non-OSI tools are flagged and stay opt-in
   (the trufflehog precedent, `docs/tools.md:268-269`).
6. **Safety model.** Tools that send attack traffic, execute untrusted code, or reach a remote host
   sit behind `--allow-active` / `--allow-remote`; anything needing a live cluster, cloud account
   or interactive session does not fit the local-first default.

## 3. Gaps by domain

### 3.1 SAST and language-specific static analysis
Existing: semgrep (generic patterns), bandit (Python), njsscan (Node), gosec (Go, opt-in).
Missing:
- Java/JVM/Android/Kotlin taint and injection (SQLi, XSS, XXE, SSRF, weak crypto, deserialization).
- PHP taint analysis (XSS/SQLi/shell/path traversal/unserialize).
- C/C++ defect classes (buffer over/underflow, uninitialised use, dangerous APIs).
- Ruby on Rails, C#/.NET, shell-script and SQL anti-pattern analysis.
- Inter-procedural/cross-file taint — semgrep CE is intraprocedural; no dataflow engine at all.

### 3.2 Secrets and repository history
Existing: gitleaks (--no-git, working tree only), trufflehog (opt-in, `--no-verification`).
Missing:
- **Git-history scanning** — committed-then-deleted secrets are invisible today.
- Secret verification (opt-in, network) and entropy-only detection.
- IaC/config credential linting beyond trivy's secret scanner; pre-commit/staged-diff mode.
- Scanning inside archives/binaries and decoded (base64/hex) content.
- Repository metadata (commit messages, tags, PR/issue history).

### 3.3 Supply chain and dependencies
Existing: osv-scanner, pnpm-audit, trivy, grype (opt-in).
Missing:
- SBOM generation (CycloneDX/SPDX), SBOM validation, and SBOM-as-input vulnerability matching.
- Malicious/typosquat package heuristics.
- Ecosystem audits beyond npm: pip-audit, govulncheck (with call-graph reachability), cargo-audit.
- Lockfile integrity (allowed hosts, HTTPS, hashes) and licence compliance/grant policy.
- Release provenance and signature/attestation verification (cosign/Sigstore, SLSA).

### 3.4 Containers, Kubernetes, cloud and IaC
Existing: trivy (misconfig+secret), checkov (broad IaC pack), hadolint (root Dockerfile), grype.
Missing:
- Dedicated Kubernetes-manifest policy linting with per-check ids and remediation.
- Helm chart rendering and Kustomize overlay analysis.
- Kubernetes schema/API validation (deprecated/removed APIs, unknown fields).
- Terraform linting (invalid instance types, deprecated syntax, unused declarations).
- Policy-as-code (Rego) of OpenScan's own; Compose-file analysis; OCI image-config grading.
- Cloud-posture engines are partly covered by checkov/trivy rule packs — the gap is a second
  opinion, not the capability; live-cluster tools (kubescape, kubeaudit, gatekeeper, kyverno) are
  excluded by the local-only model.

### 3.5 DAST, web and API security
Existing: nuclei (templates, gated), zap-baseline (passive), zap-full (active) — all require
`--allow-active`.
Missing:
- OpenAPI/Swagger and GraphQL spec-driven testing.
- Headless/JS-rendered crawling and endpoint inventory (SPA discovery).
- HTTP security-configuration grading: headers (CSP, HSTS, X-Content-Type-Options,
  Permissions-Policy), cookie attributes, TLS.
- Parameter/directory discovery (wordlist-driven), CMS-specific checks, WAF fingerprinting.
- Authentication/session testing.

### 3.6 Networks, hosts, OS hardening and TLS
Existing: none — OpenScan has no network capability at all.
Missing:
- Port/service discovery, TLS/SSL configuration grading, HTTP transport grading, SSH server and
  `sshd_config` auditing, host hardening/CIS benchmarks, DNS/email security
  (SPF/DKIM/DMARC/MTA-STS/DNSSEC), firewall rule analysis.
- A host/CIDR/domain target model with rate limits and an allowlist, distinct from URL DAST.

### 3.7 Mobile, binary/malware/firmware, fuzzing, compliance meta
Existing: none.
Missing:
- Android/iOS static analysis (APK/IPA), YARA rule scanning, binary capability classification,
  obfuscated string extraction, ELF/PE analysis, firmware extraction.
- Fuzzing harnesses and sanitizer runs — **no open-source candidate fits**: they execute untrusted
  code, run long, and emit crash artefacts rather than a JSON report (AFL++, oss-fuzz, ASan all
  rejected; see catalogue §Rejected).
- Standards meta-tooling: no external CIS/NIST SSDF/SLSA mapping or SARIF merge lane; ASVS coverage
  is OpenScan's own vendored data only (`docs/owasp-asvs.md`).

## 4. Cross-cutting structural gaps

- **Capability enum extension** needed for: `network`/`host` (TLS, ports, SSH, hardening),
  `binary`/`malware` (YARA, capa, FLOSS), `mobile` (APK/IPA), and possibly `sbom`/`api`.
- **Target-kind extension** needed for: host:port or hostname, CIDR, domain, image reference,
  single config file (`sshd_config`), OpenAPI spec file/URL.
- **No SBOM artefact**: OpenScan consumes tool findings but never emits or validates a BOM.
- **No git-history scan path**: every secrets adapter runs on the working tree.
- **Parser reuse is the cheap path**: a shared `sarif` parser (`src/core/parsers/sarif.ts`) already
  exists, so any candidate emitting SARIF 2.1.0 costs one manifest and one test, not a parser.

## 5. Gaps with no viable open-source filler found

- Fuzzing/sanitizer harnesses under the 300 s code-plugin budget and no-execution default.
- Live-cluster Kubernetes enforcement (needs kubeconfig/credentials).
- Deeper iOS analysis beyond IPA metadata (ipsw is large, macOS-oriented, licence unverified).
- Full dataflow taint for C# without a paid tier (DevSkim is pattern-based, not dataflow).
- Interprocedural taint is only partly filled (Joern); no permissive commercial-grade option.

## 6. Method and limits

- Seven parallel `researcher` briefs, one per domain, each told to verify repo URL, SPDX licence,
  release date and machine-readable invocation from primary pages and to mark anything unverifiable.
- GitHub REST API rate limits forced some briefs to fall back to raw file fetches; entries whose
  licence/release/output flag could not be opened are marked `unverified` in
  `specs/tool-expansion/tool-catalogue.md` and must not be stated as fact until checked.
- Tiers and the final shortlist (including licence and safety review) are in
  `specs/tool-expansion/shortlist.md`.
