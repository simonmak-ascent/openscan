# DAST strengths — Phase 1 plan (referenced credentials for DAST arguments)

Depth: **cross-cutting** (schema, secret-reference resolver, runner, CLI, docs and tests).

Target: `feat/dast-strengths`, based on `origin/main` `94d02df`. The codebase is modularised:
`src/core/runner.ts` is a 24-line re-export module and the runner implementation lives under
`src/core/run/`, while the CLI lives under `src/cli/`. The locators below are the verified worktree
layout at `94d02df`.

## Decision

### Phase 1 choice

**Phase 1 is referenced credentials for `plugins.args`: `{env:NAME}` and `{file:path}` tokens are
resolved at exec time, and only the reference is ever recorded.** Authentication is the first
table stake of every commercial DAST peer (the 2026-12-19 vendor research in the brief), and it is
the one gap OpenScan cannot work around today: the documented auth route is a ZAP context file
plus `-n`/`-U` arguments (`docs/container.md:88`), and `plugins.args` explicitly must never
carry a credential because args are persisted in the run metadata (`src/core/run/run-scan.ts:130-131`)
and in the `exec` trace event (`src/core/run/run-plugin.ts:217`, `src/core/run/code-plugin.ts:128`,
`src/core/run/code-plugin.ts:133-134`, `docs/plugins.md:65`). Every header/token-authenticated adapter
that forwards `ctx.args` unchanged (nuclei, httpx, wapiti, nikto and the ZAP `-z` options)
is therefore blocked from authenticated scanning, not for lack of a flag but for lack of a safe way
to supply the value.
A reference resolver is the smallest cross-cutting primitive that removes that blocker for every
present and future adapter: it is additive config, needs no new npm dependency, no new consent flag
(`--allow-active` remains the DAST gate at `src/cli/scan-command.ts:136-146`), and is provable
offline with unit and runner tests. A credentialed-consent flag (proposed name allow-credentialed,
not implemented) and its envelope, designed in
`docs/openscan-pentest-expansion-plan.md:37-48`, stay deferred to Phase 2; this phase implements its
"value never echoed or traced" half for arguments.

### Design decisions

1. **References live only in `plugins.args`.** Manifest `argv` keeps its single-pass
   `{target|host|workDir|evidenceDir}` substitution (`src/core/run/run-plugin.ts:163`); a target
   path containing `{env:...}` is never re-expanded.
2. **Resolution happens in the command branch; code plugins opt in explicitly.** The shared `exec`
   closure (`src/core/run/run-plugin.ts:131-143`) is used by code plugins too (`runCodePlugin` at
   `:332`, `ctx.exec` at `src/core/run/code-plugin.ts:68-69`), so it does no reference resolution.
   In the command branch a copy of `extraArgs` is resolved by position at
   `src/core/run/run-plugin.ts:162-164` (the entries appended after the substituted manifest argv),
   never every argv entry, so target- or manifest-derived text stays literal even when it equals a
   configured reference (test: a target named `{env:HOME}` reaches the child verbatim); the raw
   `extraArgs` is kept for the exec trace at `:222`. The code path rewrites nothing by content:
   `RunContext` (`src/core/plugin.ts:142-158`) gains a required `resolvedArgs: readonly string[]`
   which is `ctx.args` with reference tokens resolved (the same entries when none is a reference),
   while `ctx.args`
   (`src/core/run/code-plugin.ts:66`) stays raw and is the only list ever recorded. A code plugin
   opts in by spreading `ctx.resolvedArgs` (the ZAP shared module `plugins/_lib/zap-scan.ts:34`
   does this instead of spreading `ctx.args`), and `resolvedArgs` must never be logged. A plugin
   that forwards `ctx.args` or transforms an entry (e.g. `plugins/schemathesis/index.ts:55-65`
   resolves `ctx.args[0]`) passes the literal reference.
3. **The record is the reference.** The run metadata
   (`.openscan/runs/<runId>/run.json`; command and code args at
   `src/core/run/run-scan.ts:130-131`) and the `exec` trace
   (`src/core/run/run-plugin.ts:217`, `src/core/run/code-plugin.ts:128`, with the code plugin's
   args at `src/core/run/code-plugin.ts:133-134`) keep the raw `{env:...}` / `{file:...}` string. A
   new `secret-arg` trace event carries only the reference names (`env:NAME`, `file:path`), never a
   value; `TraceEventName` gains it at `src/core/trace.ts:11-23`, and the existing 500-character
   cap (`src/core/trace.ts:34`) still applies.
4. **Fail closed, and name the reference only.** A missing/empty environment variable or an
   unreadable/oversize file throws `SecretRefError` whose message names `{env:NAME}` or
   `{file:path}`; the value is never interpolated. The existing plugin error path turns it into one
   `plugin-error` finding (`src/core/run/run-plugin.ts:273`, `:316`, `:340`) and the CLI exits 1.
5. **Bounded file input.** `{file:path}` resolves against the config root
   (`src/core/config.ts:41-46`, the same base as `pluginDirs` at `:85-88`), is capped at 64 KiB
   before reading, rejects NUL, trims exactly one trailing line ending, and the resolved argument is
   capped at 8192 characters. At most four references are allowed per argument entry.
6. **The child environment allowlist is unchanged.** A tool that reads the variable itself still
   needs it in the manifest `env` list (`src/core/plugin.ts:121-122`,
   `src/core/run/exec.ts:14`); a reference only puts the value into that tool's argv.
7. **No manifest contract change.** `schemaVersion: 1` (`src/core/schema.ts:127-154`, the literal
   at `:128`) is untouched; the only schema change is inside the config's `PluginArgSchema`
   (`src/core/schema.ts:103-107`).
8. **A reference disables the incremental cache.** The cache key hashes the raw argv
   (`src/core/run/run-plugin.ts:176-184`), which holds the reference, not the value, so a rotated
   secret would reuse the previous run's entry. A plugin whose args carry a reference is therefore
   not cacheable, and the test rotates the value between two runs to prove the second is a miss.
9. **Docs move with the code:** `docs/plugins.md` (the args section, `:53-65`; the credential
   sentence is `:65`), `docs/container.md` (Authenticated DAST, `:88`), `CHANGELOG.md` (Unreleased),
   and `TASKS.md` (plan record; rows 24.1-24.7, because 20.1-20.7 belong to a prior work package).
   `README.md` and `AGENTS.md` are not changed: the args mechanism is documented by its owner page,
   and the plan deliberately avoids count churn.

### Roadmap after Phase 1

- **Phase 2 · Credential envelope and consent.** A credentialed-consent flag (proposed name
  allow-credentialed, not implemented) plus a credential descriptor read at run time, building on
  the reference resolver; needs its own threat model
  (`docs/openscan-pentest-expansion-plan.md:37-48`).
- **Phase 3 · Login sequences and ZAP context generation.** A validated auth descriptor
  (login URL, form/JSON fields, CSRF token, success check) rendered to a ZAP context file in the
  evidence directory, with every value a reference; recorded login sequences.
- **Phase 4 · Scan policies and per-target profiles.** Named policy bundles (plugins, args, safety,
  scope) selected per target instead of one global config.
- **Phase 5 · OAST.** interactsh-style out-of-band confirmation; needs network, so it is planned,
  not implemented here (nuclei's `-ni` default at `docs/openscan-dast-plan.md:19-24` is the
  non-OOB baseline).
- **Phase 6 · Confirmation, evidence and scoring.** Request/response evidence per DAST finding,
  proof-based confirmation before reporting, CVSS from tool data.
- **Phase 7 · Incremental retest and CI gating.** Retest a prior run's findings only, and
  a new-findings threshold (proposed name fail-on-new, not implemented) over `newSinceBaseline`
  (`src/core/model/finding.ts:36`, ranked at `src/core/relevance.ts:35-36`), reusing the
  `--fail-on` exit-code convention (exit 2).
- **Phase 8 · Spec-driven API/GraphQL and SPA crawling.** OpenAPI/GraphQL import for schemathesis
  and a crawler/SPA seed list.

## Open questions

None open. The header-flag question is settled by measurement: `nuclei -h | grep -i header` and `httpx -h | grep -i header` both print `-H, -header string[] custom header/cookie to include in all http request in header:value format (cli, file)`, while `nikto -Help | grep -i header` prints no header flag, so no example names one for nikto.

## File-by-file change list

New files:

| path | purpose | task |
|---|---|---|
| `src/core/secret-ref.ts` | reference grammar (T1), availability predicate and bounded resolution (`{env:NAME}`, `{file:path}`) (T2) | T1, T2 |
| `src/core/secret-ref.test.ts` | unit tests for resolution, caps, errors and non-leakage | T2 |
| `src/core/run/secret-ref-runner.test.ts` | the new runner cases (command suffix by position, raw `ctx.args` vs `resolvedArgs`, target literal through `ctx.exec`, cache miss, scoped non-leak), kept out of the 285-line `run-scan.test.ts` | T3 |

Edited files:

| path | change | task |
|---|---|---|
| `src/core/schema.ts` | `PluginArgSchema` also validates reference tokens (well formed, at most four, env-name shape) | T1 |
| `src/core/schema.test.ts` | accept/reject cases for references, existing caps unchanged | T1 |
| `src/core/trace.ts` | `secret-arg` in `TraceEventName` | T3 |
| `src/core/run/run-plugin.ts` | resolve only the configured `extraArgs` suffix on the command path (381 lines today: stay under the 400-line ratchet); keep raw args in the exec trace | T3 |
| `src/core/run/code-plugin.ts` | expose `resolvedArgs`; keep `ctx.args` raw; keep raw args in the exec trace | T3 |
| `plugins/_lib/zap-scan.ts` | spread `ctx.resolvedArgs` instead of `ctx.args` | T3 |
| `plugins/_lib/file-report.ts` | spread `ctx.resolvedArgs` at `:53` instead of `ctx.args` | T3 |
| `plugins/_lib/file-report.test.ts` | its fakeContext (`:26-54`) supplies non-empty args; assert `resolvedArgs` is the resolved copy | T3 |
| `templates/plugin/index.ts` | the template's local `RunContext` gains `resolvedArgs` | T3 |
| `templates/plugin/index.test.ts` | the literal of the template's local `RunContext` gains `resolvedArgs: []` | T3 |
| `src/core/plugin.ts` | `RunContext.resolvedArgs: readonly string[]` (required; the same entries when none is a reference) | T3 |
| `src/core/plugin.test.ts` | its contextual `RunContext` literal (`:45-62`) gains `resolvedArgs: []` | T3 |
| `plugins/_lib/zap-scan.test.ts`, `plugins/nikto/index.test.ts`, `plugins/sqlfluff/index.test.ts` (and the other `RunContext` fixtures) | set `resolvedArgs` to the resolved copy of each fixture's `args` in every `RunContext` literal | T3 |
| `src/core/run/run-scan.test.ts` | only the assertions that must sit beside the existing fixture (`:187`, metadata `:209-213`, exec trace `:215`) | T3 |
| `src/cli/scan-command.ts` | preflight reference availability over the available plugins in `runnableSelection` before `runScan` | T4 |
| `src/cli/commands.test.ts` | scan-command cases: unset env / missing file / empty file exit 1 with no run directory; a present reference passes; an unrelated plugin's unset reference exits 0; an unavailable plugin's unset reference exits 0 and still reports plugin-unavailable | T4 |
| `docs/plugins.md` | args section and the `ctx` field list document references, `resolvedArgs`, and that it must never be logged | T5 |
| `docs/container.md` | authenticated DAST example with a reference | T5 |
| `CHANGELOG.md` | one `Unreleased` Added bullet | T5 |
| `TASKS.md` | rows 24.1-24.7 for T1-T7 (20.1-20.7 are taken by a prior work package) | T6 |

No dependency changes: `package.json` (`zod` only, `:70-71`) and `pnpm-lock.yaml` are untouched.

## Test plan

1. **Schema (T1).** `PluginArgSchema` accepts `{env:LAB_SESSION}`, an embedded
   `Cookie: session={env:LAB_SESSION}` and `{file:auth/session.txt}`; rejects `{env:}`,
   `{env:lowercase}`, `{file:}`, an unclosed `{env:A`, five references in one entry (exactly four
   is accepted), and keeps rejecting the 501-character entry, 33 entries, NUL, CR and LF.
2. **Resolver (T2).** Environment set / missing / empty; file relative to the root, absolute,
   missing, a directory, over the byte cap, NUL inside, one trailing newline trimmed and only one;
   two references in one value resolved in a single pass; a value that itself looks like a token is
   not re-expanded; the resolved-length cap; every error message contains the reference and not the
   value.
3. **Runner (T3).** The new cases live in `src/core/run/secret-ref-runner.test.ts`;
   `src/core/run/run-scan.test.ts` keeps only assertions beside its existing fixture (`:187`,
   metadata `:209-213`, exec trace `:215`) because it is already 285 lines against the 400-line
   ratchet. The child compares its argv with the expected resolved value and writes a marker
   **outside** the run directory (a temp file), proving receipt without putting the value in the
   evidence. On the command path only the configured `extraArgs` suffix is resolved, by position;
   a target named `{env:HOME}` reaches the child verbatim even when a configured reference has the
   same text. Inside the run directory, `.openscan/runs/<runId>/run.json`, `trace.jsonl` and the
   per-plugin log must hold the raw reference and no resolved value, and a `secret-arg` event
   holds reference names only. A missing variable produces one `plugin-error` whose
   `SecretRefError` message names the reference and not the value. A code plugin's `ctx.args` is
   raw, `ctx.resolvedArgs` is the resolved copy, and a target-derived entry passed to `ctx.exec`
   stays literal; a code plugin that transforms `ctx.args[0]` before exec (like
   `plugins/schemathesis/index.ts:55-65`) receives the literal reference. A reference-bearing
   plugin is a cache miss after the value rotates, and a second run with the same unchanged value
   is also a miss (no `plugin:cache-hit` checkpoint, no cache entry). A non-reference argument
   still reaches the child through a plugin spreading `resolvedArgs`. In each shared module at
   least one fixture has `args` holding a reference and `resolvedArgs` a different resolved value,
   proving the spread source matters. Tool
   stdout/stderr evidence may still contain an echoed value: that is documented, not asserted
   away.
4. **CLI (T4).** An unset environment reference for a runnable available plugin exits 1 and
   creates no run directory; a missing file reference exits 1; a temporary file reference passes
   and the run metadata records the reference; an empty file reference exits 1; an entry whose
   resolved value exceeds the cap exits 1; an unset reference
   for a disabled, unselected or DAST-skipped plugin exits 0; an unset reference for an unavailable plugin (missing binary)
   exits 0 and the run still reports plugin-unavailable; an unknown plugin id in `plugins.args`
   still exits 1.
5. **Gate (T7).** The full suite, typecheck and the lab's 21 tests stay green; no existing test is
   deleted or weakened.

## Verification commands

```bash
# Per area (each task's verify)
pnpm exec vitest run src/core/schema.test.ts
pnpm exec vitest run src/core/secret-ref.test.ts
pnpm exec vitest run src/core/run/secret-ref-runner.test.ts && pnpm exec vitest run src/core/run/run-scan.test.ts src/structure/file-size.test.ts plugins/_lib/zap-scan.test.ts plugins/_lib/file-report.test.ts
pnpm exec vitest run src/cli/commands.test.ts

# Docs and records
grep -q '{env:' docs/plugins.md
grep -q '{file:' docs/plugins.md
grep -q 'secret-arg' docs/plugins.md
grep -q '{env:' docs/container.md
grep -qi 'secret reference' CHANGELOG.md
test "$(grep -c '^| 24\.' TASKS.md)" = 7

# Full gates
pnpm test
pnpm typecheck
pnpm --filter owasp-lab test
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md
```

Each command can fail: vitest exits non-zero on a failed expectation, `grep -q` exits 1 when the
text is absent, `test` exits 1 on a count mismatch, and the `pnpm` gates propagate their own exits.

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| A resolved secret is visible in the child's argv (`/proc/<pid>/cmdline`) to the same OS user | documented; prefer a tool's context/config-file option where one exists (`docs/container.md:88`); no core log, trace or run metadata ever writes the value | remove the reference from `openscan.config.json`; nothing persisted |
| A tool echoes the header to stdout/stderr, so the value can appear in `stderr.log`, in the evidence stdout, in the `plugin-error` finding quoting the last 2 KB (`src/core/run/run-plugin.ts:273`, `:316`) or in a SARIF message written to `.openscan/runs/<runId>/findings.json` (`src/core/run/run-scan.ts:241`) | documented in `docs/plugins.md`; the resolver's own errors never include the value; `.openscan/runs/<runId>/run.json`, `trace.jsonl` and the per-plugin log are asserted clean; the existing rule that tools must not print secrets stays | delete the affected run directory (`.openscan/` is gitignored) |
| `{file:path}` reads an unintended file | operator-owned config, the same trust as `pluginDirs`; 64 KiB pre-read cap; NUL rejected; errors name the path, not content | remove the entry |
| A secret file has a trailing newline or is too large | exactly one line ending is trimmed; the resolved cap (8192) and byte cap are explicit and tested | point the reference at a smaller file |
| The child does not inherit the variable, so a tool that reads it directly still fails | documented: a reference only feeds argv; the manifest `env` list is unchanged (`src/core/plugin.ts:121-122`) | add the variable to the manifest `env` (a separate change) |
| The branch layout differs from this plan, so a patch does not apply | the locators were verified at `94d02df`; tasks name behaviour, not only line numbers | rebase the commit series; the change is additive |
| Reverting leaves configs with literal `{env:...}` values passed to tools | the pre-change behaviour was already to pass args verbatim (`src/core/run/run-plugin.ts:163`), so a revert restores it exactly | revert the commit series |

## Tasks

Dependency table:

| task | depends on | TASKS row |
|---|---|---|
| T1 | none | 24.1 |
| T2 | T1 | 24.2 |
| T3 | T2 | 24.3 |
| T4 | T3 | 24.4 |
| T5 | T3, T4 | 24.5 |
| T6 | T5 | 24.6 |
| T7 | T6 | 24.7 |

1. **T1 · Validate reference tokens in the plugin-arg schema.**
   depends on: none.
   files: `src/core/secret-ref.ts` (new, grammar only), `src/core/schema.ts`,
   `src/core/schema.test.ts`.
   acceptance: the token grammar lives in `src/core/secret-ref.ts` (extended by T2), and
   `PluginArgSchema` (`src/core/schema.ts:103-107`) additionally rejects a malformed `{env:`/`{file:`
   token, more than four references per entry, and an env name not matching
   `/^[A-Z_][A-Z0-9_]*$/`; the 1-500 character cap and the NUL/CR/LF rejection are unchanged, as is
   `plugins.args` `Record<pluginId, string[]>` with `MAX_PLUGIN_ARGS`; tests cover the accept and
   reject cases in the Test plan.
   verify: `pnpm exec vitest run src/core/schema.test.ts`
2. **T2 · Add the bounded secret-reference resolver.**
   depends on: T1.
   files: `src/core/secret-ref.ts` (extend), `src/core/secret-ref.test.ts` (new).
   acceptance: exports `SecretRef`, `SecretRefError`, `collectSecretRefs(value)`, a shared
   availability predicate
   (`secretRefProblem(value, { env, root, maxResolvedLength?, maxFileBytes? })`, reused by the
   CLI preflight) which applies the same checks as resolution over the whole argument entry,
   including the resolved-length cap (env defined and non-empty; file present, regular, within
   `maxFileBytes`, free of NUL, and non-empty after the one-line-ending trim; the resolved entry
   within `maxResolvedLength`), with `src/core/secret-ref.test.ts` covering each failure
   and `resolveSecretRefs(value, { env, root, readFile?, maxResolvedLength?, maxFileBytes? })` with the
   defaults 8192 and 65536; callers (T3's runner and T4's CLI) pass `env: process.env`; `{env:NAME}` reads `env[NAME]` and
   fails on undefined or empty; `{file:path}` resolves a relative path against `root`, stats before
   reading, rejects over-cap files and NUL, trims exactly one trailing `\r?\n`, and fails with the
   reference (never the content) in the message, and a file whose trimmed content is empty fails
   closed exactly like an empty env value; resolution is single-pass; the tests in the Test plan
   pass.
   verify: `pnpm exec vitest run src/core/secret-ref.test.ts`
3. **T3 · Resolve command arguments and expose `resolvedArgs`.**
   depends on: T2.
   files: `src/core/run/run-plugin.ts`, `src/core/run/code-plugin.ts`, `src/core/plugin.ts`,
   `src/core/plugin.test.ts`, `src/core/trace.ts`, `plugins/_lib/zap-scan.ts`,
   `plugins/_lib/file-report.ts`,
   every `RunContext` literal fixture under `plugins/` (17 files, including
   `plugins/_lib/zap-scan.test.ts`, `plugins/_lib/file-report.test.ts`,
   `plugins/nikto/index.test.ts` and `plugins/sqlfluff/index.test.ts`), plus the template
   fixtures `templates/plugin/index.ts`, `templates/plugin/index.test.ts`,
   `src/core/run/secret-ref-runner.test.ts` (new),
   `src/core/run/run-scan.test.ts` (minimal).
   acceptance: the shared `exec` closure (`src/core/run/run-plugin.ts:131-143`) does no reference
   resolution and stays literal for code plugins (`runCodePlugin` at `:332`, `ctx.exec` at
   `src/core/run/code-plugin.ts:68-69`); in the command branch a copy of `extraArgs` is resolved by
   position at `src/core/run/run-plugin.ts:162-164`, never every argv entry, and the raw
   `extraArgs` is kept for the exec trace at `:222`; `RunContext` (`src/core/plugin.ts:142-158`)
   gains a required `resolvedArgs: readonly string[]` (the same entries when none is a reference), the
   resolved copy of `ctx.args`, while `ctx.args` (`src/core/run/code-plugin.ts:66`) stays raw and
   is the only list recorded; `plugins/_lib/zap-scan.ts:34` spreads `resolvedArgs`, and every
   `RunContext` literal fixture sets `resolvedArgs` to the resolved copy of that fixture's `args`
   (`plugins/_lib/zap-scan.test.ts:39`, `plugins/nikto/index.test.ts:36`,
   `plugins/sqlfluff/index.test.ts:36`, and the rest under `plugins/`); a non-reference argument
   still reaches the child through a plugin spreading `resolvedArgs`
   (`plugins/_lib/zap-scan.test.ts:60-76`); at least one fixture in each shared module
   (`plugins/_lib/zap-scan.test.ts`, `plugins/_lib/file-report.test.ts`) has `args` holding a
   reference and `resolvedArgs` holding a different resolved value, and asserts the child receives
   the resolved value; a target named `{env:HOME}` reaches the child verbatim
   even when a configured reference equals it, and a target-derived entry passed to `ctx.exec`
   stays literal; a `secret-arg` event with
   `{ refs }` (names only) is written once per plugin run when references are present, and
   `secret-arg` is in `TraceEventName` (`src/core/trace.ts:11-23`); the run metadata
   (`.openscan/runs/<runId>/run.json`; `src/core/run/run-scan.ts:130-131`) and the `exec` events
   (`src/core/run/run-plugin.ts:217`, `src/core/run/code-plugin.ts:128`,
   `src/core/run/code-plugin.ts:133-134`) keep the raw list, and
   `.openscan/runs/<runId>/run.json`, `trace.jsonl` and the per-plugin log contain no resolved
   value; the child proves receipt with a marker outside the run directory; a reference-bearing
   plugin is a cache miss after the value rotates (design decision 8), and a second run with the
   same unchanged value is also a miss (no `plugin:cache-hit` checkpoint, no cache entry), proving
   the reference disables caching rather than just changing the key;
   `src/core/run/run-plugin.ts`
   stays within the 400-line ratchet (381 lines today, `src/structure/file-size.test.ts`), moving a
   helper into `src/core/secret-ref.ts` if needed, and the new cases sit in
   `src/core/run/secret-ref-runner.test.ts` so `src/core/run/run-scan.test.ts` (285 lines) does not
   cross 400; a missing reference yields one `plugin-error` naming it; the Test plan's runner cases
   pass.
   verify: `pnpm exec vitest run src/core/run/secret-ref-runner.test.ts && pnpm exec vitest run src/core/run/run-scan.test.ts src/structure/file-size.test.ts plugins/_lib/zap-scan.test.ts plugins/_lib/file-report.test.ts && pnpm typecheck`
4. **T4 · Preflight references before a run starts.**
   depends on: T3.
   files: `src/cli/scan-command.ts`, `src/cli/commands.test.ts`.
   acceptance: after the unknown-plugin-id check (`src/cli/scan-command.ts:115-117`) and before
   `runScan` (the map is passed at `src/cli/scan-command.ts:217`), references are checked only for
   plugins in `runnableSelection` whose state is `available` (an unavailable plugin stays in the
   selection but the runner returns plugin-unavailable before any exec:
   `src/core/registry.ts:185-190`, `src/core/run/run-plugin.ts:95-118`), i.e. after target-kind
   filtering and after DAST plugins are skipped without `--allow-active`
   (`src/cli/scan-command.ts:131-147`) (env present and non-empty; file an existing regular file
   resolved against the config root, through the resolver's exported availability predicate over
   the whole entry (including the resolved-length cap), so an empty, oversize or NUL file, or an
   over-long resolved entry, fails before a run directory is created); an unset reference for a
   disabled, unselected, DAST-skipped
   or unavailable plugin does not fail the scan (the unavailable plugin still reports its
   plugin-unavailable finding); the first failure for a runnable available plugin prints the
   plugin id and the reference only and returns 1 without creating `.openscan/runs/<id>`; a test
   named "reference preflight" covers the runnable failure, the empty-file failure, the
   unrelated-plugin exit 0 and the unavailable-plugin exit 0; the Test plan's CLI cases pass.
   verify: `pnpm exec vitest run src/cli/commands.test.ts && grep -q 'reference preflight' src/cli/commands.test.ts`
5. **T5 · Document the reference mechanism and record it in the changelog.**
   depends on: T3, T4.
   files: `docs/plugins.md`, `docs/container.md`, `CHANGELOG.md`.
   acceptance: `docs/plugins.md:53-65` replaces the absolute "a credential must never be an arg"
   sentence (`docs/plugins.md:65`) with the mechanism (tokens, four per entry, exec-time
   resolution, raw reference recorded, `secret-arg` event, file base and caps, one newline
   trimmed, argv visibility, unchanged env allowlist, and the code-plugin rule: `ctx.args` is
   raw, `ctx.resolvedArgs` is the resolved copy, a plugin opts in by spreading it, and
   `resolvedArgs` must never be logged); `docs/container.md:88` gains one placeholder
   example using `{env:...}` and keeps the `/zap/wrk` note for `-n`/`-c`, and the paragraph at
   `docs/container.md:98-99` no longer says the cookie is "never in an arg": it explains references
   and that args are recorded as references; `CHANGELOG.md` `[Unreleased]` gains one Added bullet
   mentioning secret references; no real value appears in any file.
   verify: `grep -q '{env:' docs/plugins.md && grep -q '{file:' docs/plugins.md && grep -q 'secret-arg' docs/plugins.md && ! grep -q 'a credential must never be an arg' docs/plugins.md && grep -q '{env:' docs/container.md && ! grep -q 'never in an arg' docs/container.md && grep -qi 'secret reference' CHANGELOG.md && grep -q 'resolvedArgs' docs/plugins.md`
6. **T6 · Append the plan-state rows.**
   depends on: T5.
   files: `TASKS.md`.
   acceptance: one work-package heading for this plan and exactly seven rows `24.1`-`24.7` using
   only the legend statuses (`TASKS.md:5`): `24.1`-`24.6` **done** with their quoted gate output
   (T1-T6 have run by the time this row is written) and `24.7` **ready** as the frontier; the
   existing 20.1-20.7 rows belong to a prior work package and are untouched, as are all earlier
   rows.
   verify: `test "$(grep -c '^| 24\.' TASKS.md)" = 7 && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md`
7. **T7 · Final gate over the final bytes.**
   depends on: T6.
   files: `TASKS.md`.
   acceptance: `pnpm test`, `pnpm typecheck`, the lab's 21 tests, `pnpm test:e2e` (the trace-event
   multiset and run-directory goldens at `src/e2e/release.e2e.ts:135` and
   `src/e2e/contract.ts:113-118`), `pnpm run check:pack`, `pnpm run check:marketing` (docs are a
   checked surface) and `pnpm run check:versions` (it parses `docs/container.md`) are green; run the
   gate commands, mark 24.7 done with the quoted output, then
   `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` must exit 0.
   verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && pnpm run check:marketing && pnpm run check:versions && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
