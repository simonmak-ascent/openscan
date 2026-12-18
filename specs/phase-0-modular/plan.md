# Phase 0 · increment 1 — contract net, runner pipeline, model, file-size ratchet

Repository: `openscan` at HEAD `37ef918`. This is a **pure restructure**: no behaviour change,
no new runtime dependency, every frozen contract kept byte-identical.

## Decision

**Depth: cross-cutting** (contract harness, runner, model, tests, constants).

Increment 1 does five things, in this order:

- **D1 · Ratchet first.** A file-size test lands before any move, so every later task is
  measured against a shrinking allowlist instead of a promise. It scans every hand-written `.ts`
  file under `src` and `plugins` (the whole plugin tree, not just `plugins/_lib`).
- **D2 · Contract net.** CLI help/error transcripts and the file-size ratchet run in the root
  vitest suite. The lab-derived snapshots (JSON report, SARIF, trace event multiset, run-directory
  file set with modes, PDF hash) extend `src/e2e/release.e2e.ts`, which already scans the lab
  (`src/e2e/release.e2e.ts:72`, `src/e2e/release.e2e.ts:81-83`): the lab plugin itself spawns a
  nested `pnpm exec vitest` (`plugins/lab/index.ts:67-71`), so a second lab run inside `pnpm test`
  would double that cost for no extra coverage. The normalisers live in `src/e2e/contract.ts`,
  which the build does not ship (`tsconfig.build.json:12-36` includes `src/core/**` and
  `src/cli.ts`, not `src/e2e`).
- **D3 · Model before runner.** `src/core/model/finding.ts`, `src/core/model/normalize.ts` and
  `src/core/model/report.ts` are extracted first, with the old homes (`src/core/findings.ts`,
  `src/core/report/json.ts`) re-exporting, so the runner split starts from a stable import surface.
- **D4 · Runner split.** `src/core/runner.ts` becomes thin re-exports over **eight** modules in
  `src/core/run/`: `src/core/run/types.ts`, `src/core/run/exec.ts`, `src/core/run/argv.ts`,
  `src/core/run/preflight.ts`, `src/core/run/classify.ts`, `src/core/run/run-plugin.ts`,
  `src/core/run/scheduler.ts`, `src/core/run/run-scan.ts`. `src/core/runner.ts` stays the public
  entry. The exact final re-export set is `OPENSCAN_VERSION`; `ENV_ALLOWLIST`, `PROXY_ENV`,
  `ANON_ENV`, `childEnv`, `execCaptured`; the type `ExecOptions`; `withTargetSeparator`;
  `preflightPathTarget`; `previousFingerprints`, `runScan`; and the types `RunnerOptions`,
  `PluginOutcome`, `PluginRunResult`, `RunResult`. Evidence for the surface: 28 files import from
  `src/core/runner.ts` today — 23 plugin tests import `withTargetSeparator` (e.g.
  `plugins/bandit/index.test.ts:8`), `src/cli.ts:31` imports `runScan`,
  `src/core/report/json.ts:9` and `src/core/report/report.test.ts:4` import `RunResult`,
  `src/core/report/sarif.ts:10` imports `OPENSCAN_VERSION`, and `src/core/runner.test.ts:9-16`
  imports the test surface.
- **D5 · Tests move with their modules.** Each move task copies one block of
  `src/core/runner.test.ts` to its destination and deletes it from the source in the same change,
  so no test runs twice. Acceptance is per moved describe: the multiset of `it(` titles in the
  source range equals the multiset in the destination file. New tests live in new describes and
  are not part of that comparison. `src/core/runner.test.ts` is deleted when its last block moves.
- **D6 · Constants per owner.** Hard-coded parameters exposed by the split get names in the module
  that uses them (see Q5). Values do not change. There is no shared constants file.
- **D7 · Frozen contracts.** CLI messages and exit codes, JSON/SARIF/PDF bytes, trace events, the
  run-directory layout, manifest v1, and the lab's 12 findings / 11 distinct OWASP ids
  (`src/e2e/release.e2e.ts:81-83`) are unchanged. Any task that would change one is rejected at
  review.

**Follow-ups (not rows, explicitly out of this increment):** the CLI split into `src/cli/`; the
docs-validator split (`src/docs-pages.ts`, `src/docs-site.ts`); planner/executor separation;
policy grants; a validated `ScanReport` schema. Each is named in the TASKS package header but is
not a task here.

## Open questions

Every question is answered from the tree; two details are marked unverified with the command
that settles them.

**Q1 · Where do the lab-derived snapshots run: root suite or e2e?**
Decision: e2e. Evidence: `src/e2e/release.e2e.ts:72` already builds the lab scan,
`src/e2e/release.e2e.ts:81-83` already asserts 12 findings and 11 OWASP ids, and
`src/e2e/release.e2e.ts:85` already has the run directory; the lab plugin runs a nested
`pnpm exec vitest` (`plugins/lab/index.ts:67-71`) and the root suite excludes `targets`
(`vitest.config.ts:5`), so a second run in `pnpm test` would be a duplicated, heavier path. The
lab plugin is `exclusive` (`plugins/lab/plugin.json:24`) and declares no `env`
(`plugins/lab/plugin.json:1-25`), so `childEnv` (`src/core/runner.ts:214-227`) strips `VITEST*`
from the nested run.

**Q2 · Does `Severity` move out of `src/core/plugin.ts`?**
Decision: no. `src/core/plugin.ts:3` is its definition and `src/core/plugin.ts:158` uses it in
`RawFinding`; `src/core/findings.ts:11` imports it. `src/core/model/finding.ts` re-exports it, so
`import type { Severity } from "./model/finding.ts"` works, with one owner.

**Q3 · Does moving `ScanReport` into `src/core/model/report.ts` create a runtime cycle with `src/core/report/asvs.ts`?**
Decision: no. `src/core/report/asvs.ts:15` imports `ScanReport` as a type and
`src/core/report/asvs.ts:75` uses it; `src/core/report/json.ts:10` imports `buildAsvsCoverage` at
runtime. After the move the only runtime edge stays from `src/core/report/json.ts` to
`src/core/report/asvs.ts`; `src/core/model/report.ts` has no runtime imports.

**Q4 · How is the 830-line `src/core/runner.test.ts` partitioned?**
Decision: by block, one destination per range, no overlaps, shared fixtures in one helper module.
`src/core/runner.test.ts:1-86` becomes `src/core/run/test-helpers.ts`. Every remaining range is
assigned exactly once:

| Source range in `src/core/runner.test.ts` | Destination |
|---|---|
| 87-157 | `src/core/run/exec.test.ts` |
| 158-394 | `src/core/run/run-scan.test.ts` |
| 395-502 | `src/core/run/run-scope.test.ts` |
| 504-509 | `src/core/run/argv.test.ts` |
| 510-527 | `src/core/run/preflight.test.ts` |
| 528-532 | `src/core/run/parse.test.ts` |
| 533-560 | `src/core/run/preflight.test.ts` |
| 561-577 | `src/core/run/argv.test.ts` |
| 578-594 | `src/core/run/preflight.test.ts` |
| 595-607 | `src/core/run/argv.test.ts` |
| 608-734 | `src/core/run/parse.test.ts` |
| 735-829 | `src/core/run/run-plugin.test.ts` |

The ranges are contiguous from 87 to 829; line 503 is the `runner hardening` describe opener and
line 830 its closer, re-created per destination file. Each destination stays under 400 lines
because the fixtures are shared, not copied.

**Q5 · Which constants move, and where?**
Decision, by owning module after the split:
`src/core/run/exec.ts` — `KILL_GRACE_MS` (`src/core/runner.ts:48`), default caps and timeout
(`src/core/runner.ts:245-247`) as `DEFAULT_MAX_STDOUT_BYTES`, `DEFAULT_MAX_STDERR_BYTES`,
`DEFAULT_TIMEOUT_MS`;
`src/core/run/classify.ts` — `PARSE_TIMEOUT_MS` (`src/core/runner.ts:49`), `STDERR_TAIL_CHARS`
(the `2_000` literal at `src/core/runner.ts:537` and `src/core/runner.ts:584`);
`src/core/run/argv.ts` — the `"--"` separator (`src/core/runner.ts:59`), the placeholder names and
regex (`src/core/runner.ts:448-458`);
`src/core/run/preflight.ts` — `WALK_LIMIT` (`src/core/runner.ts:50`);
`src/core/run/run-plugin.ts` — the evidence file names (`src/core/runner.ts:353-355`) and the
`OPENSCAN_*` child env names (`src/core/runner.ts:424-428`).
`ENV_ALLOWLIST`, `PROXY_ENV` and `ANON_ENV` are already named (`src/core/runner.ts:46`,
`src/core/runner.ts:206`, `src/core/runner.ts:209`) and move unchanged.

**Q6 · Are the run-directory modes stable enough to snapshot?**
Decision: yes, with one computed expectation, captured before the AI section writes into the run
directory. OpenScan writes 0700 directories and 0600 files (`src/core/evidence.ts:84-99`,
`src/core/evidence.ts:122-134`), already asserted by `src/core/evidence.test.ts:32` and
`src/core/evidence.test.ts:42`. The one file written by the lab itself (`plugins/lab/index.ts:66-71`)
uses `fs.writeFileSync`'s default mode, i.e. `0o666 & ~umask`; the golden stores `<umask>` for that
entry and the test asserts it equals `(0o666 & ~process.umask()).toString(8)`. `ai explain` writes
the run's ai/annotations.json and ai/summary.md into the same run directory
(`src/e2e/release.e2e.ts:176-178`), so the listing is taken at
`src/e2e/release.e2e.ts:113-115`, before the AI provider section starts at
`src/e2e/release.e2e.ts:129`.

**Q7 · What exactly does the trace snapshot normalise?**
Decision: strip `at` and `seq` (`src/core/trace.ts:26-32`), any `data.durationMs`, and
`preflight.data.version` when it equals a binary-sourced tool version. `preflight` records
`version: toolVersion ?? plugin.manifest.version` (`src/core/runner.ts:418-422`) from the probed
inventory (`src/core/runner.ts:792`), so a Node bump would otherwise fail the golden. Keep every
other field, including messages, `error`, `reason`, `findings`, `limit`. `TraceWriter` already caps
strings at 500 characters (`src/core/trace.ts:34`, `src/core/trace.ts:76-78`). The snapshot is a
sorted array (a multiset: duplicates are kept).

**Q8 · Is the lab report deterministic (ids, severities, order)?**
Decision: yes for the fields we keep, with two fields deliberately normalised.
`newSinceBaseline` depends on `.openscan/runs` history and the checkout
(`src/core/findings.ts:228`, `src/core/runner.ts:721-760`), so `normaliseReport` removes it (the
chosen option: the e2e keeps running against the repo root, whose plugin registry and paths the
other assertions rely on). The binary-probed tool version is normalised as in Q7
(`src/core/tools.ts:58-61`, `src/core/tools.ts:17`). Everything else is deterministic:
`buildReport` sorts findings with `compareRelevance` (`src/core/report/json.ts:72`), and the lab
plugin relativises test-file paths against the target before the fingerprint is computed
(`plugins/lab/index.ts:50-53`), so ids do not depend on the checkout path. The e2e already pins
the counts (`src/e2e/release.e2e.ts:81-83`). The normaliser then sorts `findings` by `id`: the
removed field is the last comparator key (`src/core/relevance.ts:35-37`), so keeping the relevance
order would keep the golden run-history dependent. SARIF `runs[].tool.driver.rules` are sorted by
`id` and `runs[].results` by `partialFingerprints.openscanFingerprint` for the same reason. The
normaliser never changes a finding's `id`, `severity` or `rule` (asserted by its unit test).

**Q9 · Will adding e2e assertions push `src/e2e/release.e2e.ts` over 400 lines?**
Unverified. Settled by `pnpm exec vitest run src/structure/file-size.test.ts`. Mitigation is
already in the design: the normalisers and the golden comparison helper live in
`src/e2e/contract.ts`; the e2e gains imports and a handful of calls.

**Q10 · Is `src/docs-site.test.ts` over 400 lines?**
Unverified. It is not among the seven measured offenders in the brief, so it is expected under the
limit. Settled by the first run of `src/structure/file-size.test.ts`; if it reports the file, it is
added to the allowlist with its measured cap and removed when the docs split lands.

## File-by-file change list

New files are tagged with the task that creates them.

### Contract net (root suite)

- `src/structure/file-size.test.ts` *(22.1)* — scans every `.ts` file under `src` and `plugins`
  (skipping `node_modules`, `dist`, `.openscan`, `targets`), counts lines, and fails when a file
  over 400 is not allowlisted, an allowlisted file exceeds its cap, an allowlisted file is at or
  under 400 (stale entry) or an allowlisted path no longer exists. Contains a pure `violations()`
  function with in-memory fixtures so its own logic is tested.
- `src/contract/cli-transcript.test.ts` *(22.2)* — golden `{code, stdout, stderr}` for 11
  invocations of `main()` (`src/cli.ts:764`): bare help, unknown command, `scan` without
  `--target`, unknown preset, `--preset` with `--plugin`, unknown plugin, unknown format,
  `plugins validate` without a directory, `trace` without a run id, `compare` with one run id,
  `ai` without a subcommand. Uses a temp root with a targets/demo/target.json fixture (same shape
  as `src/cli.test.ts:78-103`) and spies on both streams (extending the stdout pattern at
  `src/cli.test.ts:105-117`). The help body is a literal, not `help()` itself, or the test could
  not fail.

### Contract net (e2e)

- `src/e2e/contract.ts` *(22.3)* — pure normalisers `normaliseReport`, `normaliseSarif`,
  `normaliseTrace`, `normaliseRunDir`, `normalisePdf`, plus
  `checkGolden(name, actual, fail: (message: string) => void)` which reads the golden under
  `src/e2e/golden` and reports a mismatch through the callback the e2e passes in (it cannot reach
  the e2e's module-local `fail`). `normaliseReport` removes `newSinceBaseline` and then sorts
  findings by `id`; `normaliseSarif` sorts rules by `id` and results by fingerprint.
- `src/e2e/contract.test.ts` *(22.3)* — unit tests for the normalisers: runId replaced;
  `durationMs` zeroed; target path replaced; `newSinceBaseline` removed while `corroboration` is
  kept; every finding `id`, `severity` and `rule` unchanged and the findings sorted by `id`; a binary-sourced
  `tools[].version` replaced but a manifest-sourced one kept (the negative control); trace
  `at`/`seq`/`durationMs` gone while `error`/`reason`/`findings` survive, and a binary
  `preflight.version` replaced while a manifest one is kept; run-dir modes kept as octal strings;
  the PDF hash is stable under equal-length placeholder replacement and changes when a finding
  line changes.
- `src/e2e/golden/lab-report.json` *(22.4)*, `src/e2e/golden/lab-report.sarif.json` *(22.4)*,
  `src/e2e/golden/lab-trace.json` *(22.5)*, `src/e2e/golden/lab-run-dir.json` *(22.5)*,
  `src/e2e/golden/lab-report.pdf.sha256` *(22.5)* — the five golden files, generated once with
  `CONTRACT_UPDATE=1 pnpm test:e2e`, read and reviewed before being committed, then asserted by
  the plain run.

### Model

- `src/core/model/finding.ts` *(22.6)* — `SEVERITIES` (`src/core/findings.ts:14`),
  `FindingLocation` (`src/core/findings.ts:16`), `Finding` (`src/core/findings.ts:23`), and a
  re-export of `Severity` from `src/core/plugin.ts:3`.
- `src/core/model/normalize.ts` *(22.7)* — `cwesFrom` (`src/core/findings.ts:49`), the severity
  vocabulary and table (`src/core/findings.ts:87-177`), `fingerprint` (`src/core/findings.ts:182`),
  `NormaliseOptions`, `normaliseFinding` (`src/core/findings.ts:195`), `normaliseFindings`
  (`src/core/findings.ts:233`), `dedupeFindings` (`src/core/findings.ts:245`).
- `src/core/model/report.ts` *(22.8)* — `PluginSummary` and `ScanReport`
  (`src/core/report/json.ts:13-37`).

### Runner

- `src/core/run/types.ts` *(22.15)* — `RunnerOptions` (`src/core/runner.ts:149-174`),
  `PluginOutcome` (`src/core/runner.ts:176`), `PluginRunResult` (`src/core/runner.ts:185`),
  `RunResult` (`src/core/runner.ts:196`).
- `src/core/run/exec.ts` *(22.9)* — `ENV_ALLOWLIST` (`src/core/runner.ts:46`), `PROXY_ENV`
  (`src/core/runner.ts:206`), `ANON_ENV` (`src/core/runner.ts:209`), `childEnv`
  (`src/core/runner.ts:214`), `killTree` (`src/core/runner.ts:229`), `ExecOptions`
  (`src/core/runner.ts:140`), `execCaptured` (`src/core/runner.ts:240`), `KILL_GRACE_MS`
  (`src/core/runner.ts:48`).
- `src/core/run/argv.ts` *(22.10)* — `withTargetSeparator` (`src/core/runner.ts:56`) plus
  `substitutePlaceholders`, extracted from the inline closure at `src/core/runner.ts:448-462`
  (single pass, unknown placeholder → empty string).
- `src/core/run/preflight.ts` *(22.11)* — `WALK_LIMIT` (`src/core/runner.ts:50`),
  `insideAnyNodeModules` (`src/core/runner.ts:65`), `workspaceStoreRoot` (`src/core/runner.ts:70`),
  `preflightPathTarget` (`src/core/runner.ts:89`).
- `src/core/run/classify.ts` *(22.12)* — the command branch (`src/core/runner.ts:441-589`) minus
  spawning and evidence writes: `classifyCommandResult({pluginId, spec, execResult, context,
  parseTimeoutMs}) → {outcome, raw, parse?}` where `parse` is the exact payload currently passed
  to `trace.write("parse", ...)` (including the timeout partial retry at
  `src/core/runner.ts:497-526` and the limit tags at `src/core/runner.ts:521-525`,
  `src/core/runner.ts:572-576`), plus `classifyCodeOutcome` for the timeout/aborted/findings/ok
  decision at `src/core/runner.ts:666-680`.
- `src/core/run/run-plugin.ts` *(22.13)* — `runPlugin` (`src/core/runner.ts:340-715`) with the
  classification delegated to `src/core/run/classify.ts`, the argv to `src/core/run/argv.ts`, the
  spawner to `src/core/run/exec.ts`; it keeps preflight state, scope refusal, child env, code-plugin
  import, evidence writes and normalise/dedupe/trace.
- `src/core/run/scheduler.ts` *(22.14)* — the batch/exclusive loop (`src/core/runner.ts:838-876`)
  as `runSchedule(plugins, concurrency, runOne)`; results stay in input order.
- `src/core/run/run-scan.ts` *(22.16)* — `previousFingerprints` (`src/core/runner.ts:721-760`) and
  `runScan` (`src/core/runner.ts:763-887`): composition, run paths, meta, baseline, persistence,
  prune.
- `src/core/version.ts` *(22.15)* — `OPENSCAN_VERSION` (`src/core/runner.ts:43`), re-exported by
  `src/core/runner.ts`; `src/core/report/sarif.ts:10` imports it from the new home.

### Moved tests

- `src/core/run/test-helpers.ts` *(22.9, from `src/core/runner.test.ts:1-86`)* — `tempDir`,
  `cleanupScratch`, `manifest`, `fixture`, `options`, `sarifWithOneResult`; excluded from the build.
- `src/core/run/exec.test.ts` *(22.9, from `src/core/runner.test.ts:87-157`)*
- `src/core/run/run-scan.test.ts` *(22.16, from `src/core/runner.test.ts:158-394`)*
- `src/core/run/run-scope.test.ts` *(22.17, from `src/core/runner.test.ts:395-502`)*
- `src/core/run/argv.test.ts` *(22.10, from `src/core/runner.test.ts:504-509`,
  `src/core/runner.test.ts:561-577`, `src/core/runner.test.ts:595-607`, plus new pure tests for
  substitution and single-pass behaviour)*
- `src/core/run/preflight.test.ts` *(22.11, from `src/core/runner.test.ts:510-527`,
  `src/core/runner.test.ts:533-560`, `src/core/runner.test.ts:578-594`)*
- `src/core/run/parse.test.ts` *(22.12, from `src/core/runner.test.ts:528-532`,
  `src/core/runner.test.ts:608-734`)*
- `src/core/run/classify.test.ts` *(22.12; new focused cases on `ExecResult` literals: fatal code,
  undeclared code, findings code, timeout with partial output, parse error)*
- `src/core/run/run-plugin.test.ts` *(22.13, from `src/core/runner.test.ts:735-829`)*
- `src/core/run/scheduler.test.ts` *(22.14; fakes: exclusive runs alone, batch respects
  concurrency, result order equals input order)*

### Modified

- `src/core/runner.ts` *(22.9-22.16)* — shrinks task by task; after 22.16 it only re-exports the
  public names listed in D4.
- `src/core/findings.ts` *(22.6-22.7)* — re-exports the model names; keeps `FindingSummary` and
  `summariseFindings` (`src/core/findings.ts:64-85`).
- `src/core/report/json.ts` *(22.8)* — re-exports `PluginSummary`/`ScanReport`; imports them for
  `buildReport` (`src/core/report/json.ts:39`).
- `src/core/report/asvs.ts` *(22.8)* — `src/core/report/asvs.ts:15` imports `ScanReport` from
  `src/core/model/report.ts`.
- `src/core/report/sarif.ts` *(22.15)* — `src/core/report/sarif.ts:10` imports `OPENSCAN_VERSION`
  from `src/core/version.ts`.
- `docs/release.md` *(22.15)* — `docs/release.md:44` points at `src/core/version.ts` for
  `OPENSCAN_VERSION`.
- `src/e2e/release.e2e.ts` *(22.4-22.5)* — imports the normalisers and compares the JSON report,
  the SARIF document, the trace multiset, the run-directory listing and the PDF hash against the
  five goldens; it gains no new scan.
- `tsconfig.build.json` *(22.9)* — add `src/core/run/test-helpers.ts` to the `exclude` array
  (`tsconfig.build.json:37`) so the helper is not shipped.
- `TASKS.md` *(22.20, by the executor)* — append the package-22 rows below and mark them done with
  their gate outputs.

### Deleted

- `src/core/runner.test.ts` *(22.17)* after its last block has moved. Rollback: `git revert` the
  22.17 commit restores it.

### Untouched

`src/core/plugin.ts`, `src/core/evidence.ts`, `src/core/trace.ts`, `src/core/config.ts`, the
parsers, the plugins. No manifest, schema or report format changes.

## Test plan

**Layers, in the order they run.**

1. **Existing suite** (`pnpm test`) — must stay green after every task. Re-exports are the
   mechanism: `src/core/findings.test.ts`, `src/core/relevance.test.ts`,
   `src/core/ai/projection.test.ts` (`src/core/ai/projection.ts:7`) and
   `src/core/report/report.test.ts` keep importing from the old homes.
2. **Moved tests** — the files under `src/core/run` carry the blocks mapped in Q4. For each moved
   describe the multiset of `it(` titles in the source range equals the multiset in the
   destination, and the block is deleted from `src/core/runner.test.ts` in the same task, so no
   case is lost and none runs twice.
3. **New unit tests** — ratchet logic fixtures (22.1), CLI transcripts (22.2), normaliser
   properties and negative controls (22.3), classify branches (22.12), scheduler concurrency
   (22.14).
4. **Contract net** — `src/e2e/contract.ts` plus the five goldens, run by `pnpm test:e2e`.
5. **Full gate** — the matrix below.

**What the goldens normalise and what they never touch.**

| Golden | Normalised away | Preserved |
|---|---|---|
| `src/e2e/golden/lab-report.json` | `runId`, every `durationMs`, `newSinceBaseline`, the target's absolute path wherever it appears, `tools[].version` when `versionSource` is `binary` | finding `id`, `severity`, `rule`, `owasp`, `cwe`, evidence, `corroboration`, summary counts, manifest-sourced tool versions; the findings are re-sorted by `id` |
| `src/e2e/golden/lab-report.sarif.json` | absolute target paths in `artifactLocation.uri`, `runs[].properties.tools[].version` when `versionSource` is `binary` | `ruleId`, `level`, `message`, `partialFingerprints`, taxa, driver version, manifest-sourced tool versions; rules are sorted by `id` and results by fingerprint |
| `src/e2e/golden/lab-trace.json` | `at`, `seq`, `data.durationMs`, `preflight.data.version` when it equals a binary-sourced version | event name, plugin, and every other data field (messages, `error`, `reason`, `findings`, `limit`), manifest-sourced versions |
| `src/e2e/golden/lab-run-dir.json` | the lab-written vitest.json mode, recorded as `<umask>` | every path, every other file mode, every directory mode |
| `src/e2e/golden/lab-report.pdf.sha256` | the PDF is rendered from the id-sorted report; `runId`, the date derived from it (`src/core/report/pdf.ts:185-186`) and the target path are replaced same-length | the SHA-256 of every other byte, including finding text and layout |

**Negative controls (the plan is not accepted if any of these cannot fail).**

- A help string that gains one character fails the transcript.
- A report where a finding's severity changes fails `src/e2e/golden/lab-report.json`.
- A manifest-sourced tool version that changes is NOT normalised, so it fails the golden (the
  positive control is that a binary-sourced version is normalised).
- A trace that loses one event fails the multiset (it is an array, not a set).
- A run directory that gains one file fails `src/e2e/golden/lab-run-dir.json`.
- A PDF whose finding text changes fails `src/e2e/golden/lab-report.pdf.sha256`.
- A 401-line file without an allowlist entry fails the ratchet; an allowlisted file one line over
  its cap fails too.

**What the contract net cannot see.** The successful CLI stdout path (covered by the e2e scans);
adapter-specific parser output (covered by the parser unit tests). These gaps are unchanged by
this increment.

**Frozen counts.** The lab scan is 12 findings with 11 distinct OWASP ids
(`src/e2e/release.e2e.ts:81-83`); the lab suite is 21 tests; the manifest contract stays
`schemaVersion: 1`.

## Verification commands

The planner's session has no shell, so none of these were run here. Each is run by the executor,
and the output is recorded in the matching TASKS row.

| Command | What it proves |
|---|---|
| `pnpm exec vitest run src/structure/file-size.test.ts` | the ratchet passes and its allowlist is neither stale nor exceeded |
| `pnpm exec vitest run src/contract` | the CLI transcripts match the golden strings |
| `pnpm exec vitest run src/e2e/contract.test.ts` | the normalisers strip only the volatile fields and keep the rest |
| `pnpm exec vitest run src/core/run` | the moved and new runner tests are green |
| `pnpm exec vitest run src/core/findings.test.ts src/core/relevance.test.ts` | the model re-exports keep the old homes working |
| `pnpm typecheck` | no import or type broke, including the type-only model/report cycle |
| `pnpm test` | the whole root suite |
| `pnpm --filter owasp-lab test` | the lab's 21 tests |
| `pnpm test:e2e` | the release e2e plus the five contract goldens |
| `pnpm run check:pack` | the packed tarball still runs |
| `node scripts/check-docs-site.mjs` | docs smoke |
| `pnpm run check:ai-eval` | `self-test: PASS` |
| `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | the package is closed |
| `python3 ~/.config/opencode/bin/plan-gate.py specs/phase-0-modular/plan.md` | this plan passes its own gate |

The final gate is the parent's list, chained in 22.19:
`pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm run check:ai-eval`,
then `plan-state` in 22.20.

## Risks and rollback

| Risk | Mitigation | Rollback |
|---|---|---|
| The classify extraction changes trace bytes or finding text | `src/e2e/golden/lab-trace.json` keeps every field but `at`/`seq`/`durationMs` and binary versions; the moved partial/timeout tests run per task | `git revert` the single task commit |
| A model re-export hides a duplicate definition | each moved symbol is deleted from the old home in the same task; `pnpm typecheck` plus the old-home tests catch the rest | `git revert` |
| Splitting `src/core/runner.test.ts` loses a case | per-describe title multisets in Q4, one range per destination, moved and deleted in the same task | `git revert` restores the deleted file |
| The e2e golden is environment-sensitive (tool versions, baseline history, umask) | binary-sourced versions and `newSinceBaseline` are normalised and the findings re-sorted by `id`; the one umask-derived mode is computed, not recorded | delete the golden and regenerate with `CONTRACT_UPDATE=1` after a review |
| Adding to `src/e2e/release.e2e.ts` crosses 400 lines | normalisers live in `src/e2e/contract.ts`; the ratchet reports the count | move the remaining helper into `src/e2e/contract.ts` |
| The ratchet blocks a legitimate future large file | the allowlist is explicit and reviewed; a new entry is a conscious decision, never silent | lower or remove the entry in the same PR |
| The lab contract scan writes generated lab evidence | same as today's e2e (the target's evidence directory is gitignored) | `git clean` the generated directory |

No data migration, no destructive step outside the `src/core/runner.test.ts` deletion (rolled back
by `git revert`), and no generated artefact that is not reproducible from the source.

## Tasks

Package number: **22** (the next free one; `TASKS.md:269` opens package 21 and its last row is
`TASKS.md:280`). The table is the proposed `TASKS.md` block; the executor appends it in 22.20.
Statuses use the repo legend (`TASKS.md:5`): **ready** · **blocked by** `<row>`.

| # | task | gate that was run | status |
|---|---|---|---|
| 22.1 | File-size ratchet test over `src` and `plugins` with a shrinking allowlist | verify: `pnpm exec vitest run src/structure/file-size.test.ts` | **ready** |
| 22.2 | Golden CLI transcripts for help and 10 error paths | verify: `pnpm exec vitest run src/contract/cli-transcript.test.ts` | **blocked by 22.1** |
| 22.3 | Contract normalisers, negative controls and their unit tests | verify: `pnpm exec vitest run src/e2e/contract.test.ts` | **blocked by 22.2** |
| 22.4 | E2E lab JSON and SARIF goldens | verify: `pnpm test:e2e` | **blocked by 22.3** |
| 22.5 | E2E trace multiset, run-directory modes and PDF hash | verify: `pnpm test:e2e` | **blocked by 22.4** |
| 22.6 | `src/core/model/finding.ts` with `src/core/findings.ts` re-exports | verify: `pnpm exec vitest run src/core/findings.test.ts src/core/relevance.test.ts && pnpm typecheck` | **blocked by 22.5** |
| 22.7 | `src/core/model/normalize.ts` with `src/core/findings.ts` re-exports | verify: `pnpm exec vitest run src/core/findings.test.ts src/core/ai/projection.test.ts && pnpm typecheck` | **blocked by 22.6** |
| 22.8 | `src/core/model/report.ts` with `src/core/report/json.ts` re-exports | verify: `pnpm exec vitest run src/core/report/report.test.ts src/core/report/asvs.test.ts && pnpm typecheck` | **blocked by 22.7** |
| 22.9 | `src/core/run/exec.ts`, the shared `src/core/run/test-helpers.ts` and `src/core/run/exec.test.ts` | verify: `pnpm exec vitest run src/core/run/exec.test.ts && pnpm typecheck` | **blocked by 22.8** |
| 22.10 | `src/core/run/argv.ts` and `src/core/run/argv.test.ts` | verify: `pnpm exec vitest run src/core/run/argv.test.ts src/structure/file-size.test.ts` | **blocked by 22.9** |
| 22.11 | `src/core/run/preflight.ts` and `src/core/run/preflight.test.ts` | verify: `pnpm exec vitest run src/core/run/preflight.test.ts src/structure/file-size.test.ts` | **blocked by 22.10** |
| 22.12 | `src/core/run/classify.ts`, `src/core/run/classify.test.ts` and `src/core/run/parse.test.ts` | verify: `pnpm exec vitest run src/core/run/classify.test.ts src/core/run/parse.test.ts src/structure/file-size.test.ts && pnpm typecheck` | **blocked by 22.11** |
| 22.13 | `src/core/run/run-plugin.ts` and `src/core/run/run-plugin.test.ts` | verify: `pnpm exec vitest run src/core/run/run-plugin.test.ts src/structure/file-size.test.ts` | **blocked by 22.12** |
| 22.14 | `src/core/run/scheduler.ts` and `src/core/run/scheduler.test.ts` | verify: `pnpm exec vitest run src/core/run/scheduler.test.ts src/structure/file-size.test.ts` | **blocked by 22.13** |
| 22.15 | `src/core/run/types.ts`, `src/core/version.ts` and `docs/release.md` | verify: `pnpm typecheck && pnpm exec vitest run src/core/report/report.test.ts src/structure/file-size.test.ts` | **blocked by 22.14** |
| 22.16 | `src/core/run/run-scan.ts` and `src/core/run/run-scan.test.ts`; `src/core/runner.ts` becomes re-exports | verify: `pnpm exec vitest run src/core/run/run-scan.test.ts src/structure/file-size.test.ts plugins/bandit/index.test.ts src/cli.test.ts && pnpm typecheck` | **blocked by 22.15** |
| 22.17 | Move the scope tests and delete `src/core/runner.test.ts` | verify: `pnpm exec vitest run src/core/run/run-scope.test.ts src/structure/file-size.test.ts` | **blocked by 22.16** |
| 22.18 | Named constants in their owning modules, values unchanged | verify: `pnpm exec vitest run src/core/run && pnpm typecheck` | **blocked by 22.17** |
| 22.19 | Full verification gate over the final bytes | verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm run check:ai-eval` | **blocked by 22.18** |
| 22.20 | Review gate, TASKS rows and plan-state close | verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | **blocked by 22.19** |

The twenty tasks, each with its own verify:

1. **22.1 · File-size ratchet.** Create `src/structure/file-size.test.ts`: it scans every `.ts` file under `src` and `plugins`, counts lines, and enforces a 400-line limit against a shrinking allowlist.
   blocked by: none
   verify: `pnpm exec vitest run src/structure/file-size.test.ts`
   Acceptance: `LIMIT = 400`; the allowlist is seeded from the first run's own measurement (never hand-typed) for every file it reports over the limit, with each cap equal to its measured count (the brief measures seven offenders under `src`; `plugins` may add more, and the first run decides); a file over the limit without an entry, an allowlisted file over its cap, an allowlisted file at or under the limit, and a missing allowlisted path each fail with a named message; the pure `violations()` function is exercised on in-memory fixtures so the test's own logic is tested.
2. **22.2 · CLI transcripts.** Create `src/contract/cli-transcript.test.ts` with golden `{code, stdout, stderr}` for 11 invocations of `main()` (`src/cli.ts:764`): bare help, unknown command, `scan` without `--target`, unknown preset, `--preset` with `--plugin`, unknown plugin, unknown format, `plugins validate` without a directory, `trace` without a run id, `compare` with one run id, `ai` without a subcommand.
   blocked by: 22.1
   verify: `pnpm exec vitest run src/contract/cli-transcript.test.ts`
   Acceptance: exact stdout, exact stderr and the exit code per case; the help body is a literal copy, not `help()`; the temp root holds a targets/demo/target.json fixture only (same shape as `src/cli.test.ts:78-103`); both streams are captured (extending `src/cli.test.ts:105-117`); no case spawns a child.
3. **22.3 · Normalisers.** Create `src/e2e/contract.ts` with `normaliseReport`, `normaliseSarif`, `normaliseTrace`, `normaliseRunDir`, `normalisePdf` and `checkGolden(name, actual, fail)`, and `src/e2e/contract.test.ts` for them.
   blocked by: 22.2
   verify: `pnpm exec vitest run src/e2e/contract.test.ts`
   Acceptance: a finding's id, severity and rule survive `normaliseReport` and the findings come out sorted by `id`; `newSinceBaseline` is removed while `corroboration` is kept; a binary-sourced `tools[].version` becomes a placeholder while a manifest-sourced one is unchanged (the negative control); trace `at`/`seq`/`durationMs` are stripped while `error`/`reason`/`findings` survive, and a binary `preflight.version` is replaced while a manifest one is kept; run-dir modes stay as octal strings; the PDF hash is stable under same-length replacement and changes when a finding line changes; `checkGolden` takes the `fail` callback the e2e passes.
4. **22.4 · E2E report goldens.** Extend `src/e2e/release.e2e.ts` to compare the already-scanned JSON report and SARIF document against `src/e2e/golden/lab-report.json` and `src/e2e/golden/lab-report.sarif.json`.
   blocked by: 22.3
   verify: `pnpm test:e2e`
   Acceptance: the two goldens are generated once with `CONTRACT_UPDATE=1 pnpm test:e2e`, read and reviewed, then asserted by the plain run; the JSON golden keeps all 12 findings' ids and severities, re-sorted by `id`; the tool versions recorded are manifest-sourced only (binary-sourced ones are placeholders); no new scan is added (the JSON and SARIF scans at `src/e2e/release.e2e.ts:75` and `src/e2e/release.e2e.ts:93` are reused).
5. **22.5 · E2E trace, run-directory and PDF goldens.** Extend `src/e2e/release.e2e.ts` to compare the JSON run's trace multiset and run-directory listing (captured at `src/e2e/release.e2e.ts:113-115`, before the AI section at `src/e2e/release.e2e.ts:129`) and the PDF hash against `src/e2e/golden/lab-trace.json`, `src/e2e/golden/lab-run-dir.json` and `src/e2e/golden/lab-report.pdf.sha256`.
   blocked by: 22.4
   verify: `pnpm test:e2e`
   Acceptance: the trace multiset is a sorted array with duplicates; every directory mode is asserted 0700; every OpenScan-written file 0600; the lab-written vitest.json is the computed umask mode; the expected entries are the files run.json, findings.json, trace.jsonl, lab/stdout.log, lab/stderr.log, lab/plugin.log, lab/vitest.json and the directories `.`, lab, work, work/lab (`src/core/evidence.ts:84-114`, `src/core/runner.ts:353-355`, `plugins/lab/index.ts:66-71`); the PDF is rendered in-process with `renderPdf` from the report with findings sorted by `id` and binary-sourced tool versions placeholdered, and the hash replaces the runId, its derived date (`src/core/report/pdf.ts:185-186`) and the target path with same-length placeholders before hashing.
6. **22.6 · Model finding.** Create `src/core/model/finding.ts` with `SEVERITIES`, `FindingLocation`, `Finding` and a re-export of `Severity`, and make `src/core/findings.ts` re-export them.
   blocked by: 22.5
   verify: `pnpm exec vitest run src/core/findings.test.ts src/core/relevance.test.ts && pnpm typecheck`
   Acceptance: each symbol is defined once in the new file (`src/core/findings.ts:14`, `src/core/findings.ts:16`, `src/core/findings.ts:23`); `Severity` stays owned by `src/core/plugin.ts:3` and is re-exported, not redefined; no other file changes.
7. **22.7 · Model normalize.** Create `src/core/model/normalize.ts` with the severity table, `fingerprint`, `normaliseFinding(s)` and `dedupeFindings`; `src/core/findings.ts` keeps `FindingSummary`/`summariseFindings` (`src/core/findings.ts:64-85`) and re-exports the rest.
   blocked by: 22.6
   verify: `pnpm exec vitest run src/core/findings.test.ts src/core/ai/projection.test.ts && pnpm typecheck`
   Acceptance: `cwesFrom` (`src/core/findings.ts:49`), the severity table (`src/core/findings.ts:87-177`), `fingerprint` (`src/core/findings.ts:182`), `normaliseFinding` (`src/core/findings.ts:195`) and `dedupeFindings` (`src/core/findings.ts:245`) live in the new file; parser imports such as `src/core/parsers/bandit.ts:7` resolve unchanged.
8. **22.8 · Model report.** Create `src/core/model/report.ts` with `PluginSummary` and `ScanReport`; `src/core/report/json.ts` re-exports them, and `src/core/report/asvs.ts:15` imports the type from the model.
   blocked by: 22.7
   verify: `pnpm exec vitest run src/core/report/report.test.ts src/core/report/asvs.test.ts && pnpm typecheck`
   Acceptance: both types are defined once (`src/core/report/json.ts:13-37`) and re-exported from `src/core/report/json.ts`; no runtime import is added to `src/core/model/report.ts`; `buildReport` (`src/core/report/json.ts:39`) is unchanged.
9. **22.9 · run/exec and the shared test helpers.** Create `src/core/run/exec.ts` with the spawner, env allowlist, caps and process-group kill; create `src/core/run/test-helpers.ts` from `src/core/runner.test.ts:1-86`; move `src/core/runner.test.ts:87-157` to `src/core/run/exec.test.ts`; add the helper to the build exclude.
   blocked by: 22.8
   verify: `pnpm exec vitest run src/core/run/exec.test.ts && pnpm typecheck`
   Acceptance: `ENV_ALLOWLIST` (`src/core/runner.ts:46`), `childEnv` (`src/core/runner.ts:214`), `ExecOptions` (`src/core/runner.ts:140`), `execCaptured` (`src/core/runner.ts:240`) and `KILL_GRACE_MS` (`src/core/runner.ts:48`) are moved verbatim; `src/core/runner.ts` re-exports `ENV_ALLOWLIST`, `childEnv`, `execCaptured` and `ExecOptions`; the moved describe's `it(` titles match the source range; `src/core/run/test-helpers.ts` is listed in `tsconfig.build.json:37`'s exclude and is not emitted.
10. **22.10 · run/argv.** Create `src/core/run/argv.ts` with `withTargetSeparator` and `substitutePlaceholders`, switch `runPlugin` to it, move `src/core/runner.test.ts:504-509`, `src/core/runner.test.ts:561-577` and `src/core/runner.test.ts:595-607` to `src/core/run/argv.test.ts`, and add pure substitution tests.
    blocked by: 22.9
    verify: `pnpm exec vitest run src/core/run/argv.test.ts src/structure/file-size.test.ts`
    Acceptance: the separator (`src/core/runner.ts:56`) and the substitution (`src/core/runner.ts:448-462`) are moved; single-pass is proven (a target containing `{workDir}` is not re-expanded); an unknown placeholder becomes the empty string; `src/core/runner.ts` re-exports the separator; the moved titles match the source ranges.
11. **22.11 · run/preflight.** Create `src/core/run/preflight.ts` and move `src/core/runner.test.ts:510-527`, `src/core/runner.test.ts:533-560` and `src/core/runner.test.ts:578-594` to `src/core/run/preflight.test.ts`.
    blocked by: 22.10
    verify: `pnpm exec vitest run src/core/run/preflight.test.ts src/structure/file-size.test.ts`
    Acceptance: `WALK_LIMIT` (`src/core/runner.ts:50`), `insideAnyNodeModules` (`src/core/runner.ts:65`), `workspaceStoreRoot` (`src/core/runner.ts:70`) and `preflightPathTarget` (`src/core/runner.ts:89`) are moved verbatim; `preflightPathTarget` is re-exported from `src/core/runner.ts`; the moved titles match the source ranges.
12. **22.12 · run/classify and run/parse.** Create `src/core/run/classify.ts` as a pure classifier and `src/core/run/classify.test.ts`; move `src/core/runner.test.ts:528-532` and `src/core/runner.test.ts:608-734` to `src/core/run/parse.test.ts`; `runPlugin` delegates to the classifier.
    blocked by: 22.11
    verify: `pnpm exec vitest run src/core/run/classify.test.ts src/core/run/parse.test.ts src/structure/file-size.test.ts && pnpm typecheck`
    Acceptance: classification is pure (no spawn, no fs write); the returned `parse` payload is byte-for-byte the object currently passed to `trace.write("parse", ...)` (`src/core/runner.ts:516-526`, `src/core/runner.ts:559-563`, `src/core/runner.ts:569-577`); the timeout partial retry (`src/core/runner.ts:497-514`) and every `limit` tag are preserved; the moved titles match the source ranges; the focused cases cover fatal, undeclared, findings, timeout-with-partial and parse-error.
13. **22.13 · run/run-plugin.** Create `src/core/run/run-plugin.ts` with the one-plugin lifecycle and move `src/core/runner.test.ts:735-829` to `src/core/run/run-plugin.test.ts`.
    blocked by: 22.12
    verify: `pnpm exec vitest run src/core/run/run-plugin.test.ts src/structure/file-size.test.ts`
    Acceptance: preflight state, scope refusal, child env, code-plugin import and timeout, evidence, normalise/dedupe and trace live here (`src/core/runner.ts:340-715`); it imports the spawner, argv and classifier from their modules; the moved titles match the source range; `src/core/runner.ts` and `src/core/runner.test.ts` both fall under 400 lines here, so their allowlist entries are removed in this task.
14. **22.14 · run/scheduler.** Create `src/core/run/scheduler.ts` for the batch/exclusive loop (`src/core/runner.ts:838-876`) and `src/core/run/scheduler.test.ts` with fakes.
    blocked by: 22.13
    verify: `pnpm exec vitest run src/core/run/scheduler.test.ts src/structure/file-size.test.ts`
    Acceptance: an exclusive plugin runs alone, a batch fills to `concurrency`, results keep input order, and `runScan` calls the new function.
15. **22.15 · run/types and version.** Create `src/core/run/types.ts` and `src/core/version.ts`; update `src/core/runner.ts`, `src/core/report/sarif.ts` and `docs/release.md`.
    blocked by: 22.14
    verify: `pnpm typecheck && pnpm exec vitest run src/core/report/report.test.ts src/structure/file-size.test.ts`
    Acceptance: `RunnerOptions` (`src/core/runner.ts:149-174`), `PluginOutcome` (`src/core/runner.ts:176`), `PluginRunResult` (`src/core/runner.ts:185`) and `RunResult` (`src/core/runner.ts:196`) are defined once and re-exported; `OPENSCAN_VERSION` (`src/core/runner.ts:43`) is defined once in `src/core/version.ts`, re-exported from `src/core/runner.ts`, and imported by `src/core/report/sarif.ts:10`; the value is still `1.1.0`; `docs/release.md:44` names `src/core/version.ts` as the version source instead of `src/core/runner.ts`.
16. **22.16 · run/run-scan and the thin entry.** Create `src/core/run/run-scan.ts` with `previousFingerprints` and `runScan`, reduce `src/core/runner.ts` to the re-export set in D4, and move `src/core/runner.test.ts:158-394` to `src/core/run/run-scan.test.ts`.
    blocked by: 22.15
    verify: `pnpm exec vitest run src/core/run/run-scan.test.ts src/structure/file-size.test.ts plugins/bandit/index.test.ts src/cli.test.ts && pnpm typecheck`
    Acceptance: `previousFingerprints` (`src/core/runner.ts:721-760`) and `runScan` (`src/core/runner.ts:763-887`) are moved; `src/core/runner.ts` re-exports exactly the D4 set; the 23 plugin tests that import `withTargetSeparator` (e.g. `plugins/bandit/index.test.ts:8`), `src/cli.ts:31` and `src/core/report/report.test.ts:4` still pass; the moved titles match the source range; the ratchet stays green (the runner entries were already removed in 22.13).
17. **22.17 · Finish the split.** Move `src/core/runner.test.ts:395-502` to `src/core/run/run-scope.test.ts` and delete `src/core/runner.test.ts`.
    blocked by: 22.16
    verify: `pnpm exec vitest run src/core/run/run-scope.test.ts src/structure/file-size.test.ts`
    Acceptance: the moved titles match the source range; `src/core/runner.test.ts` is gone and its allowlist entry was removed in 22.13 (the ratchet's missing-path rule would also fail if one remained); the allowlist now holds only the CLI and docs offenders.
18. **22.18 · Constants.** Name the hard-coded parameters inside `src/core/run/exec.ts`, `src/core/run/classify.ts`, `src/core/run/argv.ts`, `src/core/run/preflight.ts` and `src/core/run/run-plugin.ts`, and assert them in their tests.
    blocked by: 22.17
    verify: `pnpm exec vitest run src/core/run && pnpm typecheck`
    Acceptance: the constants in Q5 are exported from their owning module; each test asserts its value, so a value change fails; the diff shows renames and literal-to-constant replacements only; no shared constants file is created.
19. **22.19 · Full gate.** Run the whole matrix over the final bytes.
    blocked by: 22.18
    verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm run check:ai-eval`
    Acceptance: every command exits 0 on the final bytes; the outputs are quoted in the TASKS row.
20. **22.20 · Review and close.** Build the review packet, dispatch `reviewer`, apply findings, append the package-22 rows to `TASKS.md` and close plan-state.
    blocked by: 22.19
    verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
    Acceptance: `reviewer` returns `REVIEW-VERDICT: ship` over the final bytes; findings are applied and the gate re-run; `plan-gate.py specs/phase-0-modular/plan.md` prints PASS; the package-22 rows are appended with their gate outputs and marked done; plan-state exits 0.
