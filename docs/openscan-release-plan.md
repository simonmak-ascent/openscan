---
layout: default
title: OpenScan 1.0.0 all-inclusive release plan
description: "OpenScan 1.0.0 all-inclusive release plan: packaging, tool catalogue, doctor and end-to-end checks."
sitemap: false
---
# OpenScan 1.0.0 all-inclusive release plan

**Depth: cross-cutting.** This plan takes OpenScan from 0.1.0 (private, six command adapters plus the
`lab` code plugin) to the official 1.0.0 release carrying the complete tool catalogue, a tool
`doctor`, packaging verification, a release end-to-end test, and the release documentation. It
edits only specification and documentation files while planning; implementation happens in the
Tasks section, in dependency order.

## Decision

The operator objective is: deliver the all-inclusive package (with all the tools) for official
release. Decisions committed to:

1. **Release version and identity.** `package.json` becomes `"version": "1.0.0"` with
   `"private": false` (explicitly publishable), `"license": "MIT"`, `"author": "Simon Mak
   <simonmak-ascent@users.noreply.github.com>"`, `"description"` naming the all-inclusive catalogue,
   `"repository": { "type": "git", "url": "git+https://github.com/simonmak-ascent/openscan.git" }`,
   `"homepage": "https://github.com/simonmak-ascent/openscan"`, and `"bin": { "openscan":
   "src/cli.ts" }`. The runtime `OPENSCAN_VERSION` constant at `src/core/runner.ts:42` is bumped
   from `0.1.0` to `1.0.0` in the same change so the run metadata records the release version.

2. **LICENSE is MIT.** Recorded as an operator-facing decision (it was the one open question in
   `docs/openscan-v2-addendum.md:262-269`): a new `LICENSE` file carries the MIT licence text with
   `Copyright (c) 2026 Simon Mak`; `package.json` declares `"license": "MIT"`; the no-LICENSE note
   at `THIRD-PARTY-NOTICES.md:26-27` is replaced by a pointer to `LICENSE`. Built-in manifest
   `links.license` strings describe upstream tools, not this repository.

3. **New adapter catalogue (eight adapters, seven parser ids).** Each new adapter is a command
   adapter at `plugins/<id>/plugin.json` with `links` (`homepage`, `repository`, `license`),
   `valueAdd`, `requires.binaries` and `install.hint` in the same shape as
   `plugins/semgrep/plugin.json:17-22`. Each has `plugins/<id>/index.test.ts` with a synthetic
   fixture test through `parseOutput(...)` and an integration test modelled on
   the pattern at `plugins/semgrep/index.test.ts:42-51` (`it.skipIf(!binaryAvailable(...))`). For the
   seven tools that support it the integration test asserts the installed binary's `--version`
   exit status is contained in the manifest's declared `command.exitCodes.findings`; `zap-baseline`
   uses `-h` (exit 0) because its script rejects `--version` with exit 3. T9, T14 and T16 each add
   a test importing `withTargetSeparator` from `src/core/runner.ts:55-61` and assert the argv with
   `{target}` substituted equals the intended command with no stray `--` (bandit's manifest already
   carries `--` before `{target}`, so `withTargetSeparator` leaves it unchanged; checkov and
   zap-baseline use the flag-valued and attached forms). Gosec reuses the shared `sarif` parser
   (`src/core/parsers/sarif.ts:2-3`) and therefore adds no parser id; the other seven adapters each
   add one parser id, one parser module, one parser test with a synthetic fixture, and one
   registration in `PARSERS` (`src/core/parsers/index.ts:55-68`). `vitest-json` stays unchanged. No
   new npm dependency; every parser test is offline.

   | adapter id | capability | targets | binary | parser id | argv shape | findings exit codes | default enabled |
   |---|---|---|---|---|---|---|---|
   | `bandit` | sast | path | `bandit` | `bandit-json` | `bandit -r -f json -q -- {target}` | 0, 1 | yes |
   | `gosec` | sast | path | `gosec` | `sarif` (shared) | `gosec -fmt=sarif ./...` with `cwd: "target"` | 0, 1 | no |
   | `njsscan` | sast | path | `njsscan` | `njsscan-json` | `njsscan --json -- {target}` | 0, 1 | yes |
   | `trufflehog` | secrets | path | `trufflehog` | `trufflehog-jsonl` | `trufflehog filesystem --json --no-verification --fail {target}` | 0, 183 | no |
   | `grype` | dependencies, container | path | `grype` | `grype-json` | `grype dir:{target} -o json` | 0 | no |
   | `checkov` | iac | path | `checkov` | `checkov-json` | `checkov --directory={target} -o json` | 0, 1 | no |
   | `hadolint` | iac | path | `hadolint` | `hadolint-json` | `hadolint --format json Dockerfile` with `cwd: "target"` | 0, 1 | no |
   | `zap-baseline` | dast | url | zap-baseline.py | `zap-json` | `zap-baseline.py -J /dev/stdout -t{target}` | 0, 1, 2 | no |

   Gosec's SARIF output and the flag/argv choices follow the runner's argv rules: arguments are an
   argv array with no shell, a standalone `{target}` gets a `--` separator inserted by
   `withTargetSeparator` unless the manifest already places `--` before it, and flag-valued or
   attached targets avoid the standalone form (`src/core/runner.ts:55-61` and
   `src/core/runner.ts:443-445`; see `plugins/gitleaks/plugin.json:24-36` for the `/dev/stdout`
   precedent). The explicit forms are: bandit `bandit -r -f json -q -- {target}`; njsscan
   `njsscan --json -- {target}`; checkov `checkov --directory={target} -o json`; zap-baseline
   `zap-baseline.py -J /dev/stdout -t{target}`. `zap-baseline` is a DAST plugin: `exclusive: true`,
   `targets: ["url"]`, `capabilities: ["dast"]` and the existing CLI guard at
   `src/cli.ts:138-149` still refuses it without `--allow-active`. Its `-J /dev/stdout` is the
   documented POSIX equivalent of writing a report file; `parseZap` tolerates ZAP progress lines
   around the JSON object by extracting the first `{` to the last `}`. ZAP baseline requires a
   ZAP/zaproxy Python installation plus Docker (or a local ZAP install) and downloads add-ons over
   the network on first run; it is therefore available but not default-enabled.

   Parser module contracts (identifiers only): `bandit-json` maps `results[]` with
   `issue_severity` HIGH/MEDIUM/LOW to high/medium/low, `issue_cwe.id` to `CWE-<id>`;
   `njsscan-json` flattens the `nodejs` and `templates` maps keyed by rule id, reading each rule's
   `metadata.severity` (ERROR/WARNING/INFO), `metadata.cwe` (for example `CWE-79: ...`),
   `metadata.description`, and each `files[]` entry's `file_path` and `match_lines[0]`, and fails
   clearly when neither map exists; `trufflehog-jsonl` parses one JSON object per line, uses
   `DetectorName` as rule, `Verified` true to critical and false to high, and never copies `Raw`
   or `RawV2` into any finding field (only the redacted message); `grype-json` maps
   `matches[].vulnerability` severity words to the shared scale and `fix.versions` to
   `fixable`/`remediation`; `checkov-json` accepts an object or array with `results.failed_checks[]`
   and uses `check_id`, `check_name`, `file_path`, `file_line_range`; `hadolint-json` maps the JSON
   array of `{file, line, code, level, message}` with `error`/`warning`/`info`/`style` levels;
   `zap-json` maps `site[].alerts[].instances[]`, where `riskcode` and `cweid` are JSON strings,
   coercing `Number(riskcode)` 3..0 to high/medium/low/info and `Number(cweid)` to `CWE-<id>` when
   greater than zero.

4. **Default enable list.** `openscan.config.json:4` keeps semgrep, gitleaks, trivy, osv-scanner,
   pnpm-audit and nuclei (nuclei was operator-decided default-enabled on 2026-12-14 while still
   requiring `--allow-active`), and gains **bandit and njsscan** only: they are path-target, cheap
   and offline. Not default-enabled, available for explicit enable: `gosec` (`gosec ./...` exits 1
   with "No packages found" on non-Go targets, and exit 1 is a declared findings code, so it would
   surface as a parse error and fail the scan), `trufflehog` (secret verification can call networks
   and scanning is heavier; gitleaks already covers secrets), `grype` (downloads/updates its
   vulnerability database), `checkov` (policy-heavy, slower first run), `hadolint` (expects a
   `Dockerfile` at the target root; without one it exits non-zero with empty stdout), and
   `zap-baseline` (DAST against a live URL, requires `--allow-active`, Docker/zaproxy and network
   on first run). Enabling a plugin whose binary is absent still yields the existing
   `plugin-unavailable` info finding with the install hint and never installs anything
   (`src/core/registry.ts:130-149`).

5. **All-inclusive package surface.** `docs/tools.md` is the full catalogue table (tool, capability,
   binary, install hint, parser, default enabled) covering the 14 command adapters and the `lab`
   code plugin. A new `doctor` CLI subcommand (`node src/cli.ts doctor [--json]`) prints every
   plugin's availability and version and exits 0: implemented in `src/core/doctor.ts` on top of the
   registry state (`src/core/registry.ts:130-149`) and `buildToolInventory`/`resolveToolVersion`
   (`src/core/tools.ts:32-56`), whose probe already returns without spawning when
   `binaryAvailable` is false (`src/core/registry.ts:50-53`). `doctor` never installs and never
   executes an install hint. `package.json` `"files"` is an explicit whitelist: `src`, `plugins`,
   `templates`, `docs`, `openscan.config.json`, `README.md`, `LICENSE`, `CHANGELOG.md`,
   `THIRD-PARTY-NOTICES.md`, `SECURITY.md`, `CONTRIBUTING.md`, with negations for
   `src/**/*.test.ts`, `plugins/**/*.test.ts` and `src/e2e` so `templates/plugin/index.test.ts`
   stays in the package. `targets/` is deliberately excluded: it contains the intentionally vulnerable
   OWASP lab with its own `package.json` and its generated `evidence/`, which must never ship as
   npm package content; tests and the e2e script are excluded because they need the repository
   checkout and the lab target. `pnpm pack` plus `tar -tzf` verification is implemented in
   `src/release/pack-check.ts` and wired as `"check:pack": "node src/release/pack-check.ts"`.

6. **`src/cli.ts` is executable as a bin.** Node >= 24 executes `.ts` directly; the shebang
   `src/cli.ts:1` plus an executable file mode makes `./src/cli.ts` runnable after `chmod +x`.
   Verification proves the mode bit and runs `./src/cli.ts plugins validate templates/plugin`
   directly, which exercises the kernel shebang path without needing a global install.

7. **Release e2e test is lab-only and offline.** `src/e2e/release.e2e.ts` is a standalone Node
   script (not matched by vitest's default test glob, see `vitest.config.ts:3-6`) runnable as
   `pnpm test:e2e` via a new script in `package.json`. It drives the real CLI subprocesses against
   `targets/owasp-lab` with `--plugin lab` only: `pnpm audit` queries the npm registry, so adding
   `pnpm-audit` would make the release gate need network. The test asserts JSON/SARIF/PDF outputs,
   12 findings with 11 distinct OWASP ids, the run directory and `trace.jsonl` containing
   `run-start` and `run-end`, `trace <runId>`, `doctor --json`, `doctor`, and
   `plugins validate templates/plugin`.

8. **Documentation and notices.** README gets the expanded value-add/coverage tables, `doctor`,
   install/pack instructions, the MIT licence, and keeps the wording that OpenScan maps to OWASP
   Top 10:2025 and is not certified against any standard (`README.md:4-6`); no certified/standard
   claim is introduced. `docs/architecture.md` and `docs/plugins.md` gain the new adapters, parser
   ids and doctor. `THIRD-PARTY-NOTICES.md` gains the new tools with SPDX identifiers supplied for
   this release: bandit Apache-2.0, gosec Apache-2.0, njsscan LGPL-3.0, trufflehog AGPL-3.0,
   grype Apache-2.0, checkov Apache-2.0, hadolint GPL-3.0, ZAP Apache-2.0. `AGENTS.md` status is
   updated from mid-migration to the 1.0.0 release state. `TASKS.md` keeps rows 1.1–4.8 untouched
   and appends work package rows 6.1–6.6 in the legend, all `**done**` with their gate outputs
   when the final gate passes, so `plan-state --require-complete` exits 0.

## Open questions

- Upstream SPDX licence identifiers for the eight new tools are recorded from the operator's
  research list and were not independently re-verified against each upstream repository's licence
  file in this plan (unverified). Settled by checking the LICENSE file in each tool's repository
  before publishing; any correction edits the manifest `links.license` and `THIRD-PARTY-NOTICES.md`
  and needs no code change.

## File-by-file change list

| path | change |
|---|---|
| `docs/openscan-release-plan.md` | new: this release plan |
| `LICENSE` | new: MIT licence text, `Copyright (c) 2026 Simon Mak` |
| `CHANGELOG.md` | new: Keep-a-Changelog file with the 1.0.0 release entry |
| `docs/release.md` | new: release checklist (tests, pack, contents, tag, pnpm publish / GitHub release, operator-owned credentials) |
| `docs/tools.md` | new: complete tool catalogue table (tool, capability, binary, install hint, parser, default enabled) |
| `package.json` | modify: version 1.0.0, private false, license MIT, author, repository, homepage, description, bin `openscan` → `src/cli.ts`, files whitelist, scripts `test:e2e` and `check:pack` |
| `compliance.json` | modify: append `pnpm test:e2e` and `node src/release/pack-check.ts` to `verify` |
| `openscan.config.json` | modify: add bandit and njsscan to `plugins.enable` (gosec stays out) |
| `src/core/runner.ts` | modify: `OPENSCAN_VERSION` becomes `1.0.0` (line 42) |
| `src/core/report/sarif.ts` | modify: default `buildSarif` `toolVersion` to `OPENSCAN_VERSION` imported from `runner.ts` (or pass it from `renderSarif`/CLI) |
| `src/core/report/report.test.ts` | modify: assert SARIF `runs[0].tool.driver.version` is `1.0.0` |
| `src/core/plugin.ts` | modify: add seven parser ids to `ParserId` (lines 32–40) |
| `src/core/schema.ts` | modify: add the same seven parser ids to `ParserIdSchema` (lines 22–31) |
| `src/core/schema.test.ts` | modify: accept the new parser ids and reject an unknown id |
| `src/core/tools.test.ts` | modify: update built-in plugin directory count assertion from 7 to 15 and the test name (T9) |
| `src/core/parsers/index.ts` | modify: import and register the seven new parsers in `PARSERS` |
| `src/core/parsers/bandit.ts` | new: `parseBandit` for `bandit-json` |
| `src/core/parsers/bandit.test.ts` | new: synthetic bandit JSON fixture tests |
| `src/core/parsers/njsscan.ts` | new: `parseNjsscan` for `njsscan-json` (rule-id maps under `nodejs`/`templates`) |
| `src/core/parsers/njsscan.test.ts` | new: synthetic njsscan map fixture tests |
| `src/core/parsers/trufflehog.ts` | new: `parseTrufflehog` for `trufflehog-jsonl`, redacts secrets from findings |
| `src/core/parsers/trufflehog.test.ts` | new: JSONL fixture, verified/unverified severities, secret absent from findings |
| `src/core/parsers/grype.ts` | new: `parseGrype` for `grype-json` |
| `src/core/parsers/grype.test.ts` | new: synthetic grype JSON fixture tests |
| `src/core/parsers/checkov.ts` | new: `parseCheckov` for `checkov-json` |
| `src/core/parsers/checkov.test.ts` | new: synthetic checkov JSON fixture tests |
| `src/core/parsers/hadolint.ts` | new: `parseHadolint` for `hadolint-json` |
| `src/core/parsers/hadolint.test.ts` | new: synthetic hadolint JSON fixture tests |
| `src/core/parsers/zap.ts` | new: `parseZap` for `zap-json` |
| `src/core/parsers/zap.test.ts` | new: synthetic ZAP JSON fixture tests and progress-line tolerance |
| `plugins/bandit/plugin.json` | new: bandit adapter manifest with `--` before `{target}` |
| `plugins/bandit/index.test.ts` | new: manifest/fixture test, `withTargetSeparator` argv test, plus binary-absent-skipped integration test |
| `plugins/gosec/plugin.json` | new: gosec adapter manifest using shared `sarif` parser |
| `plugins/gosec/index.test.ts` | new: synthetic SARIF fixture test plus skipped integration test |
| `plugins/njsscan/plugin.json` | new: njsscan adapter manifest |
| `plugins/njsscan/index.test.ts` | new: fixture test plus skipped integration test |
| `plugins/trufflehog/plugin.json` | new: trufflehog adapter manifest |
| `plugins/trufflehog/index.test.ts` | new: fixture test asserting no raw secret in findings, plus skipped integration test |
| `plugins/grype/plugin.json` | new: grype adapter manifest |
| `plugins/grype/index.test.ts` | new: fixture test plus skipped integration test |
| `plugins/checkov/plugin.json` | new: checkov adapter manifest with `--directory={target}` |
| `plugins/checkov/index.test.ts` | new: fixture test, `withTargetSeparator` argv test, plus skipped integration test |
| `plugins/hadolint/plugin.json` | new: hadolint adapter manifest (`cwd: "target"`, Dockerfile at target root) |
| `plugins/hadolint/index.test.ts` | new: fixture test plus skipped integration test |
| `plugins/zap-baseline/plugin.json` | new: ZAP baseline DAST adapter manifest (`exclusive: true`, `targets: ["url"]`, `-J /dev/stdout`, `-t{target}`) |
| `plugins/zap-baseline/index.test.ts` | new: string-valued fixture test, `withTargetSeparator` argv test, skipped `-h` integration test |
| `src/core/doctor.ts` | new: `DoctorRow`, `buildDoctorReport` (availability, version, missing binaries, install hint; never spawns absent binaries) |
| `src/core/doctor.test.ts` | new: sorted rows, available/unavailable/disabled states, absent binary never probes |
| `src/cli.ts` | modify: add `doctor [--json]` subcommand and help line |
| `src/cli.test.ts` | modify: doctor JSON and table tests, exit code 0 |
| `src/release/pack-check.ts` | new: `pnpm pack` to a temp dir plus `tar -tzf` contents assertions |
| `src/e2e/release.e2e.ts` | new: offline release end-to-end script driving the real CLI |
| `README.md` | modify: new adapters/value-add table (gosec available but not default), coverage matrix, doctor, install/pack, LICENSE, docs/tools.md link |
| `docs/architecture.md` | modify: catalogue/pipeline and value-add table include new adapters, parsers and doctor |
| `docs/plugins.md` | modify: built-in parser ids list and licence notes for the new tools |
| `THIRD-PARTY-NOTICES.md` | modify: add the eight new tools with SPDX ids; replace the no-LICENSE note with the MIT pointer |
| `AGENTS.md` | modify: replace the stale status section with the 1.0.0 release state and pointers to this plan and TASKS rows 6.x |
| `TASKS.md` | modify: append work package section with rows 6.1–6.6, rows 1.1–4.8 untouched |

## Test plan

| layer | tests | fixtures |
|---|---|---|
| parsers | one parser test per new parser id through `parseOutput`: severity mapping, file/line, CWE, malformed input throws, trufflehog secret never appears in any finding field, zap parser tolerates non-JSON progress lines | synthetic JSON / JSONL embedded in each test file |
| adapters | manifest validates with `PluginManifestSchema`, `requires.binaries`, `install.hint`, `links`, `valueAdd`, parser id wiring and parser id present in `ParserIdSchema`; synthetic fixture run through `parseOutput`; bandit, checkov and zap-baseline tests assert `withTargetSeparator(argv)` after substitution produces the intended command with no stray `--`; integration test `it.skipIf(!binaryAvailable(binary))` asserts `--version` status is in declared `command.exitCodes.findings` (zap-baseline uses `-h`) | synthetic fixtures per plugin; real binary only when installed |
| schema | new parser ids accepted, unknown id rejected, compile-time manifest/schema tie still clean | inline objects |
| doctor | `buildDoctorReport` rows sorted by id with state, enabled flag, version/versionSource, missingBinaries, install hint; probe not called for absent binary; CLI `doctor` and `doctor --json` exit 0 and print rows | fixture registry entries, injected probe |
| packaging | `src/release/pack-check.ts` runs `pnpm pack --pack-destination <tmp>` and asserts the tarball contains `LICENSE`, `README.md`, `CHANGELOG.md`, `src/cli.ts`, every `plugins/*/plugin.json`, `templates/plugin/*` (including `templates/plugin/index.test.ts`), `docs/*`, and excludes `node_modules`, `.openscan`, `evidence/`, `targets/`, `src/**/*.test.ts` and `plugins/**/*.test.ts`; asserts `src/cli.ts` is executable and runs via its shebang | real `pnpm pack` into a temp directory |
| e2e | `pnpm test:e2e` runs the real CLI on `targets/owasp-lab` with `--plugin lab` in JSON, SARIF and PDF; checks 12 findings and 11 distinct OWASP ids, run dir + run metadata file + `trace.jsonl` with `run-start`/`run-end`, SARIF driver version `1.0.0`, PDF `%PDF-1.4` and `%%EOF`, `trace <runId>`, `doctor --json`, `doctor`, and `plugins validate templates/plugin` | lab target, offline |
| docs | node content checks for README, architecture, plugins, notices, AGENTS, TASKS rows | files on disk |

No test needs network access. Integration tests are skipped when the binary is absent; among the
new tools only `bandit` is installed on this workstation, so the other seven integration tests
skip locally and run wherever their binary exists.

## Verification commands

```bash
pnpm install
pnpm test && pnpm typecheck
pnpm --filter owasp-lab test
node src/cli.ts doctor --json
node src/cli.ts doctor
node src/cli.ts plugins validate templates/plugin
pnpm run check:pack
pnpm test:e2e
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-release.json
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| a new adapter's argv or parser does not match the real tool's output | each parser is fixture-tested; absent binaries skip integration tests; manifests declare explicit exit codes; parser errors surface as one `plugin-parse-error` finding | `git revert` the individual parser/adapter commit; remove the id from `plugins.enable` |
| default-enabling bandit and njsscan adds `plugin-unavailable` info findings where a binary is absent | that is the designed missing-binary behaviour quoting `install.hint`; scans requested with `--plugin` do not use the default list; a test in registry/runner already asserts no spawn | edit `openscan.config.json` enable list or revert the T17 commit |
| `gosec ./...` fails on non-Go targets (exit 1 "No packages found", parse error) | gosec is available but not default-enabled; enable it only on Go repositories | remove the id from `plugins.enable` or `git revert` the T17 commit |
| `zap-baseline` cannot write JSON to `/dev/stdout` on a non-POSIX host or emits extra progress text | documented POSIX requirement; `parseZap` strips progress lines around the JSON object; plugin is not default-enabled and stays behind `--allow-active`; it needs ZAP/zaproxy Python, Docker (or a local ZAP install) and network on first run, documented in its install hint and `docs/tools.md` | disable the id in config or `git revert` the T16 commit; nuclei remains the default DAST path |
| `hadolint` on a target without a root Dockerfile exits non-zero with empty stdout | documented intended limitation: it surfaces as one `plugin-parse-error` finding and scan exit 1; hadolint is not default-enabled and is enabled only for repositories with a target-root Dockerfile | disable the id in config or `git revert` the T15 commit |
| `package.json` `files` whitelist omits a needed runtime file or includes generated data | `src/release/pack-check.ts` asserts required entries and forbidden paths against a real `pnpm pack` tarball | edit the `files` array and re-run pack check; tarball lives only in a temp directory |
| `pnpm pack` / e2e run in a checkout with stale `.openscan` or `evidence` | whitelist excludes them; pack check asserts their absence; e2e reads its own run id from the report | delete generated `.openscan` and `evidence` output and re-run; generated data only |
| `src/cli.ts` shebang TS execution depends on Node >= 24 | `engines.node` already `>=24` (`package.json:8-10`); P5 runs `./src/cli.ts` directly | restore the non-executable mode or invoke via `node src/cli.ts`; no functional code change |
| `OPENSCAN_VERSION` bump breaks a test pinning `0.1.0` | P6 runs `src/core/runner.test.ts`; update that assertion if it exists | revert the one-line edit |
| upstream licence identifiers wrong | operator-supplied SPDX list recorded in decisions and open question; `THIRD-PARTY-NOTICES.md` and manifests are editable without code | edit `links.license` in the manifest and the notices row |

Publishing credentials and package-registry/GitHub release creation are operator-owned; `docs/release.md` records
the commands and the plan stops at verified, packed, tested artefacts. No destructive step is part
of the plan; a bad change is reverted with `git revert` of its commit, and generated `.openscan`
or `evidence` output is deleted locally.

## Tasks

Execute in dependency order. Each task is atomic: one edit unit, under 15 minutes, one `verify:`
command that can fail, no network and no dependency installs. IDs group by area: P packaging and
metadata, T tool catalogue, D doctor, R packaging verification, E end-to-end, M documentation,
F final gate.

**Traceability: `TASKS.md` rows 6.1–6.6 → atomic tasks.**

| TASKS row | area | atomic task ids | row gate |
|---|---|---|---|
| 6.1 | Packaging and metadata | P1–P6 | `pnpm typecheck && pnpm exec vitest run src/core/runner.test.ts src/core/report/report.test.ts` and the metadata node checks |
| 6.2 | Complete tool catalogue | T1–T17 | `pnpm exec vitest run src/core/parsers plugins/bandit plugins/gosec plugins/njsscan plugins/trufflehog plugins/grype plugins/checkov plugins/hadolint plugins/zap-baseline` and `pnpm typecheck` |
| 6.3 | Doctor and catalogue doc | D1–D3 | `pnpm exec vitest run src/core/doctor.test.ts src/cli.test.ts` and `node src/cli.ts doctor --json` |
| 6.4 | Packaging verification | R1–R2 | `node src/release/pack-check.ts` and `compliance.json` verify check |
| 6.5 | Release e2e test | E1 | `pnpm test:e2e` |
| 6.6 | Docs and final gate | M1–M6, F1 | `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm run check:pack && pnpm test:e2e && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` |

**Dependency table (all atomic tasks; acyclic, every edge points to an earlier id).**

| id | depends on |
|---|---|
| P1 | none |
| P2 | none |
| P3 | none |
| P4 | none |
| P5 | none |
| P6 | none |
| T1 | none |
| T2 | T1 |
| T3 | T1 |
| T4 | T1 |
| T5 | T1 |
| T6 | T1 |
| T7 | T1 |
| T8 | T1 |
| T9 | T2 |
| T10 | none |
| T11 | T3 |
| T12 | T4 |
| T13 | T5 |
| T14 | T6 |
| T15 | T7 |
| T16 | T8 |
| T17 | T9, T10, T11 |
| D1 | none |
| D2 | D1 |
| D3 | T12, T13, T14, T15, T16, T17, D1 |
| E1 | P2, D2 |
| R1 | P1, P2, P3, P4, P5, T9, T10, T11, T12, T13, T14, T15, T16, D3 |
| R2 | E1, R1 |
| M1 | P1, P2, T12, T13, T14, T15, T16, T17, D2 |
| M2 | T12, T13, T14, T15, T16, T17, D2 |
| M3 | T1, T4, T5, T6, T7, T8, T12, T13, T14, T15, T16, T17 |
| M4 | P1, T12, T13, T14, T15, T16, T17 |
| M5 | P2, D3 |
| M6 | E1, R2, M1, M2, M3, M4, M5 |
| F1 | M6 |

1. **P1 · Add the MIT LICENSE file.** depends on: none. files: `LICENSE`. est: 5 min — one new text file and one node check, no installs/network. acceptance: `LICENSE` contains the MIT licence text, `Copyright (c) 2026 Simon Mak`, and the permission notice; `package.json` is not touched here. verify: `node -e "const t=require('fs').readFileSync('LICENSE','utf8'); process.exit(t.includes('MIT License') && t.includes('Copyright (c) 2026 Simon Mak') && t.includes('Permission is hereby granted') ? 0 : 1)"`
2. **P2 · Release metadata and scripts in package.json.** depends on: none. files: `package.json`. est: 5-10 min — one JSON file and one node check, no installs/network. acceptance: version is `1.0.0`; `private` is `false`; `license` is `MIT`; `author` is `Simon Mak <simonmak-ascent@users.noreply.github.com>`; `repository` points at `https://github.com/simonmak-ascent/openscan`; `homepage` is the same URL; `bin.openscan` is `src/cli.ts`; `files` lists `src`, `plugins`, `templates`, `docs`, `openscan.config.json`, `README.md`, `LICENSE`, `CHANGELOG.md`, `THIRD-PARTY-NOTICES.md`, `SECURITY.md`, `CONTRIBUTING.md` with negations for `src/**/*.test.ts`, `plugins/**/*.test.ts` and `src/e2e` (keeping `templates/plugin/index.test.ts` in the package); scripts include `test:e2e` running `node src/e2e/release.e2e.ts` and `check:pack` running `node src/release/pack-check.ts`; existing scripts stay. verify: `node -e "const p=require('./package.json'); process.exit(p.version==='1.0.0' && p.private===false && p.license==='MIT' && p.author==='Simon Mak <simonmak-ascent@users.noreply.github.com>' && p.bin && p.bin.openscan==='src/cli.ts' && p.repository && p.repository.url.includes('github.com/simonmak-ascent/openscan') && Array.isArray(p.files) && p.files.includes('LICENSE') && p.files.includes('!src/**/*.test.ts') && p.files.includes('!plugins/**/*.test.ts') && p.files.includes('!src/e2e') && p.scripts['test:e2e']==='node src/e2e/release.e2e.ts' && p.scripts['check:pack']==='node src/release/pack-check.ts' ? 0 : 1)"`
3. **P3 · Add CHANGELOG.md.** depends on: none. files: `CHANGELOG.md`. est: 5 min — one new markdown file and one node check, no installs/network. acceptance: Keep-a-Changelog header, an `## [1.0.0] - 2026-12-15` entry summarising the framework, the 14 command adapters plus the `lab` code plugin, JSON/SARIF/PDF reports, trace, web UI, doctor, packaging. verify: `node -e "const t=require('fs').readFileSync('CHANGELOG.md','utf8'); process.exit(t.includes('# Changelog') && t.includes('## [1.0.0] - 2026-12-15') && t.includes('doctor') ? 0 : 1)"`
4. **P4 · Add docs/release.md release checklist.** depends on: none. files: `docs/release.md`. est: 5-10 min — one new markdown file and one node check, no installs/network. acceptance: checklist covers running `pnpm test`, `pnpm typecheck`, `pnpm --filter owasp-lab test`, `pnpm run check:pack`, `pnpm test:e2e`; inspecting the tarball contents; creating the git tag; publishing with `pnpm publish` or a GitHub release; states that publishing credentials are operator-owned and no credential is stored in the repo. verify: `node -e "const t=require('fs').readFileSync('docs/release.md','utf8'); process.exit(['pnpm test','pnpm run check:pack','pnpm test:e2e','LICENSE','pnpm publish','operator'].every(s=>t.includes(s)) ? 0 : 1)"`
5. **P5 · Make src/cli.ts executable and prove shebang execution.** depends on: none. files: `src/cli.ts` (file mode only). est: 2 min — one chmod and one direct run, no content edit, no network. acceptance: `src/cli.ts` keeps its shebang line `#!/usr/bin/env node` and gains the executable bit; `./src/cli.ts plugins validate templates/plugin` exits 0 and prints `ok`. verify: `node -e "const fs=require('fs'); const t=fs.readFileSync('src/cli.ts','utf8'); process.exit(t.startsWith('#!/usr/bin/env node') && (fs.statSync('src/cli.ts').mode & 0o111) !== 0 ? 0 : 1)" && ./src/cli.ts plugins validate templates/plugin`
6. **P6 · Bump OPENSCAN_VERSION and SARIF driver version to 1.0.0.** depends on: none. files: `src/core/runner.ts`, `src/core/runner.test.ts` (only if it pins the old value), `src/core/report/sarif.ts`, `src/core/report/report.test.ts`. est: 8-12 min — two small source edits plus two focused vitest runs, no installs/network. acceptance: `OPENSCAN_VERSION` at `src/core/runner.ts:42` is `1.0.0`; `buildSarif` at `src/core/report/sarif.ts:25` defaults its `toolVersion` parameter to `OPENSCAN_VERSION` imported from `runner.ts` (or `renderSarif`/CLI passes it); `src/core/report/report.test.ts` asserts SARIF `runs[0].tool.driver.version` is `1.0.0`; runner and report tests pass (update any assertion that pins `0.1.0`). verify: `pnpm exec vitest run src/core/runner.test.ts src/core/report/report.test.ts && node -e "const t=require('fs').readFileSync('src/core/runner.ts','utf8'); process.exit(t.includes('export const OPENSCAN_VERSION = \"1.0.0\"') ? 0 : 1)"`
7. **T1 · Add the seven new parser ids to ParserId and ParserIdSchema.** depends on: none. files: `src/core/plugin.ts`, `src/core/schema.ts`, `src/core/schema.test.ts`. est: 5-10 min — type union plus Zod enum plus schema test, one typecheck, no installs/network. acceptance: `ParserId` and `ParserIdSchema` contain `bandit-json`, `njsscan-json`, `trufflehog-jsonl`, `grype-json`, `checkov-json`, `hadolint-json`, `zap-json`; existing ids unchanged; schema test accepts each new id and rejects an unknown id; manifest/schema compile tie holds. verify: `pnpm typecheck && pnpm exec vitest run src/core/schema.test.ts`
8. **T2 · bandit parser module, test and registration.** depends on: T1. files: `src/core/parsers/bandit.ts`, `src/core/parsers/bandit.test.ts`, `src/core/parsers/index.ts`. est: 8-12 min — one parser module, one test with synthetic JSON fixture, one import/registration; no installs/network. acceptance: `parseBandit` maps `results[]` file/line/message/test_id, HIGH/MEDIUM/LOW severities, `issue_cwe.id` to `CWE-<id>`; `parseOutput("bandit-json", ...)` returns findings; malformed JSON or missing `results[]` throws. verify: `pnpm exec vitest run src/core/parsers/bandit.test.ts`
9. **T3 · njsscan parser module, test and registration.** depends on: T1. files: `src/core/parsers/njsscan.ts`, `src/core/parsers/njsscan.test.ts`, `src/core/parsers/index.ts`. est: 8-12 min — one parser module, one synthetic fixture test, one registration; no installs/network. acceptance: `parseNjsscan` flattens the `nodejs` and `templates` maps keyed by rule id, reading `metadata.severity` (ERROR/WARNING/INFO), `metadata.cwe` (e.g. `CWE-79: ...`), `metadata.description`, and each `files[]` entry's `file_path` and `match_lines[0]`; maps ERROR/WARNING/INFO to high/medium/low; throws a clear error when neither map exists; fixture uses that map shape. verify: `pnpm exec vitest run src/core/parsers/njsscan.test.ts`
10. **T4 · trufflehog JSONL parser module, test and registration.** depends on: T1. files: `src/core/parsers/trufflehog.ts`, `src/core/parsers/trufflehog.test.ts`, `src/core/parsers/index.ts`. est: 8-12 min — one JSONL parser, one fixture test, one registration; no installs/network. acceptance: parses one JSON object per non-empty line; `DetectorName` is the rule; `Verified` true maps to critical and false to high; file/line come from `SourceMetadata.Data.Filesystem` when present; neither `Raw` nor `RawV2` appears in any field of the returned findings, and the test asserts the secret string is absent from `JSON.stringify(findings)`. verify: `pnpm exec vitest run src/core/parsers/trufflehog.test.ts`
11. **T5 · grype parser module, test and registration.** depends on: T1. files: `src/core/parsers/grype.ts`, `src/core/parsers/grype.test.ts`, `src/core/parsers/index.ts`. est: 8-12 min — one parser module, one synthetic fixture test, one registration; no installs/network. acceptance: `parseGrype` reads `matches[]`, maps `vulnerability.severity` words to the shared scale, carries `vulnerability.id` as rule, package name/version and location path, sets `fixable` and a fixed-version `remediation` when `fix.versions` is non-empty, throws on missing `matches[]`. verify: `pnpm exec vitest run src/core/parsers/grype.test.ts`
12. **T6 · checkov parser module, test and registration.** depends on: T1. files: `src/core/parsers/checkov.ts`, `src/core/parsers/checkov.test.ts`, `src/core/parsers/index.ts`. est: 8-12 min — one parser module, one synthetic fixture test, one registration; no installs/network. acceptance: `parseCheckov` accepts a single object or an array of framework result objects, flattens `results.failed_checks[]`, maps `check_id`, `check_name`, `file_path`, first line of `file_line_range`, uses reported severity when present and medium otherwise, throws when no checkov result shape is present. verify: `pnpm exec vitest run src/core/parsers/checkov.test.ts`
13. **T7 · hadolint parser module, test and registration.** depends on: T1. files: `src/core/parsers/hadolint.ts`, `src/core/parsers/hadolint.test.ts`, `src/core/parsers/index.ts`. est: 8-12 min — one parser module, one synthetic fixture test, one registration; no installs/network. acceptance: `parseHadolint` parses the JSON array of `{file, line, code, level, message}`, maps error to high, warning to medium, info to low, style to info, uses `code` as rule and stores `file`/`line`, throws on non-JSON or non-array input. verify: `pnpm exec vitest run src/core/parsers/hadolint.test.ts`
14. **T8 · zap parser module, test and registration.** depends on: T1. files: `src/core/parsers/zap.ts`, `src/core/parsers/zap.test.ts`, `src/core/parsers/index.ts`. est: 8-12 min — one parser module, one synthetic fixture test, one registration; no installs/network. acceptance: `parseZap` extracts the JSON object from surrounding progress text, maps `site[].alerts[].instances[]` where `riskcode` and `cweid` are JSON strings, coercing `Number(riskcode)` 3/2/1/0 to high/medium/low/info, uses pluginid as rule, instance uri as url, `Number(cweid)` as `CWE-<id>` when greater than zero, and throws when no ZAP report object is found; fixture uses string values. verify: `pnpm exec vitest run src/core/parsers/zap.test.ts`
15. **T9 · bandit adapter manifest and tests.** depends on: T2. files: `plugins/bandit/plugin.json`, `plugins/bandit/index.test.ts`, `src/core/tools.test.ts`. est: 10-14 min — one manifest, one adapter test file, one count/test-name assertion update; no installs/network. acceptance: manifest validates with `PluginManifestSchema`; id `bandit`, capability sast, targets path, binary `bandit`, parser `bandit-json`, `argv` is `bandit -r -f json -q -- {target}`, findings exit codes include 0 and 1, `links` (homepage `https://bandit.readthedocs.io`, repository `https://github.com/PyCQA/bandit`, license `Apache-2.0`), `valueAdd`, `install.hint` `pipx install bandit`; fixture test parses synthetic bandit JSON through `parseOutput`; a test asserting `withTargetSeparator(argv)` after substitution leaves this argv unchanged with no stray `--`; `src/core/tools.test.ts:91` is updated from 7 to 15 and its test name to "all fifteen built-ins carry an https homepage and a non-empty valueAdd"; integration test is skipped when `binaryAvailable("bandit")` is false and asserts `bandit --version` status is in declared `exitCodes.findings`. verify: `pnpm exec vitest run plugins/bandit && node -e "const t=require('fs').readFileSync('src/core/tools.test.ts','utf8'); process.exit(t.includes('toHaveLength(15)') && t.includes('all fifteen built-ins') ? 0 : 1)"`
16. **T10 · gosec adapter manifest and tests.** depends on: none. files: `plugins/gosec/plugin.json`, `plugins/gosec/index.test.ts`. est: 8-12 min — one manifest plus one adapter test file, one focused vitest; no installs/network. acceptance: manifest validates; id `gosec`, capability sast, targets path, binary `gosec`, parser `sarif` (shared, no new parser id), `cwd: "target"`, `argv` is `gosec -fmt=sarif ./...`, findings exit codes include 0 and 1, `links` (homepage `https://securego.io`, repository `https://github.com/securego/gosec`, license `Apache-2.0`), `valueAdd`, `install.hint`; fixture test parses a synthetic SARIF document through `parseOutput("sarif", ...)`; integration test skips without `binaryAvailable("gosec")` and asserts version status in declared findings codes. verify: `pnpm exec vitest run plugins/gosec`
17. **T11 · njsscan adapter manifest and tests.** depends on: T3. files: `plugins/njsscan/plugin.json`, `plugins/njsscan/index.test.ts`. est: 8-12 min — one manifest plus one adapter test file, one focused vitest; no installs/network. acceptance: manifest validates; id `njsscan`, capability sast, targets path, binary `njsscan`, parser `njsscan-json`, argv `njsscan --json -- {target}`, findings exit codes include 0 and 1, `links` (homepage `https://github.com/ajinabraham/njsscan`, repository same, license `LGPL-3.0`), `valueAdd`, `install.hint` `pipx install njsscan`; fixture and skipped integration tests as above. verify: `pnpm exec vitest run plugins/njsscan`
18. **T12 · trufflehog adapter manifest and tests.** depends on: T4. files: `plugins/trufflehog/plugin.json`, `plugins/trufflehog/index.test.ts`. est: 8-12 min — one manifest plus one adapter test file, one focused vitest; no installs/network. acceptance: manifest validates; id `trufflehog`, capability secrets, targets path, binary `trufflehog`, parser `trufflehog-jsonl`, argv `trufflehog filesystem --json --no-verification --fail {target}`, findings exit codes include 0 and 183, `links` (homepage `https://trufflesecurity.com/trufflehog`, repository `https://github.com/trufflesecurity/trufflehog`, license `AGPL-3.0`), `valueAdd` states secrets are redacted in findings and kept only in evidence; fixture test asserts no raw secret in findings; integration test skips without the binary. verify: `pnpm exec vitest run plugins/trufflehog`
19. **T13 · grype adapter manifest and tests.** depends on: T5. files: `plugins/grype/plugin.json`, `plugins/grype/index.test.ts`. est: 8-12 min — one manifest plus one adapter test file, one focused vitest; no installs/network. acceptance: manifest validates; id `grype`, capabilities dependencies and container, targets path, binary `grype`, parser `grype-json`, argv `grype dir:{target} -o json`, findings exit codes [0], `links` (homepage `https://anchore.com/opensource/`, repository `https://github.com/anchore/grype`, license `Apache-2.0`), `valueAdd` names the database download, `install.hint`; fixture and skipped integration tests. verify: `pnpm exec vitest run plugins/grype`
20. **T14 · checkov adapter manifest and tests.** depends on: T6. files: `plugins/checkov/plugin.json`, `plugins/checkov/index.test.ts`. est: 8-12 min — one manifest plus one adapter test file, one focused vitest; no installs/network. acceptance: manifest validates; id `checkov`, capability iac, targets path, binary `checkov`, parser `checkov-json`, argv `checkov --directory={target} -o json`, findings exit codes include 0 and 1, `links` (homepage `https://www.checkov.io`, repository `https://github.com/bridgecrewio/checkov`, license `Apache-2.0`), `valueAdd`, `install.hint` `pipx install checkov`; a test asserting `withTargetSeparator(argv)` after substitution equals the intended command with no stray `--`; fixture and skipped integration tests. verify: `pnpm exec vitest run plugins/checkov`
21. **T15 · hadolint adapter manifest and tests.** depends on: T7. files: `plugins/hadolint/plugin.json`, `plugins/hadolint/index.test.ts`. est: 8-12 min — one manifest plus one adapter test file, one focused vitest; no installs/network. acceptance: manifest validates; id `hadolint`, capability iac, targets path, binary `hadolint`, parser `hadolint-json`, `cwd: "target"`, argv `hadolint --format json Dockerfile`, findings exit codes include 0 and 1, `links` (homepage `https://hadolint.github.io/hadolint/`, repository `https://github.com/hadolint/hadolint`, license `GPL-3.0`), `valueAdd` states it scans a target-root Dockerfile and is not default-enabled; acceptance documents that on a target without a root Dockerfile it exits non-zero with empty stdout and surfaces as `plugin-parse-error` with scan exit 1; fixture and skipped integration tests. verify: `pnpm exec vitest run plugins/hadolint`
22. **T16 · zap-baseline DAST adapter manifest and tests.** depends on: T8. files: `plugins/zap-baseline/plugin.json`, `plugins/zap-baseline/index.test.ts`. est: 10-14 min — one manifest plus one adapter test file, one focused vitest; no installs/network. acceptance: manifest validates; id `zap-baseline`, capability dast, targets url, binary zap-baseline.py, parser `zap-json`, `exclusive: true`, argv `zap-baseline.py -J /dev/stdout -t{target}`, findings exit codes include 0, 1, 2, `links` (homepage `https://www.zaproxy.org/`, repository `https://github.com/zaproxy/zaproxy`, license `Apache-2.0`), `valueAdd` names the passive baseline, allow-active guard and Docker/zaproxy/network requirement, `install.hint` explains installing ZAP/zaproxy Python plus Docker (or a local ZAP install) and putting its script on PATH; fixture test parses synthetic string-valued ZAP JSON via `parseOutput`; a test asserting `withTargetSeparator(argv)` after substitution equals the intended command with no stray `--`; integration test skips when `binaryAvailable("zap-baseline.py")` is false and asserts `zap-baseline.py -h` (exit 0, not `--version`) status is in declared findings codes; an assertion confirms the manifest targets only url and is exclusive. verify: `pnpm exec vitest run plugins/zap-baseline`
23. **T17 · Enable bandit and njsscan by default.** depends on: T9, T10, T11. files: `openscan.config.json`. est: 2-5 min — one JSON edit and one node check, no installs/network. acceptance: `plugins.enable` keeps semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei and adds bandit and njsscan; gosec, trufflehog, grype, checkov, hadolint and zap-baseline are absent from enable. verify: `node -e "const c=require('./openscan.config.json'); const e=c.plugins.enable; process.exit(['semgrep','gitleaks','trivy','osv-scanner','pnpm-audit','nuclei','bandit','njsscan'].every(x=>e.includes(x)) && !['gosec','trufflehog','grype','checkov','hadolint','zap-baseline'].some(x=>e.includes(x)) ? 0 : 1)"`
24. **D1 · Doctor report module and tests.** depends on: none. files: `src/core/doctor.ts`, `src/core/doctor.test.ts`. est: 10-14 min — one source module plus one test file, one focused vitest; no installs/network. acceptance: exports `DoctorRow` and `buildDoctorReport(plugins, probe?)`; rows are sorted by id and carry id, name, kind, state, enabled (state not disabled), version, versionSource, binaries, missingBinaries, installHint when declared, homepage when declared; uses `resolveToolVersion`/`toolInfoOf` from `src/core/tools.ts`; an injected probe is never called for a plugin whose first binary is absent (test asserts the spy has zero calls); never spawns or installs. verify: `pnpm exec vitest run src/core/doctor.test.ts`
25. **D2 · Wire the doctor CLI subcommand and tests.** depends on: D1. files: `src/cli.ts`, `src/cli.test.ts`. est: 8-12 min — one CLI edit plus one test extension, one focused vitest; no installs/network. acceptance: `main(["doctor", "--json"], root)` resolves to 0 and prints a JSON array of doctor rows; `main(["doctor"], root)` resolves to 0 and prints a table with a header naming plugin, state, version and binaries; help text lists `doctor [--json]`; unknown flags are not required. verify: `pnpm exec vitest run src/cli.test.ts`
26. **D3 · Write docs/tools.md complete catalogue.** depends on: T12, T13, T14, T15, T16, T17, D1. files: `docs/tools.md`. est: 8-12 min — one new markdown table and one node check, no installs/network. acceptance: table columns tool, capability, binary, install hint, parser, default enabled; every adapter id and `lab` appears; default-enabled column matches `openscan.config.json` (semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei, bandit, njsscan yes with nuclei requiring allow-active; gosec, trufflehog, grype, checkov, hadolint, zap-baseline no; lab via `--plugin`); documents network/database notes (including ZAP's Docker/zaproxy requirement and first-run network) and `doctor`. verify: `node -e "const t=require('fs').readFileSync('docs/tools.md','utf8'); const ids=['semgrep','gitleaks','trivy','osv-scanner','pnpm-audit','nuclei','lab','bandit','gosec','njsscan','trufflehog','grype','checkov','hadolint','zap-baseline']; process.exit(ids.every(x=>t.includes(x)) && t.includes('doctor') && t.includes('| tool |') ? 0 : 1)"`
27. **E1 · Release end-to-end script.** depends on: P2, D2. files: `src/e2e/release.e2e.ts`. est: 12-14 min — one standalone Node script driving real CLI subprocesses against the lab, offline; no installs/network. acceptance: runs from the repo root, uses `node` + `spawnSync` with argv arrays, writes JSON/SARIF/PDF to temp files; asserts the JSON report has 12 findings and 11 distinct `owasp` ids; locates `.openscan/runs/<runId>/run.json` and `trace.jsonl` from the report run id and asserts `run-start` and `run-end` events exist; asserts SARIF version `2.1.0` with 12 results and `runs[0].tool.driver.version === "1.0.0"`; asserts PDF starts `%PDF-1.4` and includes `%%EOF`; asserts `trace <runId>` exits 0 and prints `run-start` and `run-end`; asserts `doctor --json` exits 0 and lists `lab`, `doctor` exits 0, and `plugins validate templates/plugin` exits 0 with `ok`; prints one success line and exits non-zero on any failure. verify: `node src/e2e/release.e2e.ts`
28. **R1 · Packaging contents check script.** depends on: P1, P2, P3, P4, P5, T9, T10, T11, T12, T13, T14, T15, T16, D3. files: `src/release/pack-check.ts`. est: 12-14 min — one Node script, one pack into a temp directory, one tar listing; no installs/network. acceptance: runs `pnpm pack --pack-destination <temp>` with `spawnSync` argv array, lists the tarball with `tar -tzf`, strips the `package/` entry prefix and asserts presence of `LICENSE`, `README.md`, `CHANGELOG.md`, `src/cli.ts`, `openscan.config.json`, `THIRD-PARTY-NOTICES.md`, each built-in adapter's plugin manifest, `templates/plugin/plugin.json`, `templates/plugin/index.ts`, `templates/plugin/README.md`, `templates/plugin/index.test.ts`, `docs/tools.md`, `docs/release.md`; asserts the packaged `src/cli.ts` carries the executable mode bit; asserts absence of any entry matching `node_modules`, `.openscan`, `evidence/`, `targets/`, `src/**/*.test.ts`, `plugins/**/*.test.ts`, `src/e2e`; removes the temp directory and exits 0 or 1 with a named failure. verify: `node src/release/pack-check.ts`
29. **R2 · Add release checks to compliance.json verify.** depends on: E1, R1. files: `compliance.json`. est: 2-5 min — one JSON edit and one node check, no installs/network. acceptance: `verify` keeps the existing entries and appends `pnpm test:e2e` and `node src/release/pack-check.ts`; JSON remains valid with the existing `deploy` block untouched. verify: `node -e "const c=require('./compliance.json'); process.exit(Array.isArray(c.verify) && c.verify.includes('pnpm test:e2e') && c.verify.includes('node src/release/pack-check.ts') && c.verify.includes('pnpm test') ? 0 : 1)"`
30. **M1 · Update README for 1.0.0.** depends on: P1, P2, T12, T13, T14, T15, T16, T17, D2. files: `README.md`. est: 10-14 min — one documentation file and one node check, no installs/network. acceptance: adds the new adapters to the value-add and coverage tables, documents the default-enabled list as semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei, bandit and njsscan with gosec available but not default-enabled, documents the `doctor [--json]` command, documents `pnpm install`, `pnpm pack`, `pnpm run check:pack`, `pnpm test:e2e`, states the MIT licence with a `LICENSE` link, links `docs/tools.md` and `docs/release.md`, keeps the sentence that OpenScan is not certified against any standard, and introduces no certified/standard claim. verify: `node -e "const t=require('fs').readFileSync('README.md','utf8'); const needs=['doctor','MIT','bandit','gosec','njsscan','trufflehog','grype','checkov','hadolint','zap-baseline','docs/tools.md','not certified']; process.exit(needs.every(s=>t.includes(s)) && !/is certified|OWASP certified|certified standard/i.test(t) ? 0 : 1)"`
31. **M2 · Update docs/architecture.md.** depends on: T12, T13, T14, T15, T16, T17, D2. files: `docs/architecture.md`. est: 8-12 min — one documentation file and one node check, no installs/network. acceptance: pipeline and component text names the new parser ids, the eight new adapters, the shared sarif reuse for gosec, and the doctor command; the value-add table has a row for each new adapter and for doctor; JSON/SARIF/PDF report section unchanged in meaning. verify: `node -e "const t=require('fs').readFileSync('docs/architecture.md','utf8'); const needs=['bandit','gosec','njsscan','trufflehog','grype','checkov','hadolint','zap-baseline','bandit-json','grype-json','doctor']; process.exit(needs.every(s=>t.includes(s)) ? 0 : 1)"`
32. **M3 · Update docs/plugins.md.** depends on: T1, T4, T5, T6, T7, T8, T12, T13, T14, T15, T16, T17. files: `docs/plugins.md`. est: 8-12 min — one documentation file and one node check, no installs/network. acceptance: lists the built-in parser ids including the seven new ones and notes gosec uses shared `sarif`; adds licence notes for the new tools (bandit and gosec Apache-2.0, njsscan LGPL-3.0, trufflehog AGPL-3.0, grype Apache-2.0, checkov Apache-2.0, hadolint GPL-3.0, ZAP Apache-2.0); mentions `doctor` for checking installed tools. verify: `node -e "const t=require('fs').readFileSync('docs/plugins.md','utf8'); const needs=['bandit-json','njsscan-json','trufflehog-jsonl','grype-json','checkov-json','hadolint-json','zap-json','AGPL-3.0','GPL-3.0','LGPL-3.0','doctor']; process.exit(needs.every(s=>t.includes(s)) ? 0 : 1)"`
33. **M4 · Update THIRD-PARTY-NOTICES.md.** depends on: P1, T12, T13, T14, T15, T16, T17. files: `THIRD-PARTY-NOTICES.md`. est: 5-10 min — one documentation file and one node check, no installs/network. acceptance: adds rows for bandit (Apache-2.0), gosec (Apache-2.0), njsscan (LGPL-3.0), trufflehog (AGPL-3.0), grype (Apache-2.0), checkov (Apache-2.0), hadolint (GPL-3.0), ZAP (Apache-2.0); replaces the no-LICENSE note with a statement that OpenScan itself is MIT-licensed under `LICENSE`; keeps the redistributes-nothing statement. verify: `node -e "const t=require('fs').readFileSync('THIRD-PARTY-NOTICES.md','utf8'); const rows=[['bandit','Apache-2.0'],['gosec','Apache-2.0'],['njsscan','LGPL-3.0'],['trufflehog','AGPL-3.0'],['grype','Apache-2.0'],['checkov','Apache-2.0'],['hadolint','GPL-3.0'],['ZAP','Apache-2.0']]; process.exit(rows.every(([n,l])=>t.includes(n)&&t.includes(l)) && /OpenScan itself is MIT/.test(t) && !/no LICENSE file yet/.test(t) ? 0 : 1)"`
34. **M5 · Update AGENTS.md status section.** depends on: P2, D3. files: `AGENTS.md`. est: 5-10 min — one documentation file and one node check, no installs/network. acceptance: the stale mid-migration status bullets are replaced by the 1.0.0 release state naming `docs/openscan-release-plan.md`, `docs/tools.md`, the tool catalogue, `doctor`, and `TASKS.md` rows 6.x; the Safety and Lab sections stay; no stale line claiming only two framework modules exist remains. verify: `node -e "const t=require('fs').readFileSync('AGENTS.md','utf8'); process.exit(t.includes('1.0.0') && t.includes('docs/openscan-release-plan.md') && t.includes('doctor') && !t.includes('Only \`src/core/plugin.ts\` and \`src/core/owasp.ts\` exist') ? 0 : 1)"`
35. **M6 · Append TASKS.md rows 6.1–6.6.** depends on: E1, R2, M1, M2, M3, M4, M5. files: `TASKS.md`. est: 8-12 min — one markdown append and one checker run; no installs/network. acceptance: rows 1.1–4.8 are byte-identical to before; a new section `## Work package 2026-12-15 · OpenScan 1.0.0 all-inclusive release` appends rows 6.1–6.6 using the legend statuses, each with the gate output that passed, all `**done**`, with 6.6 the final gate row; `plan-state --require-complete` exits 0. verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
36. **F1 · Final release gate.** depends on: M6. files: none (gate only). est: 5-10 min — runs the complete release gate once; no edits, no installs/network. acceptance: root tests, typecheck, lab tests, e2e, pack check and plan-state all pass on the final tree; every row 6.1–6.6 is done. verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && node src/release/pack-check.ts && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
