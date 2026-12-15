# Changelog

All notable changes to OpenScan are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-15

First official release: the all-inclusive OpenScan package.

### Added

- **Complete tool catalogue** — 14 command adapters over open-source security tools: semgrep,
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

### Notes

- Published on npm as `@simonmak-ascent/openscan` (the unscoped `openscan` name belongs to another
  publisher); the installed command is `openscan`.
- OpenScan invokes locally installed binaries and redistributes none of them; see
  `THIRD-PARTY-NOTICES.md`.
- OpenScan maps findings to OWASP Top 10:2025 and is not certified against any standard.
