# Changelog

All notable changes to OpenScan are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Request attack engine (`--attack-spec <file>`): the built-in `attack` code plugin sends an operator-authored request template (§marker§ payload sets) in sniper, battering-ram, pitchfork or cluster-bomb mode at a bounded concurrency and rate, evaluates match/filter predicates and reports `attack-hit` findings backed by an `attack/attack-results.json` evidence record; payloads may carry secret references behind `--allow-credentialed`, the template origin must equal the target origin, and the flag is forwarded by `report` and `retest`.
- Authorization replay (Autorize equivalent): an optional `authz` block in the attack spec (`headers`, `lengthTolerancePercent`) sends the privileged baseline and, on a hit, replays the same request with low-privilege header overrides and reports `authz-bypass` findings with an `attack/authz-results.json` evidence record (header names and actions only); `authz.headers` references need `--allow-credentialed`.
- Replay and compare (`replay` command, Repeater/Comparer equivalent): `replay send <request-file>` resends a saved raw HTTP request (optional strict JSON edit file, secret references resolved into the wire request after consent; `--allow-remote` off loopback; `--authorization` checked on the resolved URL), records the exchange at `.openscan/replays/<id>/replay.json` (0600, newest 100 kept, resolved references never stored), and `replay diff <replayA> <replayB>` compares status, headers and a bounded body line diff in text or `--json`.
- Declarative login sequence (`replay send --login <file>`): a strict `schemaVersion: 1` descriptor of 1–20 HTTP steps (request, `expect` predicate, `extract` variables) runs before the target request, with `{{var}}` placeholders and `{env:}`/`{file:}` references rendered in one single pass (never rescanned), an in-memory RFC 6265-lite cookie jar (host-only/Domain, path, Secure, Max-Age/Expires, caps) feeding every step and the target, optional one-shot re-login on `revalidateOn` statuses, credentialed consent (`--allow-credentialed`) and per-request `--allow-remote`/`--authorization` checks after substitution; the replay record keeps the unresolved request and gains an optional names-only `login` summary (step count, sorted cookie and variable names, re-authenticated).
- TOTP login steps: a login step may carry a strict `totp` block (`name`, one `{env:}`/`{file:}` `secret`, `digits` 6–8, `period` 1–300 s, `algorithm` sha1/sha256/sha512); the RFC 6238 code is derived immediately before the step using the session clock (re-derived on a `revalidateOn` re-login) and is usable in that step, later steps and the target, with the secret and code kept out of errors, the record and the names-only summary.
- SARIF `baselineState` (`new`/`unchanged`, emitted only when a baseline run exists) and `suppressions` on results for findings suppressed by `triage.suppress`; `report --targets --format sarif` keeps only the suppressed count.
- `--version` / `-V` prints the OpenScan version and exits 0, so `install.sh` reports the installed version instead of the help text.

### Security

- `--changed-only` runs `git diff` with `--no-textconv`, so a target repository's own textconv driver cannot execute a command.
- `{file:path}` secret references are confined to the config root: a real path outside it, `..` or an escaping symlink is refused, and the file is opened `O_NOFOLLOW` as a regular file.
- `pnpm-audit` runs in an isolated work directory (copied manifest and lockfile only, empty npm config files, pinned public registry) instead of the target directory, so a target `.npmrc` cannot redirect the audit; command adapters gain optional `isolatedFiles`/`envValues` manifest fields.
- SAST adapters whose raw stdout can echo source or secrets (bandit, semgrep, opengrep, njsscan, gosec, devskim, psalm) carry `cacheExcluded: true` and are never read from or written to the incremental cache.
- AI egress documentation now states that finding prose is sent after pattern redaction and may contain tool-derived excerpts, and that no evidence file, log, work directory or source file is read.

### Fixed

- `trace <runId>` validates the run id, so a traversing id cannot read a file outside the run store.
- `scan` validates `--sort`, `--fail-on` and `--fail-on-new` before running plugins instead of after a completed scan.
- `retest` refuses `--plugin`, `--preset` and `--target` with an explicit message instead of ignoring them.
- Loopback detection covers the whole 127.0.0.0/8 block, `localhost` (case-insensitive) and `::1`, consistently for target/scope rules and AI egress.
- A code-plugin entry that resolves outside its plugin directory is refused before import.
- The scan cache key includes a digest of the authorization record, so two different records never share a cache key.
- The loopback web UI answers 400 to a malformed request target, 500 with a generic body (no internal error text), and allows `HEAD` for static assets only.
- A scan that throws removes the run directory it created instead of leaving an orphan run.
- wafw00f: write the JSON report with wafw00f's documented stdout sentinel `-o -` instead of `/dev/stdout`, which fails with `OSError [Errno 6]` when stdout is a pipe.
- output-cap: when a command's output hits the byte cap only complete lines are parsed, and a parse failure records `limit: "output-cap"` in the trace — katana's truncated crawl is no longer a `plugin-parse-error`.
- code-timeout: a code plugin that settles after `scan.codeTimeoutMs` keeps its findings beside the `plugin-timeout` finding (traced as a partial `code-timeout` parse); file-report and ZAP plugins aborted with no report now return no findings instead of a `plugin-error`.
- ZAP: `zap-full` and `zap-baseline` drop their fixed exec timeouts (900 s / 240 s) so `scan.codeTimeoutMs` is the only wall-clock bound; the docs show `-z "-config database.response.bodysize=..."` through `plugins.args`.
- `scan.timeoutMs` set by the operator is now an upper bound on a manifest `timeoutMs` (gobuster's 2 h no longer outlives a 1.5 h cap); manifest `0` stays uncapped only when the operator set none.
- report ordering: tool-status findings (`plugin-*` rules and `scope-refused`) sort after every other finding in relevance and severity modes, so plugin errors no longer lead the report.
- version probe: `doctor` and the run metadata now resolve the installed version for tools whose version flag is not `--version` (`ffuf`, `kics`, `kube-score`, `kubeconform`, `kubescape`, `naabu`, `nikto`), print to stderr or after a banner (`httpx`, `katana`, `nuclei`, `wafw00f`, `wapiti`, `njsscan`), wrap output in ANSI escapes (`cdxgen`, `njsscan`) or need `HOME` (`conftest`); the probe searches stdout then stderr for the first ANSI-stripped line with a `major.minor` version, uses the runner's allowlisted environment and a neutral cwd, and allows 5 s.
- ZAP data directory: the ZAP plugins point `ZAP_DATA_DIR` at a per-run directory inside the plugin work directory and remove it afterwards, so runs no longer leave hundreds of MB in `~/.ZAP-<pid>`; `ctx.exec` accepts per-call `env` entries merged over the allowlisted environment.
- web UI: `src/web/public/favicon.svg` is served and linked from the page, so the loopback UI no longer logs a 404 for `/favicon.ico`.

## [1.2.0] - 2026-12-19

DAST depth: referenced credentials, credentialed consent, scan policies, regression gating and
API specs.

### Added

- ZAP context wiring: `dast.zap.contextFile` / `dast.zap.user` pass `-n`/`-U` to both ZAP plugins without hand-written args.
- Credentialed consent: resolving a secret reference needs `--allow-credentialed` (or `safety.allowCredentialed`), separate from the active-scan consent.
- Named scan policies: `--policy <name>` selects a `policies.<name>` entry from `openscan.config.json`.
- Regression gating: `--fail-on-new <severity>` exits 2 only on findings the baseline did not have; `retest <runId>` replays a finished run's plugin set against the recorded target.
- API specs: `--api-spec <path|url>` passes the spec to `schemathesis`.
- Secret references in plugin args: `{env:NAME}` and `{file:path}` are resolved at exec time while the run metadata and the trace keep the reference (a `secret-arg` trace event names it), and `RunContext.resolvedArgs` is the resolved opt-in copy for code plugins.
- Code flows: when a SARIF-producing tool reports a `codeFlows` trace, OpenScan keeps each flow's locations and messages on the finding and writes them back into its own SARIF output.
- Finding history: each reported finding carries `firstSeen`, the start time of the oldest run in the store that reported the same fingerprint for the same target, and the PDF prints the date. The run store is the only source; nothing is stored twice.
- Diff scoping: `scan --changed-only <git-range>` keeps only findings on the lines the range
  added, counts the rest in `summary.outsideDiff`, and refuses a range that is not one git
  revision expression.
- Triage policy: `triage.suppress` in `openscan.config.json` accepts a finding by fingerprint, or
  by rule with an optional path glob. Accepted findings leave the JSON, SARIF, PDF and web reports
  and the `--fail-on` exit code, are counted in `summary.suppressed`, and stay in the run store.
- Report change summary: the JSON and PDF summary state whether a previous run was compared and how
  many findings are new versus known (`summary.changes`), so a reader can tell whether a run got
  better or worse. Counts are 0 when no baseline exists, never a fabricated comparison.
- Performance: a fail-able bench harness (`pnpm run bench`, `--self-test`, `--gate`), one tool
  inventory per run, a memoised version probe, streamed command output into evidence files, a
  run-level deadline (`--max-duration` / `scan.budgetMs`), `report --target-concurrency` with
  deferred pruning, and an opt-in exact-key incremental cache (`scan.cache`).
- `scan --authorization <file>`: a strict authorization scope record (hosts, ports, path prefixes,
  validity window) enforced at the CLI and in the runner preflight (`scope-refused` outcome and trace
  event), and recorded in run.json as `scope.authorization`. It bounds a run and never replaces
  `--allow-active` / `--allow-remote`.
- PDF report upgrade: a contents page with internal page links, outline bookmarks, document
  metadata, a running header and a `Page X of Y` footer, a severity dashboard with bars, numbered
  findings with an index, a scope-and-method section and a glossary appendix. The writer moved to
  `src/core/report/pdf-writer.ts` to stay under the 400-line budget.

### Changed

- `src/cli.ts` is now the dispatcher and `help` (331 lines): `scan` lives in
  `src/cli/scan-command.ts` and the `ai` command group in `src/cli/ai-command.ts`; the file-size
  allowlist entry for `cli.ts` is removed.

### Fixed

- nikto plugin: read nikto's XML report instead of its JSON report. nikto's JSON writer is
  intermittent (it has produced 0-byte reports against a live target) and nikto before 2.6 cannot
  write JSON at all, while XML was complete on every attempt and in every version tested. A new
  bounded, dependency-free `nikto-xml` parser reads it (CDATA literal, no DTD resolution, no entity
  expansion, byte/item/field caps); `nikto-json` stays registered for third-party manifests.

## [1.1.0] - 2026-12-17

The suite release: 62 tool adapters (63 plugins with the demo lab), a container that bundles the
pinned container tool set, and the AI review harness.

### Added

- `host` target kind (`host:<name-or-ip>`, `{host}` substitution) with the shared loopback /
  `--allow-remote` gate, plus `ssh-audit` and `tlsx` adapters.
- Batch reporting: `report --targets <file>` scans a list of URLs, IPs and hostnames and writes
  one report per target plus a JSON/Markdown index.
- `install.sh` one-command installer.
- The full pentest adapter set (httpx, wafw00f, dalfox, dockle, kics, wapiti, nikto, kubescape and
  more), each with upstream back-links, plus Wave 2 batches A to D (betterleaks, patty,
  cargo-audit, syft, cdxgen, cyclonedx, katana, ffuf, schemathesis, opengrep, kube-score, tflint,
  ansible-lint, kubera, spotbugs, guarddog; the restored Wave 1 adapters psalm, devskim, cppcheck,
  shellcheck, sqlfluff, gitleaks-git, kingfisher, titus, secretlint, grant, pip-audit,
  cargo-deny, govulncheck), the `binary` and `mobile` capability values, a `{pluginDir}` argv
  placeholder, CIDR host values, regular-file path targets, and a bundled-asset pipeline.
- AI provenance: `promptVersion`/`rubricVersion` in the `ai explain` sidecar (schema v2; v1 files
  stay readable) and the prompt names both.
- `ai eval`: an offline self-test of the triage harness (gold set, scorer with Cohen's kappa,
  negative control) plus operator mode against a configured model endpoint, and the
  `check:ai-eval` script.

### Changed

- The container installs the pinned tool set from `container/versions.json` (25 of the 63 plugins),
  with the new binaries pinned and SHA-256 verified where upstream publishes a digest (`httpx`,
  `dalfox`, `tlsx`, `dockle`, `wafw00f`, `ssh-audit`, Wapiti, Nikto), the Go `httpx` preferred over
  the Python console script and one ZAP data directory per ZAP process. KICS and Kubescape are not
  bundled (no single upstream binary); adapters added later are not in the pinned set yet.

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
