# PERF increment — measured speed and resource work

Depth: **cross-cutting** (six subsystems, one benchmark harness, one docs update).

## Decision

Six independent workstreams, each shippable and provable on its own, in this order:

1. **Bench harness first** (`src/bench/`). Nothing in this increment is a performance claim
   until a command can fail on it. The harness is deterministic by construction: the fixture
   plugins are in-process code plugins that sleep fixed intervals and command adapters that
   emit fixed output, all driven locally with no network.
2. **Inventory once** (`src/core/tools.ts`, `src/core/run/run-scan.ts`, `src/cli.ts`). The
   inventory is built twice per scan today (`src/core/run/run-scan.ts:101`,
   `src/cli.ts:278`), and each entry spawns `spawnSync(binary, ["--version"])` with a 3 s cap
   (`src/core/tools.ts:34`, `src/core/tools.ts:28`). Build it once in the CLI, pass it into
   `runScan`, and memoise the default probe per binary so `report --targets` pays once per
   process instead of once per target.
3. **Stream evidence output** (`src/core/run/exec.ts`, `src/core/run/run-plugin.ts`). Today
   stdout/stderr are buffered whole (`src/core/run/exec.ts:80`, `:81`, `:134`–`:151`) and the
   evidence files are written only after the child exits (`src/core/run/run-plugin.ts:152`–`:158`).
   Stream chunks to the same files through the same 0600/O_EXCL/O_NOFOLLOW path
   (`src/core/evidence.ts:122`–`:148`) while enforcing the existing caps and truncation marker.
   Proven by byte identity plus a mid-run assertion, not by a timer.
4. **Run-level deadline** (`--max-duration <ms>`, `scan.budgetMs`, default 0 = off) on the one
   abort signal already threaded from `src/cli.ts:232` into `runScan`. Exit codes 0/1/2 are
   unchanged: a deadline-killed command plugin takes the existing timeout outcome, which already
   maps to exit 1 (`src/cli.ts:313`–`:323`). In-flight code plugins keep today's abort outcome
   (`plugin-aborted`, error) - the partial-parse path exists only in the command branch.
5. **Cross-target concurrency** for `report --targets` (`--target-concurrency <n>`, default 1)
   with a bounded pool that preserves input order. Per-target files are keyed by target id
   (`src/cli.ts:529`) and the index is sorted by id (`src/core/report/batch.ts:94`), so the
   artefacts stay deterministic; only stderr lines may interleave. Run pruning is deferred until
   the pool drains, because `pruneRuns` runs at the end of every scan
   (`src/core/run/run-scan.ts:170`) and keeps only the newest `max(keep,1)` runs
   (`src/core/evidence.ts:171`–`:172`).
6. **Incremental cache, conditional.** The exact key is assemblable (manifest sha256, tool
   version, argv, target content hash, scope flags, a settings digest, OpenScan version), and
   only `ok`/`findings` outcomes for path targets are ever stored. It ships only if the bench
   proves a win at the gate; otherwise the code is deleted and the numbers recorded.

**Gate philosophy.** Absolute timings are machine-dependent, so they are recorded, never gated.
Gated checks are (a) counted invariants that are deterministic (probe misses, spawned markers,
max concurrent scans, cache hits, bytes in the evidence file) and (b) *relative* timing ratios
only inside `pnpm run bench --self-test`, where a deliberately 2× slower variant must fail a
1.5× threshold and an identical variant must pass. That self-test is the proof the harness can
fail, and it is the only place a timing threshold decides an exit code in CI.
**A gate that misses its threshold ends in a documented drop, not a red build forever:** the
code is reverted and the gate is removed from the default set with its numbers in
`specs/perf-increment/results.md`, so `pnpm run bench` stays green either way.

**The ratchet is a hard constraint.** `src/structure/file-size.test.ts:6` sets LIMIT 400 and
`:12`–`:18` allowlists five files that may only shrink; `src/cli.ts` is allowlisted at 829 and is
exactly 829 lines. So every CLI change below is preceded by an extraction (T7), and
`src/core/run/run-plugin.ts` (391 lines today) has 9 lines of headroom.

**Not in scope:** consent, scope, plugin trust, public CLI message wording, exit-code semantics,
JSON/SARIF/PDF bytes, trace event names, run-dir layout, manifest v1, the lab's contract.
No new runtime dependency: `zod` stays the only one (`package.json:68`–`70`).

Each change still passes the repository's mandatory `reviewer` gate before it ships.

## Open questions

Every question below is resolved; where a sub-claim could not be checked in this session it is
marked **unverified** with what settles it.

**Q1 · Does the doubled inventory really spawn twice, and can the probe count be counted
deterministically?**
Yes, and yes. Both call sites exist: `src/core/run/run-scan.ts:101` and `src/cli.ts:278`; each
`ToolInfo` goes through `probeVersion`, which spawns `spawnSync(binary, ["--version"])`
(`src/core/tools.ts:34`) under a 3 s timeout (`src/core/tools.ts:28`). Counting is deterministic
without timing: `RunnerOptions` already has a test-injection precedent (`parseTimeoutMs`,
`src/core/run/types.ts:20`–`:21`), so the plan adds `probe?: VersionProbe` and a memo with
exported hit/miss stats; the bench gates `misses === distinct binaries`.

**Q2 · Where does `scan.budgetMs` live without breaking the strict config schema?**
In the scan block at `src/core/schema.ts:203`–`:213` (`.strict()`), as
`budgetMs: z.number().int().nonnegative().optional()`; then `DEFAULTS` (`src/core/config.ts:17`),
`ScanSettings` (`src/core/config.ts:26`–`:33`) and `resolveSettings`
(`src/core/config.ts:66`–`:75`), following the `keepRuns` pattern exactly. Default 0 = off.

**Q3 · Does the deadline change exit codes or CLI messages?**
No. A deadline-killed command plugin reuses the timeout branch
(`src/core/run/run-plugin.ts:166`–`:203`); `timeout` outcomes already force exit 1
(`src/cli.ts:313`–`:323`), a run that finishes early is unchanged (0), and `--fail-on` still
returns 2 (`src/cli.ts:324`–`:326`). In-flight code plugins keep today's behaviour: the race at
`src/core/run/run-plugin.ts:306`–`:325` resolves to `plugin-aborted` with outcome `error`, and
this plan does not change it. The only new CLI surface is the `--max-duration` help line; the
help transcript is a golden (`src/contract/cli-transcript.test.ts` per the repository
instructions), so T16 updates it in the same change.

**Q4 · Is streaming a real win, and how is it proven without flaky timing?**
The deterministic proof is behavioural: with a child that writes and then sleeps, the evidence
file must already contain the bytes *while the child is alive* (today it is written after exit,
`src/core/run/run-plugin.ts:152`–`:158`), and the final bytes must be identical to today's,
including the truncation marker. The memory claim is a ratio: peak RSS of a streamed flood
variant vs a buffered one, each measured in fresh worker processes via
`process.resourceUsage().maxRSS`, taking the minimum of 3 workers per variant. Gate: streamed
≤ buffered (T12). If it fails, T9–T11 are reverted and the numbers recorded.

**Q5 · Can `report --targets` run concurrently without breaking determinism?**
Yes. Each target writes its own file under its id (`src/cli.ts:529`) and the index is sorted by
id (`src/core/report/batch.ts:94`), so a bounded pool that preserves input order yields the
same files and the same index. Per-target stderr lines can interleave; stderr is not in the
frozen set (JSON/SARIF/PDF bytes, trace events, run-dir layout, manifest v1, lab contract), and
T24 documents it.

**Q6 · Can concurrent scans collide in the run store?**
Two separate answers. Run ids: only with negligible probability - `newRunId` is a UTC-second
stamp plus 6 random hex (`src/core/evidence.ts:53`–`:56`) and `createRunPaths` uses
`mkdirSync(recursive)` (`src/core/evidence.ts:84`–`:90`), which does not fail on an existing
directory; a collision needs the same second *and* the same 3 random bytes, so the scheme is
documented rather than changed. Pruning: real, and not negligible - `pruneRuns` runs at the end
of every scan (`src/core/run/run-scan.ts:170`), keeps only the newest `max(keep,1)` ids plus the
current one (`src/core/evidence.ts:171`–`:172`; the doc comment at `:158`–`:161` promises more
than the code does), so with `--target-concurrency 4` and `keepRuns 1` the first target to
finish deletes two in-flight run directories. T19 defers pruning until the pool drains.

**Q7 · Is the cache key exactly assemblable, and is it a win?**
The seven components all exist at the `runPlugin` boundary: manifest sha256
(`src/core/run/run-scan.ts:87`), tool version (`src/core/run/run-scan.ts:102`), substituted
argv (`src/core/run/run-plugin.ts:143`), target content hash (path targets only; computed in
`src/core/cache.ts`), scope flags (`src/core/run/types.ts:26`–`:29`), a settings digest
(`maxStdoutBytes` + `commandTimeoutMs`, which change what the evidence and exit mean), and
`OPENSCAN_VERSION` (`src/core/run/run-scan.ts:20`). Only `ok`/`findings` outcomes are stored, and
url/host targets are never cacheable. Whether it pays is decided by measurement (T23): second-run
hit rate 1.0 and wall ≤ 0.5×, else delete the cache code and record the numbers.

**Q8 · Where do bench artefacts live?**
Under .openscan/bench/ (plain text, not a repo path): the .openscan directory is gitignored and
excluded from test discovery (`vitest.config.ts:5`), so the JSON output creates no new root
artefact.

**Q9 · Does the bench ship in the npm tarball?**
No. The `files` field ships dist only (`package.json:37`–`:49`), and the build compiles an
explicit include list (`tsconfig.build.json:12`–`:36`) that names `src/cli.ts`,
`src/core/**/*.ts`, `src/web/server.ts` and specific plugin entries - never `src/bench`. No build
config change is needed. Root `pnpm typecheck` still covers the bench because the root tsconfig
includes `src` (repository instructions).

**Q10 · Can `src/cli.ts` grow at all?**
No: it is exactly 829 lines, equal to its allowlist cap (`src/structure/file-size.test.ts:12`–
`:18`). Hence T7 extracts `reportCommand` (`src/cli.ts:481`–`:579`) into
`src/core/report/batch-command.ts` with `scan` injected as a dependency (the
`aiEvalCommand` precedent at `src/cli.ts:667`–`:671`), before any CLI line is added.

**Q11 · Does the probe memo change behaviour anywhere?**
Only within one process lifetime. `probeVersion` is used by `toolInfoOf`/`resolveToolVersion`/
`buildToolInventory` (`src/core/tools.ts:44`–`:87`) and by tests (`src/core/tools.test.ts:7`).
`serve` never builds an inventory; a long-lived process could miss a tool upgrade until
restart. Documented in T24, and `clearProbeCache()` exists for tests.

**Q12 · Can the flood fixture emit 64 MiB and still parse cleanly?**
The flood manifest sets its own `command.maxStdoutBytes` to 83,886,080 bytes (80 MiB), above the
64 MiB payload (67,108,864 bytes) plus the SARIF document, because the per-command cap overrides
the 10 MiB default (`src/core/config.ts:21`) and is read at `src/core/run/run-plugin.ts:149`–
`:151`. The fixture writes N spaces followed by an empty SARIF document; leading whitespace is
legal JSON. **Unverified:** that the `sarif` parser reads only `runs[].results` and tolerates the
padding. Settled by T2's fixture test, which asserts outcome `ok` and zero findings.

## File-by-file change list

New files (all under `src/`, none shipped in the tarball):

| file | created by | purpose |
|---|---|---|
| `src/bench/metrics.ts` | T1 | pure metric math over trace events and timings |
| `src/bench/metrics.test.ts` | T1 | hand-computed metric cases, including a known-bad one |
| `src/bench/fixtures/sleep/plugin.json` | T2 | code-plugin fixture manifest (sleeps `args[0]`, appends start/end marker lines) |
| `src/bench/fixtures/sleep/index.ts` | T2 | the fixture plugin |
| `src/bench/fixtures/flood/plugin.json` | T2 | command adapter that floods stdout then prints empty SARIF |
| `src/bench/fixtures/partial/plugin.json` | T2 | command adapter that prints one SARIF result then sleeps |
| `src/bench/fixtures.test.ts` | T2 | each fixture runs once through `runScan` with the expected outcome |
| `src/bench/harness.ts` | T4 | variants, 5 runs (first discarded), thresholds, self-test |
| `src/bench/harness.test.ts` | T4 | the threshold function must reject a 2× variant and accept an equal one |
| `src/bench/run.ts` | T3 | driver: table, `--json`, `--gate`, `--self-test`, `--worker` |
| `src/core/run/inventory.test.ts` | T5 | probe counts for the inventory plumbing |
| `src/core/report/batch-command.ts` | T7 | `reportCommand` moved out of `src/cli.ts`, `scan` injected |
| `src/core/run/deadline.ts` | T14 | deadline computation, timer wiring, the not-started stub result |
| `src/core/run/deadline.test.ts` | T14, T15 | deadline stop, partial findings, classification |
| `src/cli-perf.test.ts` | T16 | new CLI flag tests (the 1059-line cap on `src/cli.test.ts` forbids growth there) |
| `src/core/report/batch-command.test.ts` | T19 | bounded pool wiring, target-order rows, deferred prune, exit code |
| `src/core/cache.ts` | T21, T22 | key assembly and the bounded LRU store |
| `src/core/cache.test.ts` | T21, T22, T23 | key sensitivity, store bounds, hit skips the spawn |
| `specs/perf-increment/results.md` | T25 | the measured table and each item's keep/drop decision |

Modified files:

| file | task | change |
|---|---|---|
| `package.json` | T3 | `"bench": "node src/bench/run.ts"` in scripts (`package.json:53`–`:67`) |
| `src/core/tools.ts` | T6 | per-binary probe memo, `probeCacheStats()`, `clearProbeCache()` |
| `src/core/tools.test.ts` | T6 | two builds spawn once per distinct binary |
| `src/core/run/types.ts` | T5, T14, T19 | `tools?`, `probe?`, `deadlineAt?`, `prune?` |
| `src/core/run/run-scan.ts` | T5, T14, T19 | reuse injected tools; one deadline controller + timer + meta; prune behind `options.prune` |
| `src/core/run/exec.ts` | T10, T15 | `stdoutFile`/`stderrFile` sinks; `aborted` on `ExecResult` |
| `src/core/run/exec.test.ts` | T10 | mid-run file content, cap in the file, byte identity |
| `src/core/plugin.ts` | T15 | optional `aborted` on `ExecResult` (additive; `src/core/run/exec.ts:9` imports the type) |
| `src/core/run/run-plugin.ts` | T11, T15 | pass sinks, append the marker, classify a deadline abort |
| `src/core/run/run-plugin.test.ts` | T11 | exact evidence bytes, with and without truncation |
| `src/core/evidence.ts` | T9 | `openPrivate`/`appendPrivate` beside `writePrivate` |
| `src/core/evidence.test.ts` | T9 | 0600, O_EXCL, O_NOFOLLOW refusal, append |
| `src/core/schema.ts` | T13, T23 | `scan.budgetMs` (`src/core/schema.ts:203`–`:213`) and `scan.cache` |
| `src/core/config.ts` | T13 | `DEFAULTS.budgetMs`, `ScanSettings.budgetMs`, `resolveSettings` |
| `src/core/config.test.ts` | T13 | default 0 and a configured value |
| `src/cli.ts` | T8, T16, T19 | inventory once; `--max-duration`; `--target-concurrency` (within the 829 cap after T7) |
| `src/contract/cli-transcript.test.ts` | T16, T19 | help golden gains the two flag lines |
| `src/core/report/batch.ts` | T18 | `mapLimit` helper |
| `src/core/report/batch.test.ts` | T18 | order preserved, cap respected, no unhandled rejection |
| `docs/architecture.md` | T24 | deadline, probe memo, batch concurrency, cache (prose and tables only) |
| `README.md` | T24 | the two new flags |
| `CHANGELOG.md` | T24 | the increment's entries |
| `TASKS.md` | T26 | rows 23.1–23.27 with the repo legend |

No new `docs/*.md` page is created: every new page must be registered in
`EXPECTED_DOC_PAGES` (`src/docs-pages.ts:6`), the sitemap-false set and the fence map, and both
`src/docs-pages.ts` (cap 770) and `src/docs-pages.test.ts` (cap 474) may only shrink
(`src/structure/file-size.test.ts:15`–`:16`). Documentation therefore goes into the existing
`docs/architecture.md`, without new fenced blocks (the per-page fence counts are asserted).

## Test plan

**What the tests prove.**

| layer | proof |
|---|---|
| metrics | pure functions: wall, sum of plugin ms, longest plugin, queue delay, max concurrency, peak-RSS ratio, cache hit rate from a hand-built event list, plus one deliberately wrong expectation that must not pass |
| harness | the threshold function rejects a variant made 2× slower (1.5× threshold) and accepts an identical one (min of 4 kept runs) |
| fixtures | each fixture runs once through `runScan` with the expected outcome and zero findings; the flood fixture writes 64 MiB and still parses `ok` |
| inventory | `runScan` calls the injected probe once per plugin; with `tools` injected it calls it zero times; the memo makes the second build hit, never miss |
| streaming | the file holds the bytes while the child is alive; the cap and truncation marker are byte-identical to the buffered write; a timeout leaves the partial bytes |
| deadline | a 200 ms budget stops a 10 s sleeper in < 3 s; the partial command fixture keeps its one result; a code-plugin sleeper keeps today's `plugin-aborted`/error; the run metadata records the deadline; a budget-0 run is byte-identical |
| batch | `mapLimit` preserves input order at any width, never exceeds the cap, and a failing target does not cancel the others; pruning happens once after the pool; width 1 leaves the index bytes unchanged |
| cache | changing any one of the seven key components changes the key; a missing component throws; only `ok`/`findings` outcomes are stored; url/host targets are refused; the store evicts by count and bytes; a hit spawns no child (marker file unchanged) and writes the evidence file its finding points at |

**Existing tests that must stay green unchanged:** `src/core/run/run-scan.test.ts`,
`src/core/run/run-plugin.test.ts`, `src/cli.test.ts`, `src/core/report/batch.test.ts`,
`src/core/tools.test.ts`, `src/core/evidence.test.ts`, and the e2e goldens
(`src/e2e/golden/lab-report.json`, `src/e2e/golden/lab-report.sarif.json`,
`src/e2e/golden/lab-report.pdf.sha256`, `src/e2e/golden/lab-trace.json`,
`src/e2e/golden/lab-run-dir.json`). Only `src/contract/cli-transcript.test.ts` changes, and
only additively (two help lines).

**Lab contract:** `pnpm test:lab` must stay at its current result; the lab is not touched.

## Verification commands

Stream gates (each exits non-zero on a regression):

```bash
pnpm run bench --self-test          # harness can fail: slow variant FAILS, equal variant PASSES
pnpm run bench --gate inventory     # probe misses per process == distinct binaries
pnpm run bench --gate rss           # min streamed peak RSS <= min buffered peak RSS (3 workers each)
pnpm run bench --gate deadline      # wall <= budget + 500 ms, partial command findings kept
pnpm run bench --gate batch         # 4 loopback URLs at width 4: marker overlap == 4, wall ratio recorded
pnpm run bench --gate cache         # second run: hit rate 1.0, wall <= 0.5x (or the item is dropped)
```

Full final gate (one command, T27):

```bash
pnpm test && pnpm typecheck && pnpm test:lab && pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && pnpm run check:marketing && pnpm run check:ai-eval && node scripts/check-docs-site.mjs && pnpm run bench && pnpm run bench --self-test && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

`pnpm test` also runs `src/structure/file-size.test.ts`, so the ratchet is enforced by the
final gate as well as by the per-task chains below.

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| Timing self-test flakes on a loaded machine | relative thresholds, 5 runs with the first discarded, minimum of the 4 kept, 1.5× threshold against a 2× injected delay | raise the injected delay, never the threshold |
| Streaming changes evidence bytes | byte-identity assertions in `src/core/run/exec.test.ts` and `src/core/run/run-plugin.test.ts`; e2e run-dir golden | revert T10–T11 (three files, no data migration) |
| Streaming write error loses evidence | the error kills the child and becomes the existing plugin-error outcome; the partial file stays | revert T10–T11 |
| Deadline masks a real failure as a timeout | the finding message names the run deadline; the run metadata records it; budget 0 is byte-identical | revert T14–T16; no persisted state |
| Concurrent batch scans delete each other's in-flight run dirs | pruning deferred until the pool drains (T19); `keepRuns 1` + width 4 test | keep the default width 1; revert T19 |
| Concurrent scans collide on a run id | documented as negligible (Q6) | none needed |
| Cache serves stale findings | exact seven-part key incl. the settings digest; only `ok`/`findings`; path targets only; never DAST or exclusive plugins; default off (`scan.cache: false`); bounded and evictable | delete `src/core/cache.ts` and its wiring (T23's documented drop) |
| Ratchet overflow | T7 extracts before any CLI growth; each capped-file task runs the ratchet test in its verify | extract further code |

## Tasks

27 tasks. Row numbers are TASKS.md package 23 (`TASKS.md:282` is the last existing package,
22; its last row is `TASKS.md:307`), mapping `T<n>` → row `23.<n>`. Rows use the repo legend
(`TASKS.md:5`). Every verify is one command line (an `&&` chain counts as one).

1. **T1 · Metric math.** Metric functions over trace events and per-plugin durations in `src/bench/metrics.ts`, tested in `src/bench/metrics.test.ts`: `wallMs`, `sumPluginMs`, `longestPluginMs` (the longest single plugin - the makespan lower bound for a dependency-free scheduler), `queueDelayMs` (sum of start − run start), `maxConcurrent`, `peakRssRatio` and `cacheHitRate` - seven metrics. The test carries a hand-computed case and one case whose expectation is deliberately wrong for the naive "critical path = wall" formula, so that formula must fail it.
   blocked by: none
   verify: `pnpm exec vitest run src/bench/metrics.test.ts`

2. **T2 · Deterministic fixtures.** `src/bench/fixtures/sleep/plugin.json` and `src/bench/fixtures/sleep/index.ts` (a code plugin declaring `targets: ["path", "url"]` that sleeps `Number(ctx.args[0] ?? 20)` ms, appends `start <label> <epochMs>` and `end <label> <epochMs>` lines to the file named by `process.env.OPENSCAN_BENCH_MARKER`, and returns no findings), `src/bench/fixtures/flood/plugin.json` (command `argv: ["node", "-e", "<write 67108864 spaces then the empty SARIF document>", "{target}"]`, parser `sarif`, `maxStdoutBytes: 83886080`), `src/bench/fixtures/partial/plugin.json` (command `argv: ["node", "-e", "<write one-result SARIF, then setTimeout 5000>", "{target}"]`, parser `sarif`), and `src/bench/fixtures.test.ts`, which runs each fixture once through `runScan` and asserts the expected outcome (all `ok` with zero findings except `partial`, which is `findings` with one) - settling Q12.
   blocked by: none
   verify: `pnpm exec vitest run src/bench/fixtures.test.ts`

3. **T3 · Bench driver.** `src/bench/run.ts` plus the `bench` script in `package.json`. `--variant <name>` runs 5 times, discards the first, reports min/median of every metric T1 defines and refuses to exit 0 if a metric is missing; `--json` writes the bench JSON under .openscan/bench/ (plain text, gitignored); `--worker <variant>` runs one variant and prints `process.resourceUsage().maxRSS` as JSON.
   blocked by: T1, T2
   verify: `pnpm run bench -- --variant sleep-40 --json`

4. **T4 · Thresholds and the deliberate regression.** `src/bench/harness.ts` and `src/bench/harness.test.ts`: a threshold table per metric, and `--self-test` runs (a) the same variant twice, which must PASS, and (b) a variant with the sleep doubled, which must FAIL a 1.5× threshold. The self-test exits 0 only when both directions are observed, and prints `BENCH_SELFTEST_OK`.
   blocked by: T3
   verify: `pnpm run bench --self-test`

5. **T5 · Inventory injected into the runner.** `src/core/run/types.ts`, `src/core/run/run-scan.ts` and `src/core/run/inventory.test.ts`: `RunnerOptions` gains `tools?: ToolInfo[]` and `probe?: VersionProbe`; `runScan` uses `options.tools ?? buildToolInventory(options.plugins, options.probe ?? probeVersion)` and still records `[]` when the authorization record refuses (`src/core/run/run-scan.ts:98`–`:101`). With a counting probe, a scan with K plugins counts K; with `tools` injected it counts 0.
   blocked by: none
   verify: `pnpm exec vitest run src/core/run/inventory.test.ts`

6. **T6 · Probe memo.** `src/core/tools.ts` and `src/core/tools.test.ts`: the default probe caches per binary; `probeCacheStats()` reports `{hits, misses}` and `clearProbeCache()` resets it. Two `buildToolInventory` calls over the same plugins report `misses === distinct binaries` and at least that many hits; an injected probe is never cached.
   blocked by: none
   verify: `pnpm exec vitest run src/core/tools.test.ts src/structure/file-size.test.ts`

7. **T7 · Extract `reportCommand` (ratchet headroom).** `reportCommand` (`src/cli.ts:481`–`:579`) moves from `src/cli.ts` to `src/core/report/batch-command.ts` as `reportCommand(args, root, deps: { scan })`. No behaviour change; `src/cli.ts` drops well under its 829 cap.
   blocked by: none
   verify: `pnpm exec vitest run src/cli.test.ts src/structure/file-size.test.ts`

8. **T8 · Build the inventory once in the CLI.** In `src/cli.ts`, `buildToolInventory(runnableSelection)` runs once before `runScan`, is passed as `tools`, and the same array feeds the report (`src/cli.ts:278`-equivalent); report bytes are unchanged. The `inventory` gate in `src/bench/run.ts` drives one CLI scan and a three-target `report` and requires `probeCacheStats().misses === distinct binaries` for the whole process, with hits growing per target.
   blocked by: T3, T5, T6, T7
   verify: `pnpm run bench --gate inventory && pnpm test:e2e`

9. **T9 · Private streaming helpers.** `src/core/evidence.ts` and `src/core/evidence.test.ts`: `openPrivate(file)` opens with `O_CREAT|O_EXCL|O_NOFOLLOW` at 0600 and returns an fd; `appendPrivate(file, text)` appends. Both refuse a symlink, and `openPrivate` refuses an existing file; the parent-directory rule of `writePrivate` (`src/core/evidence.ts:122`–`:148`) is reused.
   blocked by: none
   verify: `pnpm exec vitest run src/core/evidence.test.ts`

10. **T10 · Exec output sinks.** `src/core/run/exec.ts` and `src/core/run/exec.test.ts`: `ExecOptions` gains `stdoutFile`/`stderrFile`; chunks are written as they arrive while the same caps are enforced (the file holds at most the cap), `truncated` is unchanged, and the returned strings are identical to the buffered path. A child that writes then sleeps has its bytes on disk before it exits; a write error kills the child.
    blocked by: T9
    verify: `pnpm exec vitest run src/core/run/exec.test.ts`

11. **T11 · Wire the sinks into the command branch.** `src/core/run/run-plugin.ts` and `src/core/run/run-plugin.test.ts`: the command branch passes `stdoutPath`/`stderrPath` and appends `\n[openscan: output truncated at <cap> bytes]\n` after the stream when truncated. Exact file bytes are asserted for a normal and a truncated run; `src/core/run/run-plugin.ts` stays ≤ 400 lines.
    blocked by: T10
    verify: `pnpm exec vitest run src/core/run/run-plugin.test.ts src/structure/file-size.test.ts`

12. **T12 · Bench gate: peak RSS.** In `src/bench/run.ts` and `src/bench/harness.ts`, a buffered and a streamed flood variant, each measured in 3 fresh workers; the gate compares the minimum maxRSS of each variant and fails if streamed > buffered, and all six numbers are printed and recorded. If it fails, T9–T11 are reverted and the numbers go into `specs/perf-increment/results.md`.
    blocked by: T2, T4, T11
    verify: `pnpm run bench --gate rss`

13. **T13 · `scan.budgetMs` in the config contract.** `src/core/schema.ts`, `src/core/config.ts` and `src/core/config.test.ts`: `budgetMs` is a non-negative integer defaulting to 0; `ScanSettings` and `resolveSettings` carry it; the strict schema still rejects an unknown sibling key.
    blocked by: none
    verify: `pnpm exec vitest run src/core/config.test.ts src/core/schema.test.ts`

14. **T14 · Deadline in `runScan`.** `src/core/run/deadline.ts`, `src/core/run/run-scan.ts`, `src/core/run/types.ts` and `src/core/run/deadline.test.ts`: one `AbortController` per run, forwarding `options.signal` and armed by `settings.budgetMs` when > 0; `deadlineAt` rides in the effective options; a plugin not yet started after the deadline returns a timeout result without spawning (built in `src/core/run/deadline.ts`); the run metadata gains a deadline record only when the budget is > 0. A 200 ms budget over a 10 s sleeper returns in < 3 s; a budget-0 run is byte-identical to today.
    blocked by: T13
    verify: `pnpm exec vitest run src/core/run/deadline.test.ts`

15. **T15 · Partial findings on a deadline abort.** `src/core/plugin.ts`, `src/core/run/exec.ts`, `src/core/run/run-plugin.ts` and `src/core/run/deadline.test.ts`: `ExecResult` (defined in `src/core/plugin.ts`; imported at `src/core/run/exec.ts:9`) gains an optional `aborted`. For a command plugin, when the abort coincides with the deadline, the branch takes the existing partial-parse path with the `plugin-timeout` finding whose message names the run deadline. Code plugins are explicitly unchanged: the race at `src/core/run/run-plugin.ts:306`–`:325` still yields `plugin-aborted` with outcome `error`, and the test pins that. A plain SIGINT keeps today's behaviour; `src/core/run/run-plugin.ts` stays ≤ 400 lines.
    blocked by: T14
    verify: `pnpm exec vitest run src/core/run/deadline.test.ts src/structure/file-size.test.ts`

16. **T16 · `--max-duration` flag.** `src/cli.ts`, `src/cli-perf.test.ts` and `src/contract/cli-transcript.test.ts`: `--max-duration <ms>` accepts a non-negative integer through a dedicated parse (the existing `numberFlag` at `src/cli.ts:90`–`:96` rejects 0, which is the documented "off" value), overrides `scan.budgetMs`, appears in help, and the help golden is updated; in `report` it is passed through and applies per target. A usage error (non-numeric) returns 1 in the existing style; exit codes 0/1/2 are unchanged.
    blocked by: T14, T7
    verify: `pnpm exec vitest run src/contract/cli-transcript.test.ts src/cli-perf.test.ts`

17. **T17 · Bench gate: deadline.** In `src/bench/run.ts` and `src/bench/harness.ts`, a variant with `settings.concurrency` pinned to 8, five code sleepers (four at 200 ms, one at 1500 ms), the partial command fixture and a 700 ms budget: all six plugins start, wall ≤ budget + 500 ms, every plugin has an outcome, the partial command's one SARIF result is kept in the findings, and the 1500 ms sleeper has `plugin-aborted` with outcome `error` (the documented behaviour, not a partial result).
    blocked by: T4, T15
    verify: `pnpm run bench --gate deadline`

18. **T18 · Bounded pool helper.** `src/core/report/batch.ts` and `src/core/report/batch.test.ts`: `mapLimit(items, limit, fn)` returns results in input order at any width, never runs more than `limit` at once, and one rejection does not cancel the rest; width 1 is exactly sequential.
    blocked by: none
    verify: `pnpm exec vitest run src/core/report/batch.test.ts -t "mapLimit"`

19. **T19 · `--target-concurrency` and deferred pruning.** `src/core/report/batch-command.ts`, `src/core/report/batch-command.test.ts`, `src/core/run/types.ts`, `src/core/run/run-scan.ts`, `src/cli.ts` and `src/contract/cli-transcript.test.ts`: positive integer, default 1, rows pushed in input order; `scan` takes an internal defer-prune argument, `RunnerOptions` gains `prune?: boolean`, and when width > 1 the batch calls `pruneRuns` once after the pool drains with the effective keep and the newest run id; the batch index files are byte-identical at width 1; the exit code is 1 if any target failed, exactly as today; the help golden is updated. The test runs four targets at width 4 with `keepRuns 1`: all four rows carry distinct run ids and exit 0, and exactly one run dir remains afterwards.
    blocked by: T7, T14, T18
    verify: `pnpm exec vitest run src/core/report/batch-command.test.ts src/contract/cli-transcript.test.ts`

20. **T20 · Bench gate: batch concurrency and the re-parse decision.** In `src/bench/run.ts` and `src/bench/harness.ts`, a generated four-line targets file of loopback URLs (the sleep fixture serves url targets, never connects, and is given `args: ["200"]` so each target holds its plugin for 200 ms), run through `report --targets` at width 4: the marker start/end intervals from the sleep fixture give a maximum overlap of 4, and the wall ratio is printed. The measured `JSON.parse` cost of the per-target file is recorded in `specs/perf-increment/results.md`; the pass-through refactor is applied only if it is ≥ 2 % of per-target wall, otherwise the number is recorded and the idea dropped.
    blocked by: T4, T19
    verify: `pnpm run bench --gate batch`

21. **T21 · Cache key.** `src/core/cache.ts` and `src/core/cache.test.ts`: `cacheKey({manifestSha256, toolVersion, argv, targetHash, scopeFlags, settingsDigest, openscanVersion})` is a stable hash; changing any one component changes it; a missing component throws instead of producing a partial key; `settingsDigest` covers `maxStdoutBytes` and `commandTimeoutMs`.
    blocked by: none
    verify: `pnpm exec vitest run src/core/cache.test.ts -t "key"`

22. **T22 · Bounded cache store.** `src/core/cache.ts` and `src/core/cache.test.ts`: LRU by entries and bytes under the gitignored .openscan/cache/ directory (plain text), 0700 directories and 0600 files through the evidence helpers, eviction on overflow, and a corrupt entry is ignored and removed.
    blocked by: T21
    verify: `pnpm exec vitest run src/core/cache.test.ts -t "store"`

23. **T23 · Cache wiring and gate.** `src/core/run/run-plugin.ts`, `src/core/run/run-scan.ts`, `src/core/schema.ts`, `src/core/cache.test.ts` and `src/bench/run.ts`: behind `scan.cache` (default false), only path targets are cacheable, only `ok`/`findings` outcomes are stored, and DAST or `exclusive` plugins are never cached. A hit reuses the parsed raw findings and spawns nothing (marker file unchanged) with identical findings, and it writes the cached capped stdout to the plugin's stdout.log through `writePrivate` so the evidence path attached by the parser (`src/core/parsers/index.ts:159`–`:160`) resolves; the test asserts that file exists and the finding's evidence entry points at it. The gate requires second-run hit rate 1.0 and wall ≤ 0.5×. If the gate fails, the wiring and `src/core/cache.ts` are deleted and the numbers recorded in `specs/perf-increment/results.md`.
    blocked by: T22, T8, T15
    verify: `pnpm run bench --gate cache`

24. **T24 · Docs and changelog.** `docs/architecture.md`, `README.md` and `CHANGELOG.md`: prose and tables only, no new fenced blocks; documents the deadline semantics (including that code plugins keep the abort outcome), the probe memo's process-lifetime limit, batch concurrency, deferred pruning and stderr interleaving, and the cache key, its path-target limit and its default-off state.
    blocked by: T8, T11, T16, T19
    verify: `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts`

25. **T25 · Results and the full bench.** `specs/perf-increment/results.md` gets the table of every gate's numbers (before/after where measurable) plus a keep or drop line per workstream.
    blocked by: T12, T17, T20, T23
    verify: `pnpm run bench`

26. **T26 · TASKS.md rows.** `TASKS.md` gains rows `23.1`–`23.27` under a new package heading with the legend (`TASKS.md:5`), each `blocked by` an existing row id, and each `done` row carrying its gate output.
    blocked by: T25
    verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md`

27. **T27 · Final gate.** The full gate command passes over the final bytes.
    blocked by: T26
    verify: `pnpm test && pnpm typecheck && pnpm test:lab && pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && pnpm run check:marketing && pnpm run check:ai-eval && node scripts/check-docs-site.mjs && pnpm run bench && pnpm run bench --self-test && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
