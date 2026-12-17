# Changelog

All notable changes to OpenScan are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- AI provenance: `promptVersion`/`rubricVersion` in the `ai explain` sidecar (schema v2; v1 files stay readable) and the prompt names both.
- `ai eval`: an offline self-test of the triage harness (gold set, scorer with Cohen's kappa, negative control) plus operator mode against a configured model endpoint, and the `check:ai-eval` script.
- `guarddog` adapter (local-path malicious-package heuristics, unsandboxed explicitly) and the
  `guarddog-json` parser, which drops guarddog's source excerpts and refuses a report whose rules errored.

- Wave 2 batches B to D (part): `betterleaks`, `patty`, `cargo-audit`, `syft`, `cdxgen`, `cyclonedx`,
  `katana`, `ffuf` and `schemathesis` adapters (secrets, dependency audit, SBOM generation/validation,
  bounded URL crawling/discovery and spec-driven API testing), the parser ids `betterleaks-json`,
  `patty-json`, `cargo-audit-json`, `katana-jsonl` and `ffuf-jsonl`, plus the `binary` and `mobile` capability values, a `{pluginDir}`
  argv placeholder, CIDR host values, regular-file path targets, and a bundled-asset pipeline that
  copies `plugins/<id>/assets/` into the package and asserts every file in the tarball.

- Tool-expansion Wave 2, Batch A: `opengrep`, `kube-score`, `tflint`, `ansible-lint`, `kubera` and
  `spotbugs` adapters, all opt-in (Opengrep, TFLint, ansible-lint and Kubera are parsed through the
  shared SARIF parser; kube-score and SpotBugs are code plugins that feed it). `joern` is deferred:
  joern-scan exposes no machine-readable findings output.
- Restored the tool-expansion Wave 1 adapters on top of the pentest expansion: `psalm`, `devskim`,
  `cppcheck`, `shellcheck`, `sqlfluff` (SAST), `gitleaks-git`, `kingfisher`, `titus`, `secretlint`
  (secrets), `grant`, `pip-audit`, `cargo-deny`, `govulncheck` (dependencies), with the parser ids
  `kingfisher-json`, `titus-json`, `secretlint-json`, `grant-json`, `pip-audit-json`.

## [1.0.2] - 2026-12-16

The full tool catalogue container release: npm 1.0.2 and `ghcr.io/simonmak-ascent/openscan:1.0.2` are the same release.

### Added

- Per-plugin extra arguments (`plugins.args`), validated and recorded in the run metadata and trace.
- `zap-full` opt-in active DAST adapter (requires `--allow-active`) sharing the ZAP scan module.
- Partial results from a command that timed out are parsed and reported with the timeout finding.
- `doctor` reports local data age for trivy, grype and nuclei.
- `scan --scope-note/--scope-owner` records the authorisation scope; unconfirmed active DAST is traced.
- `scan.codeTimeoutMs` configures the code-plugin time budget (default 300 s).

### Changed

- Nuclei runs bounded by rate (`-rl 10 -c 10 -ni -timeout 10 -retries 1`) with **no overall time
  cap** (`timeoutMs: 0`; the run still stops on abort); extra template flags come from
  `plugins.args`.
- A command manifest may set `timeoutMs: 0` to disable the time cap for that tool.

## [1.0.1] - 2026-12-15

Patch release: the npm package version now matches the published GHCR container image version.

### Changed

- `@simonmak-ascent/openscan` 1.0.1 and `ghcr.io/simonmak-ascent/openscan:1.0.1` are the same release; the container image adds the full tool catalogue and OWASP ASVS 5.0 L1/L2 support documented under 1.0.0 below.

## [1.0.0] - 2026-12-15

First official release: the all-inclusive OpenScan package.

### Added

- **Complete tool catalogue** — 14 tool adapters (13 command adapters plus the `zap-baseline` code plugin) over open-source security tools: semgrep,
  gitleaks, trivy, osv-scanner, pnpm-audit, nuclei, bandit, gosec, njsscan, trufflehog, grype,
  checkov, hadolint and zap-baseline, plus the `lab` code plugin over `targets/owasp-lab/`.
  Seven new parsers: `bandit-json`, `njsscan-json`, `trufflehog-jsonl`, `grype-json`,
  `checkov-json`, `hadolint-json`, `zap-json` (gosec reuses the shared `sarif` parser).
- **`doctor` command** — `openscan doctor [--json]` reports each plugin's availability, version,
  missing binaries and install hint; it never installs anything.
- **All-inclusive packaging** — `pnpm pack` tarball with `bin: openscan`, a `files` whitelist,
  `src/release/pack-check.ts` contents verification and `docs/tools.md` catalogue.
- **Release end-to-end test** — `pnpm test:e2e` runs the lab target offline through JSON, SARIF
  and PDF, checks trace/run metadata, `trace <runId>`, `doctor` and template validation.
- **MIT `LICENSE`**, `CHANGELOG.md`, `docs/release.md` release checklist, `docs/tools.md`.
- **Tracing** — `trace.jsonl` checkpoints per run, `trace <runId>` CLI view and UI timeline.
- **Deterministic, dependency-free PDF report** — `--format pdf` and `GET /api/runs/:id/report.pdf`.
- **Relevance ordering** — severity → confidence → corroboration → fixable → new-since-baseline.
- **Layman layer** — severity glossary, plain-language overview, `--explain`, guided start.
- **Back-links and value-add** — manifest `links`/`valueAdd`, tool inventory in JSON/SARIF/PDF/UI,
  `--fail-on` CI exit codes, single schema mapped to OWASP Top 10:2025.

### Security

- Loopback read-only web UI with `x-openscan-request: 1`, CSP and nosniff.
- Runner: argv arrays only, env allowlist, output caps, process-group kill, symlink-escape
  preflight, JSON depth cap, single-pass placeholder substitution, 0600 evidence via
  `O_EXCL`/`O_NOFOLLOW`, secret redaction in findings, code-plugin timeout/abort handling.

- **Self-contained container image** — `Dockerfile` bundling OpenScan 1.0.0 with all 14 tool
  adapters (13 command adapters plus the `zap-baseline` code plugin: semgrep, bandit, njsscan,
  gosec, gitleaks, trufflehog, trivy, osv-scanner, pnpm-audit, grype, checkov, hadolint,
  nuclei + templates, ZAP 2.17.1), pinned in
  `container/versions.json`, checked by `scripts/check-versions.mjs` (`pnpm run check:versions`)
  and exercised by `scripts/container-smoke.sh` (`pnpm run test:container`).
- **OWASP ASVS 5.0.0 Level 1/2 coverage** — vendored ASVS 5.0.0 requirement CSV, derived CWE
  crosswalk, `asvs` finding tags, conservative L1/L2 coverage in JSON/PDF, SARIF taxonomies and
  the `--preset owasp-l1` / `--preset owasp-l2` CLI presets; documented in `docs/owasp-asvs.md`.
- **Threat model** — `docs/threat-model.md` with NIST SSDF (SP 800-218) mapping.

### Notes

- Published on npm as `@simonmak-ascent/openscan` (the unscoped `openscan` name belongs to another
  publisher); the installed command is `openscan`.
- The npm package bundles no tool binaries; the container image includes the listed tools under
  their own licences and documents their versions in `container/versions.json` and
  `docs/container.md`.
- OpenScan invokes locally installed binaries and redistributes none of them; see
  `THIRD-PARTY-NOTICES.md`.
- OpenScan maps findings to OWASP Top 10:2025 and is not certified against any standard.
