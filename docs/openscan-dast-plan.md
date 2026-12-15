---
layout: default
title: OpenScan DAST plan
description: Plan and record for DAST depth, authentication and nuclei controls
sitemap: false
---
# OpenScan DAST depth, authentication and nuclei usability — plan

Depth: **cross-cutting** (runner, plugin contract, config schema, CLI, ZAP plumbing, container and docs).

Operator objective (2026-12-15): implement "bucket 1 + bucket 2" from the e2e limitations. Bucket 1:
the nuclei adapter is impractical through OpenScan (full template set, default rate limit, no
tag/severity filters, 120 s command timeout, partial results discarded on timeout). Bucket 2: DAST
depth, authentication and a scope record for ZAP and nuclei. No new npm dependency; the existing
root suite (273 tests by the operator's brief) and the lab's 21 stay green.

## Decision

1. **Nuclei is bounded by its own manifest, not by the global timeout.** `CommandSpec.timeoutMs`
   already exists (`src/core/plugin.ts:57`), is validated (`src/core/schema.ts:54`) and overrides the
   scan default in the runner (`src/core/runner.ts:402-406`). `plugins/nuclei/plugin.json:29-42`
   therefore gains `"timeoutMs": 900000` and the conservative flags `-rl 10 -c 10 -ni -timeout 10
   -retries 1`, keeping `-u={target} -jsonl -silent`. `-ni` disables interactsh, so a default run
   makes no out-of-band callbacks (non-OOB). Template selection (`-tags`, `-severity`, `-t`) is not
   a default: it travels through the extra-args mechanism below.
2. **One bounded extra-args mechanism, shared by both buckets.** `OpenscanConfigSchema`
   (`src/core/schema.ts:94-123`) gains `plugins.args` as `Record<pluginId, string[]>`, capped at
   `MAX_PLUGIN_ARGS = 32` entries per plugin and `MAX_PLUGIN_ARG_LENGTH = 500` characters per entry
   (the trace caps strings at `TRACE_MAX_STRING` 500, `src/core/trace.ts:32`, so a recorded arg is
   never silently truncated), each entry non-empty and free of NUL, CR and LF. Shell metacharacters
   are deliberately allowed: argv is an array and no shell is ever involved
   (`src/core/runner.ts:212-217`), so there is nothing to inject into. Entries are appended
   **after** the substituted manifest argv, i.e. after any `--` that `withTargetSeparator` inserted
   for a standalone target (`src/core/runner.ts:55-62`, `src/core/runner.ts:399`); they are never
   placeholder-substituted. The map is recorded in run.json plugin meta (`RunPluginMeta`,
   `src/core/evidence.ts:27-33`) and in the `exec` trace event (`src/core/runner.ts:415-420`, code
   path `src/core/runner.ts:575-580`). Keys that name no discovered plugin are rejected at scan
   start, where the registry first exists (`src/cli.ts:116-129`). Because args are persisted
   verbatim, a credential must never be an arg.
3. **A timeout keeps its partial evidence.** Today a timed-out command discards stdout
   (`src/core/runner.ts:421-425`) even though the capped evidence files were already written
   (`src/core/runner.ts:408-414`). The timeout branch instead: builds the `plugin-timeout` finding
   first; attempts `parseOutput` on the captured stdout; if that throws, the buffer does not end
   with a newline and a newline exists, retries once on the text up to the last newline (dropping
   only an unterminated tail, which is exactly a half-written JSONL line); merges
   `[timeoutFinding, ...parsed]` on success and keeps `[timeoutFinding]` otherwise; traces `parse`
   with `partial: true` and `reason: "command-timeout"` plus `findings` or `error`. `limit` is
   reserved for parser caps and is added only when the error is a `ParseDepthError`
   (`depth-cap`) or a `ParseTimeoutError` (`timeout`), never for the command timeout. The outcome
   stays `timeout`, so the CLI still exits 1 (`src/cli.ts:245-254`): a killed run is not a clean run,
   but its findings are reported.
4. **Doctor reports local data age as best effort, without spawning anything.** `DoctorRow`
   (`src/core/doctor.ts:12-25`) gains an optional `dataAge: { file, dataDate, days } | null` for
   trivy, grype and nuclei only. Roots come from `TRIVY_CACHE_DIR`, `GRYPE_DB_CACHE_DIR` and
   `NUCLEI_TEMPLATES_DIR` (the image sets all three, `Dockerfile:171-176`); an explicitly set
   variable wins with no fallback mixed in, otherwise `$XDG_CACHE_HOME/<tool>` then
   `$HOME/.cache/<tool>`. Candidate files are named, not guessed at run time: for trivy,
   db/metadata.json then db/trivy.db under the root; for grype, db/metadata.json then a bounded
   one-level readdir of db/ for metadata.json and vulnerability.db (the schema version may be a
   subdirectory); for nuclei, the templates marker file .openscan-template-version (written by the
   image at `Dockerfile:121`). The semantics stay best effort: an unexpected layout yields `null`,
   never an error, the real trivy/grype layout is not asserted by tests, and the nuclei marker is
   asserted in the container smoke. Only `fs.statSync` mtime is read;
   `days = floor((now - mtime) / 86_400_000)` clamped at 0.
5. **`zap-full` is a second code plugin over one shared scan module.** The body currently in
   `plugins/zap-baseline/index.ts:1-17` moves to `plugins/_lib/zap-scan.ts`; both
   `plugins/zap-baseline/index.ts` and the new `plugins/zap-full/index.ts` import it. `_lib` holds no
   plugin manifest, so discovery ignores it (`src/core/registry.ts:96-99`), while
   `tsconfig.build.json:12-18` includes it and `scripts/build.mjs:29-45` emits it under
   `dist/plugins/_lib`. `zap-full` is opt-in, DAST, URL-only, exclusive, requires
   `zap-full-scan.py` and `java`, and drives ZAP's active scan (`docker/zap_common.py:459-475`)
   behind the existing `--allow-active` guard (`src/cli.ts:151-162`) with the existing `zap-json`
   parser (`src/core/parsers/zap.ts:52-77`). The outer code-plugin budget is the hard cap
   (`src/core/runner.ts:501-504`), so a full scan needs `scan.codeTimeoutMs` configured above its
   exec timeout with margin. The baseline script is patched (`use_af = False`,
   `docker/zap-baseline.py:204`) because it has an Automation Framework branch
   (`docker/zap-baseline.py:398`); the full-scan script has no such branch (it writes the report
   with `os.path.join('/zap/wrk/', report_json)` at `docker/zap-full-scan.py:475-477`, where an
   absolute path wins), so it is vendored verbatim with an OpenScan note
   (`docker/zap-full-scan.py:19-22`) and needs no patch.
6. **ZAP authentication travels by file reference, never by arg value.** The scripts accept
   `-n <context file>`, `-U <user>`, `-z <zap options>` and `-c <rule config>`
   (`docker/zap-baseline.py:106-121`, option handling `docker/zap-baseline.py:237-258`). Both file
   options resolve under /zap/wrk in the container: `-c` is joined to the base directory
   (`docker/zap-baseline.py:364-366`) and `-n` is imported from /zap/wrk
   (`docker/zap-baseline.py:644-648`), so the docs mount the context there (or pass an absolute
   path inside a bind mount) and use `-n zap-context.xml -U <user>`. `plugins.args` carries those
   flags and paths; the session cookie header lives inside the operator-owned context file,
   because args are recorded in the run metadata and the trace (Decision 2). The docs example shows
   a context snippet with a placeholder value, not a real cookie.
7. **Scope is recorded, and unconfirmed active DAST is traced, never blocked.**
   scan --scope-note <text> [--scope-owner <name>] becomes
   `RunMeta.scope = { note, owner?, recordedAt }`; --scope-owner without --scope-note is a usage
   error. When `--allow-active` is in force and a DAST plugin is about to run with no scope note,
   the runner writes a `scope-unconfirmed` trace event and continues, so today's smoke and e2e
   invocations (which pass no note, `scripts/container-smoke.sh:104-119`) keep working.
8. **No new dependency and no version drift.** The additions are repository TypeScript, one Python
   file and one plugin manifest; `scripts/check-versions.mjs` and `container/versions.json` are not
   touched. After the change the catalogue is 16 plugins: 15 tool adapters (13 command adapters plus
   the `zap-baseline` and `zap-full` code plugins) and the lab plugin. The Dockerfile header says 15
   tool adapters (16 plugins with the lab plugin), the smoke assertion says 16, and every docs
   count uses the same pair.
9. **Two directory scanners and the docs page list move with the change.** `plugins/_lib` is a
   directory without a manifest, so `src/core/tools.test.ts:84-103` (which reads every plugin
   manifest) and `src/release/pack-check.ts:53-57` (which requires a compiled manifest per plugin
   directory at `:83`) filter to directories that contain a manifest, and the packed entry
   `dist/plugins/_lib/zap-scan.js` is required explicitly. The plan page is itself a
   docs page: `src/docs-pages.test.ts:15-19` collects every `docs/*.md` and
   `src/docs-pages.ts:3-17` lists the expected stems, so the page gets the standard front matter and
   its stem is added to `EXPECTED_DOC_PAGES`.

Out of scope: changing the default enable list (`openscan.config.json:4`), new parsers, changing
`docker/zap-baseline.py`'s existing behaviour, a full-scan run in the container smoke, and any
certification or compliance claim.

## Open questions

None open. One value is unverified and recorded inline; it does not change the plan:

- `unverified` — the upstream option set of the full-scan script for zaproxy tag v2.17.1. T14
  vendors that tag's `docker/zap-full-scan.py` verbatim with an OpenScan note and proves the vendor
  state: `python3 -m py_compile docker/zap-full-scan.py && grep -q 'from zap_common import' docker/zap-full-scan.py && grep -q 'Zed Attack Proxy' docker/zap-full-scan.py && ! grep -qE '^[^#]*0\.0\.0\.0' docker/zap-full-scan.py`.

## File-by-file change list

New files:

| path | purpose | task |
|---|---|---|
| `plugins/_lib/zap-scan.ts` | shared ZAP code-plugin body (exec the script, read and parse the report, evidence label) | T11 |
| `plugins/_lib/zap-scan.test.ts` | unit test with a fake `RunContext` (args order, evidence label, missing report, 0600) | T11 |
| `plugins/zap-full/plugin.json` | opt-in active DAST manifest (`zap-full-scan.py`, URL only, exclusive) | T12 |
| `plugins/zap-full/index.ts` | code plugin calling the shared module with the full-scan script | T12 |
| `docker/zap-full-scan.py` | vendored upstream full-scan driver (zaproxy v2.17.1, verbatim with an OpenScan note; no patch) | T14 |
| `docs/openscan-dast-plan.md` | this plan; its docs-page front matter is added by T22 | this plan, T22 |

Edited files:

| path | change | task |
|---|---|---|
| `src/core/schema.ts` | `plugins.args` record and caps; `scan.codeTimeoutMs` bounds | T1, T3 |
| `src/core/schema.test.ts` | valid/invalid/cap cases for `plugins.args`; `codeTimeoutMs` bounds | T1, T3 |
| `src/core/plugin.ts` | `RunContext.args` | T2 |
| `src/core/evidence.ts` | `RunPluginMeta.args`; `RunMeta.scope` | T2, T17 |
| `src/core/plugin.test.ts` | `RunContext` fixture gains `args: []` | T2 |
| `templates/plugin/index.ts` | local `RunContext` interface and header comment gain `args` | T2 |
| `src/core/config.test.ts` | `plugins.args` loads/defaults; `codeTimeoutMs` default and override | T2, T3 |
| `src/core/config.ts` | `scan.codeTimeoutMs` in `resolveSettings` | T3 |
| `src/core/runner.ts` | append args (command and code paths), trace/meta recording, partial parse on timeout, scope meta and checkpoint | T4, T5, T8, T17 |
| `src/core/runner.test.ts` | args order/isolation/recording, partial timeout cases, scope cases | T4, T5, T8, T17 |
| `src/core/trace.ts` | `scope-unconfirmed` event name | T17 |
| `src/core/tools.test.ts` | filter manifest-less plugin dirs; assert 16 built-ins | T13 |
| `src/release/pack-check.ts` | filter manifest-less plugin dirs; require `dist/plugins/_lib/zap-scan.js` | T13 |
| `src/cli.ts` | reject unknown args ids, pass `pluginArgs`, scope-note/scope-owner flags, help | T6, T18 |
| `src/cli.test.ts` | args pass-through/rejection, scope record/checkpoint/usage error, doctor data age | T6, T10, T18 |
| `plugins/nuclei/plugin.json` | `timeoutMs: 900000` and bounded conservative flags | T7 |
| `src/core/doctor.ts` | data-age sources, `dataAge` row field, table column | T9, T10 |
| `src/core/doctor.test.ts` | fixture-based data-age tests | T9, T10 |
| `plugins/zap-baseline/index.ts` | reduced to a shared-module call with identical behaviour | T11 |
| `tsconfig.build.json` | include `plugins/_lib/zap-scan.ts` and `plugins/zap-full/index.ts` | T12 |
| `Dockerfile` | copy, chmod and start-check `zap-full-scan.py`; header count | T15 |
| `docker/smoke-config.json` | enable `zap-full` | T16 |
| `scripts/container-smoke.sh` | 16 doctor rows, bounded zap-full and nuclei-marker checks, count comments | T16 |
| `docs/container.md` | counts, active full scan, authenticated DAST caveat and `/zap/wrk` mount, args examples, scope record | T19 |
| `docs/tools.md` | zap-full row and section, nuclei flags, counts, tool-adapter pie | T19 |
| `docs/index.html` | 16 plugins / 15 tool adapters, zap-full row and mention | T19 |
| `src/docs-site.ts` | `TOOL_IDS` includes `zap-full` | T19 |
| `docs/plugins.md` | `plugins.args` mechanism; parser list stays accurate | T20 |
| `README.md` | brief: counts, DAST diagram, coverage row, command synopsis, tool row | T20 |
| `CHANGELOG.md` | `Unreleased` entries | T21 |
| `AGENTS.md` | one line: the adapter inventory | T21 |
| `src/docs-pages.ts` | `"openscan-dast-plan"` in `EXPECTED_DOC_PAGES` | T22 |
| `TASKS.md` | rows 13.1–13.10, rows 1–12 untouched | T23 |

## Test plan

1. **Schema and config** (`src/core/schema.test.ts`, `src/core/config.test.ts`): `plugins.args`
   accepts a valid multi-plugin map; rejects an empty string, a 501-character entry, 33 entries,
   NUL/CR/LF and a key that is not a plugin id; defaults to `{}`. `scan.codeTimeoutMs` accepts
   960000, rejects values below 1000 and above 3600000, and `resolveSettings` returns the default or
   the override.
2. **Contract and runner args** (`src/core/plugin.test.ts`, `src/core/runner.test.ts`): the
   `RunContext` literal compiles with `args: []`; a command fixture echoes its argv, proving extra
   args come after the target (and after `--` when the manifest uses a standalone target); a second
   plugin receives none; the run metadata and the `exec` trace event carry the same list; a code
   plugin sees the list as `ctx.args`.
3. **Partial timeout** (`src/core/runner.test.ts`): SARIF printed before a hang yields the parsed
   finding plus `plugin-timeout` with `parse` `partial: true` and `reason: "command-timeout"`;
   nuclei JSONL with one complete line and a half line yields the complete finding (the trim rule);
   a buffer with no newline is not trimmed; `not-json` yields only `plugin-timeout` with a traced
   error; the stdout evidence file still holds the captured text.
4. **Doctor data age** (`src/core/doctor.test.ts`, `src/cli.test.ts`): fixture cache files with
   fixed mtimes give deterministic day counts; the database file is used when metadata is absent;
   an explicit env var does not fall back; absent files give `null`; a future mtime gives 0; the CLI
   JSON carries the field and the table prints `-` when absent.
5. **ZAP shared module** (`plugins/_lib/zap-scan.test.ts`): extra args follow `-t<target>`; the
   evidence label is the caller's; a missing report throws with the stderr tail; the report is
   chmodded 0600.
6. **CLI scope** (`src/cli.test.ts`): note and owner land in the run metadata with `recordedAt`; a
   DAST run with `--allow-active` and no note traces `scope-unconfirmed`; a non-DAST run does not;
   --scope-owner alone exits 1.
7. **Directory scanners and docs page** (`src/core/tools.test.ts`, `src/docs-pages.test.ts`): the
   built-in manifest walk skips a directory without a manifest and still checks all sixteen;
   `pnpm run check:pack` requires the compiled shared module; the plan page validates with its
   front matter once its stem is registered.
8. **Existing gates**: `pnpm test` (additive tests only; no existing test deleted or weakened),
   `pnpm typecheck`, `pnpm --filter owasp-lab test` (21), `pnpm test:e2e`, `pnpm run check:pack`.
9. **Container smoke** (`pnpm run test:container`): doctor lists 16 rows all `available`,
   `zap-full-scan.py -h` exits 0, the bundled nuclei templates marker exists, and the existing
   bounded loopback ZAP baseline scan still parses findings with no parse error.
10. **Plan state**: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
    exits 0 only after T24 marks row 13.10 done.

## Verification commands

```bash
# Focused suites, one per area
pnpm exec vitest run src/core/schema.test.ts src/core/config.test.ts
pnpm exec vitest run src/core/plugin.test.ts
pnpm exec vitest run src/core/runner.test.ts
pnpm exec vitest run src/core/doctor.test.ts
pnpm exec vitest run src/core/tools.test.ts
pnpm exec vitest run plugins/_lib/zap-scan.test.ts
pnpm exec vitest run src/docs-pages.test.ts
pnpm exec vitest run src/cli.test.ts

# Manifest and container wiring
node -e "const m=require('./plugins/nuclei/plugin.json');const a=m.command.argv;if(m.command.timeoutMs!==900000)process.exit(1);for(const f of ['-rl','-c','-ni','-timeout','-retries'])if(!a.includes(f))process.exit(1)"
grep -q 'zap-full-scan.py' Dockerfile && grep -q 'zap-full-scan.py -h' Dockerfile
bash -n scripts/container-smoke.sh

# Full gates
pnpm test
pnpm typecheck
pnpm --filter owasp-lab test
pnpm test:e2e
pnpm run check:pack
pnpm run check:versions
pnpm run test:container
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

Each command is failing-capable: a vitest file exits 1 on any failed expectation, the `node -e`
checks exit 1 on a missing flag or timeout, the greps fail on absent wiring, `bash -n` fails on a
syntax error, and the `pnpm` gates propagate their own non-zero exits.

## Risks and rollback

- **Active scanning has real blast radius.** `zap-full` attacks the target, not just observes it.
  Mitigation: opt-in only, `--allow-active` required (`src/cli.ts:151-162`), `exclusive`, and the
  `scope-unconfirmed` trace when no note is given. Rollback: remove `zap-full` from the enable list
  or delete the plugin; no core behaviour depends on it.
- **A credential pasted into `plugins.args` is persisted.** Args are written to the run metadata and
  the trace. Mitigation: docs show the context-file route (`-n`, `-U`) with placeholder values and
  say args are recorded. Rollback: remove the arg, and delete the affected run directory under
  `.openscan/runs/` (gitignored).
- **A half-written output line could hide all partial findings.** Mitigation: the one-retry trim
  rule drops only the unterminated tail; if parsing still fails, only the timeout finding remains.
  Rollback: revert T8; the timeout finding is unchanged from today.
- **A manifest-less plugin directory breaks directory scanners.** Mitigation: T13 filters to
  directories that contain a manifest and requires the compiled shared module explicitly.
  Rollback: revert T13 together with the `_lib` extraction.
- **The plan page is itself a docs page.** Mitigation: T22 adds the standard front matter and the
  expected stem. Rollback: revert T22; the page is not linked from the layout.
- **Extra args can change a tool's behaviour beyond the manifest's intent** (for example write
  reports elsewhere). Mitigation: they are operator-owned config, capped, shown in the trace, and
  never shell-interpreted. Rollback: delete the offending entry from `openscan.config.json`.
- **Appending args after a standalone `{target}` makes them positionals** when the manifest already
  inserted `--`. Mitigation: documented; DAST manifests use attached forms (`-u={target}`,
  `-t{target}`). Rollback: none needed; the manifest is unchanged.
- **Doctor may stat paths an operator controls.** It only reads mtimes, never writes or spawns.
  Rollback: remove the data sources from `src/core/doctor.ts`.
- **Plugin-count drift across docs and smoke.** Mitigation: one count (16) updated in every place in
  T16/T19/T20/T21 and asserted by grep. Rollback: revert the docs commit.
- **`zap-full-scan.py` upstream differences** (option set). Mitigation: same tag as the vendored
  scripts, vendored verbatim with an OpenScan note; no `use_af` patch is needed because the
  full-scan script has no Automation Framework branch and an absolute `-J` path wins in
  `os.path.join`; a tools-stage `-h` probe. Rollback: drop the `zap-full` plugin and the Dockerfile
  copy.
- **Long container rebuild** after the tools-stage COPY changes. Mitigation: only the tools stage
  onward rebuilds; the smoke gate is the last task. Rollback: none needed (build artefact only).

## Tasks

Dependency table (every task is atomic, under 15 minutes, except the final gate T24, which is the
one task that may exceed its estimate because it rebuilds and smokes the container; every
`verify:` names one command that exits non-zero on failure):

| task | depends on | TASKS row |
|---|---|---|
| T1 | — | 13.1 |
| T2 | T1 | 13.1 |
| T3 | T2 | 13.5 |
| T4 | T2 | 13.1 |
| T5 | T4 | 13.1 |
| T6 | T5 | 13.1 |
| T7 | — | 13.2 |
| T8 | T5 | 13.3 |
| T9 | — | 13.4 |
| T10 | T9 | 13.4 |
| T11 | T2, T5 | 13.5 |
| T12 | T3, T11 | 13.5 |
| T13 | T12 | 13.5 |
| T14 | — | 13.6 |
| T15 | T12, T14 | 13.6 |
| T16 | T15 | 13.6 |
| T17 | T8 | 13.7 |
| T18 | T17, T6 | 13.7 |
| T19 | T12, T16, T18 | 13.8 |
| T20 | T12, T18 | 13.8 |
| T21 | T19, T20 | 13.8 |
| T22 | T21 | 13.8 |
| T23 | T22 | 13.9 |
| T24 | T23 | 13.10 |

Traceability: T1, T2, T4, T5, T6 → 13.1; T7 → 13.2; T8 → 13.3; T9, T10 → 13.4; T3, T11, T12, T13
→ 13.5; T14, T15, T16 → 13.6; T17, T18 → 13.7; T19–T22 → 13.8; T23 → 13.9; T24 → 13.10.

1. **T1 · Add `plugins.args` to the config schema with bounded validation.** depends on: none.
   files: `src/core/schema.ts`, `src/core/schema.test.ts`. est: 15m — acceptance:
   `MAX_PLUGIN_ARGS = 32` and `MAX_PLUGIN_ARG_LENGTH = 500` are exported; `plugins.args` is
   `Record<pluginId, string[]>` defaulting to `{}`; each entry is 1–500 chars with no NUL/CR/LF;
   arrays hold at most 32; `OpenscanConfigSchema.safeParse({})` yields `args: {}`; tests cover a
   valid multi-plugin map, an empty string, a 501-char entry, 33 entries, NUL and newline, and a
   non-plugin-id key. verify: `pnpm exec vitest run src/core/schema.test.ts`

2. **T2 · Carry plugin args through the contract and fix the contract fixture.** depends on: T1.
   files: `src/core/plugin.ts`, `src/core/evidence.ts`, `src/core/plugin.test.ts`,
   `templates/plugin/index.ts`, `src/core/config.test.ts`. est: 12m — acceptance:
   `RunContext.args: readonly string[]` is required; `RunPluginMeta.args?: string[]`; the
   `RunContext` literal in `src/core/plugin.test.ts:45-61` gains `args: []`; the template's local
   `RunContext` (`templates/plugin/index.ts:25-38`) gains `args: readonly string[]` and its header
   comment mentions it; `loadConfig` returns a configured `plugins.args` map and `{}` when absent
   (tested), and `resolveSettings` is unchanged. verify:
   `pnpm typecheck && pnpm exec vitest run src/core/config.test.ts src/core/plugin.test.ts`

3. **T3 · Make the code-plugin time budget configurable.** depends on: T2. files:
   `src/core/schema.ts`, `src/core/schema.test.ts`, `src/core/config.ts`, `src/core/config.test.ts`.
   est: 12m — acceptance: `scan.codeTimeoutMs` is an optional integer 1000–3600000;
   `DEFAULTS.codeTimeoutMs` stays 300000 (`src/core/config.ts:17-24`); `resolveSettings` reads the
   configured value instead of the constant (`src/core/config.ts:66-75`); `ScanSettings` already
   carries the field; tests cover 960000 accepted, below 1000 and above 3600000 rejected, and the
   default/override resolved. verify:
   `pnpm exec vitest run src/core/schema.test.ts src/core/config.test.ts`

4. **T4 · Runner: append plugin args to a command adapter's argv and record them.** depends on: T2.
   files: `src/core/runner.ts`, `src/core/runner.test.ts`. est: 14m — acceptance:
   `RunnerOptions.pluginArgs?: Record<string, string[]>`; argv is
   `[...withTargetSeparator(spec.argv).map(substitute), ...(options.pluginArgs?.[pluginId] ?? [])]`;
   args are not substituted; the `exec` trace event and the run metadata plugin entry carry the list
   when non-empty; tests named "appends plugin args…" prove order (target before arg, `--` before a
   standalone target), per-plugin isolation (a second plugin receives none) and both records; an
   absent map changes nothing. verify: `pnpm exec vitest run src/core/runner.test.ts -t "appends plugin args"`

5. **T5 · Runner: expose plugin args to code plugins and trace them.** depends on: T4. files:
   `src/core/runner.ts`, `src/core/runner.test.ts`. est: 10m — acceptance: the code-plugin
   `RunContext` includes `args: options.pluginArgs?.[pluginId] ?? []`; the code path's `exec` trace
   event carries the list; a test named "hands plugin args to a code plugin" has the plugin log
   `ctx.args.join(",")` and asserts it, and asserts the empty case. verify:
   `pnpm exec vitest run src/core/runner.test.ts -t "hands plugin args"`

6. **T6 · CLI: reject unknown ids in `plugins.args` and pass the map to the run.** depends on: T5.
   files: `src/cli.ts`, `src/cli.test.ts`. est: 12m — acceptance: after the registry is built, every
   key of `loaded.config.plugins.args` resolves via `registry.byId`; an unknown id prints a clear
   error and returns 1 before any run directory is created; the map is passed as `pluginArgs` to
   `runScan`; tests named "plugin args…" cover a known id recorded in the run metadata and an
   unknown id exiting 1. verify: `pnpm exec vitest run src/cli.test.ts -t "plugin args"`

7. **T7 · Nuclei: bound the default run and raise its command timeout.** depends on: none. files:
   `plugins/nuclei/plugin.json`. est: 5m — acceptance: `command.timeoutMs` is 900000; argv keeps
   `nuclei -u={target} -jsonl -silent` and adds `-rl 10 -c 10 -ni -timeout 10 -retries 1`; `-ni` is
   the no-interactsh (non-OOB) switch; no other manifest field changes. verify:
   `node -e "const m=require('./plugins/nuclei/plugin.json');const a=m.command.argv;if(m.command.timeoutMs!==900000)process.exit(1);for(const f of ['-rl','-c','-ni','-timeout','-retries'])if(!a.includes(f)){console.error('missing '+f);process.exit(1)};if(!a.includes('-u={target}')||!a.includes('-jsonl')||!a.includes('-silent'))process.exit(1)"`

8. **T8 · Runner: keep and parse partial results on a command timeout.** depends on: T5. files:
   `src/core/runner.ts`, `src/core/runner.test.ts`. est: 14m — acceptance: on `timedOut` the branch
   builds the timeout finding first, parses the captured stdout, retries once on the text up to the
   last newline only when the first parse threw, the buffer is unterminated and a newline exists,
   merges `[timeoutFinding, ...parsed]` or keeps `[timeoutFinding]`, traces `parse` with
   `partial: true` and `reason: "command-timeout"` plus `findings` or `error` (adding `limit` only
   for a parser cap error), and leaves the outcome `timeout`; tests named "partial…" cover
   SARIF-then-hang, nuclei JSONL with a half line, a no-newline buffer, and `not-json`, and assert
   the stdout evidence file still holds the captured text. verify:
   `pnpm exec vitest run src/core/runner.test.ts -t "partial"`

9. **T9 · Doctor: compute local data age (best effort).** depends on: none. files:
   `src/core/doctor.ts`, `src/core/doctor.test.ts`. est: 12m — acceptance: an exported
   `dataFreshnessFor(pluginId, env, now)` returns `{ file, dataDate, days } | null`; roots and
   candidate files are the named paths and bounded grype readdir from Decision 4; an explicitly
   set env var does not fall back; only
   `fs.statSync` is used; `days` is floored and clamped at 0; an unknown layout returns `null`;
   tests named "data age…" use temp dirs with `fs.utimesSync` to prove the mechanism (trivy
   metadata, grype database fallback, the nuclei marker, absent, a future mtime), without claiming
   the real cache layout, and assert no version probe is started. verify:
   `pnpm exec vitest run src/core/doctor.test.ts -t "data age"`

10. **T10 · Doctor: surface data age in rows, the table and the CLI.** depends on: T9. files:
    `src/core/doctor.ts`, `src/core/doctor.test.ts`, `src/cli.test.ts`. est: 8m — acceptance:
    `DoctorRow.dataAge?: { file, dataDate, days } | null` is set for trivy, grype and nuclei only;
    the table gains a `data age` column printing `<days>d` or `-`; `doctor --json` carries the
    field; a CLI test named "data age…" points the three env vars at a fixture dir, asserts a
    numeric day count, then at an empty dir asserts `null`, restoring the environment. verify:
    `pnpm exec vitest run src/core/doctor.test.ts src/cli.test.ts -t "data age"`

11. **T11 · Extract the ZAP code-plugin body into `plugins/_lib/zap-scan.ts`.** depends on: T2, T5.
    files: `plugins/_lib/zap-scan.ts`, `plugins/_lib/zap-scan.test.ts`,
    `plugins/zap-baseline/index.ts`. est: 14m — acceptance: `runZapScan(ctx, { script, timeoutMs,
    evidence })` mkdirs the evidence dir, runs `ctx.exec(script, ["-J", report, "-t" + target,
    ...ctx.args], { timeoutMs })`, throws a `ZAP wrote no report` error with the last 500 chars of
    stderr when no report exists, chmods 0600, and maps `parseZap` findings with the caller's
    evidence label; `plugins/zap-baseline/index.ts` calls it with the zap-baseline.py executable
    from PATH (as today at `plugins/zap-baseline/index.ts:10`), 240000 and the zap-baseline evidence
    report, and changes no behaviour; the unit test with a fake `RunContext` asserts the script
    argument, that `ctx.args` is spread after `-t<target>`, the label, the throw and the 0600 mode. verify:
    `pnpm exec vitest run plugins/_lib/zap-scan.test.ts`

12. **T12 · Add the opt-in `zap-full` code plugin and compile both entries.** depends on: T3, T11.
    files: `plugins/zap-full/plugin.json`, `plugins/zap-full/index.ts`, `tsconfig.build.json`.
    est: 12m — acceptance: the manifest has id `zap-full`, kind `code`, an entry resolving to
    `plugins/zap-full/index.ts`, capabilities `["dast"]`, targets `["url"]`, `requires.binaries`
    `["zap-full-scan.py","java"]`, an install hint naming ZAP, the `zaproxy` Python package and
    Java, a `valueAdd` saying the active scan is behind `--allow-active`, a description that says
    active (not passive) and `exclusive: true`; `name`, `version` and `description` are present,
    `links` carries an https `homepage`, `repository` and a `license` (the built-in manifest test,
    `src/core/tools.test.ts:96-101`, enforces these for every non-lab plugin), and `valueAdd` is
    non-empty; `plugins/zap-full/index.ts` calls the shared module with `zap-full-scan.py`, 900000
    and the zap-full evidence report; `tsconfig.build.json` includes `plugins/_lib/zap-scan.ts` and
    `plugins/zap-full/index.ts`; `pnpm typecheck` passes. verify:
    `pnpm typecheck && node -e "const m=require('./plugins/zap-full/plugin.json');if(m.kind!=='code'||m.exclusive!==true||!m.capabilities.includes('dast')||!m.targets.includes('url')||!m.requires.binaries.includes('zap-full-scan.py')||typeof m.name!=='string'||typeof m.version!=='string'||typeof m.description!=='string'||typeof m.valueAdd!=='string'||!/^https:\/\//.test(m.links?.homepage??'')||!/^https:\/\//.test(m.links?.repository??'')||typeof m.links?.license!=='string')process.exit(1)"`

13. **T13 · Keep the directory scanners working with `plugins/_lib`.** depends on: T12. files:
    `src/core/tools.test.ts`, `src/release/pack-check.ts`. est: 14m — acceptance:
    `src/core/tools.test.ts:84-103` filters directory entries to those containing a manifest before
    reading it (so `_lib` is skipped, not ENOENT) and asserts 16 built-ins ("all sixteen");
    `src/release/pack-check.ts:53-57` filters plugin directories the same way before requiring a
    compiled manifest per plugin directory (`:83`), and the required list adds
    `dist/plugins/_lib/zap-scan.js`. verify:
    `pnpm exec vitest run src/core/tools.test.ts && pnpm run check:pack`

14. **T14 · Vendor `docker/zap-full-scan.py` from zaproxy v2.17.1.** depends on: none. files:
    `docker/zap-full-scan.py`. est: 10m — acceptance: the file is upstream's `zap-full-scan.py` for
    tag v2.17.1 (the tag of the existing vendored scripts, `docs/container.md:84-85`), installed
    beside `docker/zap_common.py`, with the upstream Apache-2.0 header and an added OpenScan note;
    no local patch is needed because the script has no Automation Framework branch and writes the
    report with `os.path.join('/zap/wrk/', report_json)` (`docker/zap-full-scan.py:475-477`), where
    an absolute path wins; nothing else is edited; `python3 -m py_compile` passes. verify:
    `python3 -m py_compile docker/zap-full-scan.py && grep -q 'from zap_common import' docker/zap-full-scan.py && grep -q 'Zed Attack Proxy' docker/zap-full-scan.py && ! grep -qE '^[^#]*0\.0\.0\.0' docker/zap-full-scan.py`

15. **T15 · Dockerfile: install `zap-full-scan.py` and prove it in the tools stage.** depends on:
    T12, T14. files: `Dockerfile`. est: 14m — acceptance: the COPY line is exactly
    `COPY docker/zap-baseline.py docker/zap-full-scan.py docker/zap_common.py /usr/local/bin/`
    (replacing `Dockerfile:107`); the chmod at `Dockerfile:114` includes `zap-full-scan.py`; the
    tools-stage RUN line at `Dockerfile:117` runs both `zap-baseline.py -h >/dev/null` and
    `zap-full-scan.py -h >/dev/null`; the header comment at `Dockerfile:1` says 15 tool adapters;
    the tools stage builds and the installed script starts. verify:
    `grep -q 'zap-full-scan.py -h' Dockerfile && docker build --target tools -t openscan-tools:test . && docker run --rm --entrypoint sh openscan-tools:test -c 'test -f /usr/local/bin/zap-full-scan.py && zap-full-scan.py -h >/dev/null'`

16. **T16 · Smoke: 16 doctor rows, the zap-full probe and the nuclei marker.** depends on: T15.
    files: `docker/smoke-config.json`, `scripts/container-smoke.sh`. est: 12m — acceptance:
    `zap-full` is in the smoke config's enable list (so its doctor row is `available`); the doctor
    row assertion at `scripts/container-smoke.sh:48-59` expects 16, and the comment and final echo
    at `:48` and `:121` say 16; a bounded
    `docker run --rm --entrypoint zap-full-scan.py "$IMAGE" -h >/dev/null` joins the baseline `-h`
    check; the bundled nuclei templates marker is asserted with
    `test -s /home/openscan/nuclei-templates/.openscan-template-version`; no unbounded scan is
    added. verify: `bash -n scripts/container-smoke.sh && node -e "const c=require('./docker/smoke-config.json');if(c.plugins.enable.length!==16||!c.plugins.enable.includes('zap-full'))process.exit(1)" && grep -q 'rows.length !== 16' scripts/container-smoke.sh && grep -q 'openscan-template-version' scripts/container-smoke.sh`

17. **T17 · Runner: record the scope in the run metadata and trace unconfirmed active DAST.**
    depends on: T8. files: `src/core/runner.ts`, `src/core/evidence.ts`, `src/core/trace.ts`,
    `src/core/runner.test.ts`. est: 12m — acceptance: `RunMeta.scope?: { note, owner?,
    recordedAt }`; `RunnerOptions.scope?: { note, owner? }` and `allowActive?: boolean`; meta gets
    `scope` with `recordedAt = startedAt`; before a DAST plugin runs, when `allowActive` is true and
    no scope exists, the trace gets `scope-unconfirmed` with the plugin and a reason;
    `TraceEventName` includes `scope-unconfirmed`; tests named "scope…" cover recorded,
    unconfirmed and unaffected (no allow-active or non-DAST). verify:
    `pnpm exec vitest run src/core/runner.test.ts -t "scope"`

18. **T18 · CLI: scope-note / scope-owner flags and help.** depends on: T17, T6. files:
    `src/cli.ts`, `src/cli.test.ts`. est: 12m — acceptance: both flags parse; --scope-owner
    without --scope-note prints an error and returns 1; both are passed to `runScan` with
    `allowActive`; `help()` lists them; tests named "scope…" cover the recorded note and owner, the
    DAST checkpoint without a note, its absence for a non-DAST run, and the owner-only error.
    verify: `pnpm exec vitest run src/cli.test.ts -t "scope"`

19. **T19 · Docs: container, tool catalogue and landing page.** depends on: T12, T16, T18. files:
    `docs/container.md`, `docs/tools.md`, `docs/index.html`, `src/docs-site.ts`. est: 14m —
    acceptance: counts read 15 tool adapters and 16 plugins; `zap-full` is documented as an active
    scan; the authenticated DAST caveat shows `plugins.args` examples using `-n` (context file
    mounted under /zap/wrk), `-U` (user), `-z` (ZAP options) and `-c` (rule config, also under
    /zap/wrk), with a context-file snippet carrying a placeholder cookie header and a warning that
    args are recorded in the run metadata and the trace; the container doc explains that a full
    scan needs `scan.codeTimeoutMs` above the exec timeout with margin because the code-plugin
    budget is the outer cap; the scope record is documented; `docs/tools.md` gains a zap-full row
    and section, the nuclei diagram shows the bounded argv with a `plugins.args` note for
    `-tags`/`-severity`, the tool-adapter pie is retitled and shows 8 default-enabled and 7
    opt-in; `docs/index.html` updates its meta description, hero, catalogue heading, caption, DAST
    note, names zap-full in the tool list at `docs/index.html:67` and adds a zap-full table row;
    `"zap-full"` is added to `TOOL_IDS` (`src/docs-site.ts:20-36`) so the landing-page validator
    checks it; no "OWASP certified/compliant" wording. verify:
    `grep -q 'zap-full-scan.py' docs/container.md && grep -q -- '--scope-note' docs/container.md && grep -q 'plugins.args' docs/container.md && grep -q 'codeTimeoutMs' docs/container.md && grep -q 'zap-full' docs/tools.md && grep -q -- '-rl 10' docs/tools.md && grep -q 'zap-full' docs/index.html && ! grep -qiE 'owasp[- ](certified|compliant)' docs/container.md docs/tools.md docs/index.html && pnpm exec vitest run src/docs-site.test.ts`

20. **T20 · Docs: plugin authoring and README.** depends on: T12, T18. files:
    `docs/plugins.md`, `README.md`. est: 12m — acceptance: `docs/plugins.md` documents
    `plugins.args` (shape, the 32/500 caps, non-empty and no NUL/newline, appended after the
    substituted argv and after any `--`, no placeholder substitution, recorded in the run metadata
    and the trace, unknown id rejected at scan start, never a secret), its ctx field list
    (`docs/plugins.md:46-47`) names `args`, and its parser list still matches `ParserIdSchema` (no
    parser was added); the README updates the container count, the DAST diagram and coverage row,
    the command synopsis (scope-note, scope-owner) and the tool table, and the stale counts are
    corrected: the PATH line (`README.md:56`) says 15 CLIs, the capability pie
    (`README.md:157-167`) counts dast 3, and the adapter sentence (`README.md:264`) names
    zap-full. verify:
    `grep -q 'plugins.args' docs/plugins.md && grep -q 'ctx.args' docs/plugins.md && grep -q 'zap-full' README.md && grep -q 'zap-json' docs/plugins.md && grep -q '15 CLIs on PATH' README.md && ! grep -q '14 CLIs on PATH' README.md && grep -q '"dast" : 3' README.md && ! grep -q '"dast" : 2' README.md && ! grep -qiE 'owasp[- ](certified|compliant)' docs/plugins.md README.md`

21. **T21 · Changelog and AGENTS.** depends on: T19, T20. files: `CHANGELOG.md`, `AGENTS.md`.
    est: 8m — acceptance: `CHANGELOG.md` gets an `## [Unreleased]` section with Added (per-plugin
    args, `zap-full`, partial timeout results, doctor data age, scope record, configurable code
    timeout) and Changed (nuclei bounded defaults); the AGENTS adapter line (`AGENTS.md:87`) names
    `zap-full` and stays one line, the container line (`AGENTS.md:104`) says 15 tool adapters, and
    the runner line (`AGENTS.md:59`) says the code-plugin time budget is configurable via
    `scan.codeTimeoutMs` (default 300 s). verify:
    `grep -q '## \[Unreleased\]' CHANGELOG.md && grep -q 'zap-full' CHANGELOG.md && grep -q 'zap-full' AGENTS.md && grep -q '15 tool adapters' AGENTS.md && ! grep -q 'installs all 14 tool adapters' AGENTS.md && grep -q 'scan.codeTimeoutMs' AGENTS.md`

22. **T22 · Register the plan page for the docs validator.** depends on: T21. files:
    `docs/openscan-dast-plan.md`, `src/docs-pages.ts`. est: 8m — acceptance: the page begins with
    `---`, `layout: default`, a non-empty `title:` and `---` followed by its `#` heading, and
    `"openscan-dast-plan"` is added to `EXPECTED_DOC_PAGES` (`src/docs-pages.ts:3-17`); the page
    contains no unwrapped Liquid delimiter. verify:
    `pnpm exec vitest run src/docs-pages.test.ts`

23. **T23 · Append TASKS rows 13.1–13.10 with legend statuses.** depends on: T22. files:
    `TASKS.md`. est: 10m — acceptance: one work-package heading and ten rows are appended to
    `TASKS.md` after rows 12.1-12.4 (`TASKS.md:148-157`), using only the legend statuses
    (`TASKS.md:5`); rows are marked done for 13.1 through 13.9 and ready for 13.10, with their gate
    outputs; rows 1–12 are byte-identical; the row map is T1, T2, T4, T5 and T6 for row 13.1, T7 for row 13.2, T8 for row 13.3, T9 and T10 for row 13.4, T3, T11, T12 and T13 for row 13.5, T14, T15 and T16 for row 13.6, T17 and T18 for row 13.7, T19 through T22 for row 13.8, T23 for row 13.9 and T24 for row 13.10; the plan-state command accepts the file. verify:
    `test "$(grep -c '^| 13\.' TASKS.md)" = 10 && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md`

24. **T24 · Final gate over the final bytes.** depends on: T23. files: `TASKS.md` (row 13.10
    status). est: 14m estimate, but this is the one gate task that may exceed it: it rebuilds the
    container and runs the full smoke. Acceptance: the root suite, typecheck, the lab's 21, e2e,
    pack, versions and the container smoke are green; row 13.10 is marked `done` with the quoted
    outputs; `plan-state --require-complete` exits 0. verify:
    `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && pnpm run test:container && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
