# Plan — Log audit fixes: version probe, ZAP data directory, web favicon

Depth: **cross-cutting**. Three independent surfaces are touched: the core version probe
(`src/core/tools.ts`), the runner's `ctx.exec` contract plus the shared ZAP plugin body
(`src/core/plugin.ts`, `src/core/run/code-plugin.ts`, `src/core/run/run-plugin.ts`,
`plugins/_lib/zap-scan.ts`), and the loopback web UI's static assets (`src/web/server.ts`,
`src/web/public/`). No new dependency, no schema change, no change to `.openscan/runs` layout or to
the lab target.

## Decision

Three measured log defects are fixed in one change set, each with its own failing test first.

1. **Version probe.** The probe in `src/core/tools.ts:57-67` spawns `["--version"]` with a
   PATH-only environment (`src/core/tools.ts:62`), a 3 s budget (`src/core/tools.ts:28`), requires
   exit 0 (`src/core/tools.ts:64`) and reads only the first stdout line (`src/core/tools.ts:65`).
   The replacement keeps the `VersionProbe` signature (`src/core/tools.ts:26`), the per-binary
   memo (`src/core/tools.ts:46-55`) and the manifest fallback (`src/core/tools.ts:69-81`), and
   changes only `probeUncached`:
   - a static argv override table (`VERSION_PROBE_ARGS`) keyed by binary name: `ffuf` → `["-V"]`,
     `kics`, `kubescape`, `kube-score` → `["version"]`, `kubeconform` → `["-v"]`, `naabu` →
     `["-version"]`, `nikto` → `["-Version"]`; every other binary keeps `["--version"]`;
   - `cwd: os.tmpdir()` (neutral, fixes nikto when the current directory holds a `plugins/` tree);
   - env = `childEnv()` from `src/core/run/exec.ts:67-80` (adds `HOME`, which fixes conftest's
     PATH-only panic) plus `SEMGREP_ENABLE_VERSION_CHECK: "0"` (semgrep's `--version` otherwise
     exceeds the probe budget);
   - timeout raised to 5 s (checkov cold start);
   - output = ANSI-stripped (CSI/OSC escapes) combined stdout then stderr, first non-empty trimmed
     line that matches a `major.minor` pair, capped at 120 chars — fixes the banner-first tools
     (httpx, katana, nuclei, wafw00f, wapiti), the stderr printers and the ANSI wrappers
     (njsscan, cdxgen);
   - exit status 0 is still required: the table is the remedy for tools whose flag is not
     `--version`, and requiring success keeps a usage/error banner from being mistaken for a
     version. A tool that prints a version and exits non-zero still falls back to the manifest.
   Already-working tools keep the same first version line, so `doctor` output changes only where a
   tool previously fell back to the manifest or printed a banner/ANSI. `src/e2e/contract.ts:38`
   (and `src/e2e/contract.ts:65`, `src/e2e/contract.ts:107`) normalises binary versions, so the
   e2e goldens are unaffected. `docs/plugins.md:187-188` carries the old 3 s PATH-only sentence
   and is rewritten in Task 6.

2. **ZAP data directory.** `RunContext.exec` (`src/core/plugin.ts:158-162`) has no env override and
   the runner closure (`src/core/run/run-plugin.ts:132-144`) passes the fixed allowlisted `env`
   (`src/core/run/run-plugin.ts:126-131`, used at `src/core/run/run-plugin.ts:139`), so a code
   plugin cannot redirect ZAP. `docker/zap-x.sh:7` already honours `ZAP_DATA_DIR` (the fallback is
   `$HOME/.ZAP-$$`), so the fix is plumbing plus a per-plugin directory:
   - add optional `env?: Record<string, string>` to the exec options in `src/core/plugin.ts:161`,
     `src/core/run/code-plugin.ts:28` and merge it in `src/core/run/run-plugin.ts:139` as
     `{ ...env, ...(execOptions.env ?? {}) }`. `src/core/run/exec.ts:54` already types `env` on
     `ExecOptions`; the merge is not a new privilege because a code plugin runs in-process and
     already reads `process.env`;
   - in `plugins/_lib/zap-scan.ts:26-50` create `path.join(ctx.workDir, "zap-home")`, pass
     `env: { ZAP_DATA_DIR: zapHome }` in the `ctx.exec` call at `plugins/_lib/zap-scan.ts:32-36`,
     and remove the directory in a `finally` after the report check and parse
     (`plugins/_lib/zap-scan.ts:37-49`), so the run leaves only the evidence report. Both ZAP
     plugins reach it through `runZapScan` (`plugins/zap-baseline/index.ts:9-12`,
     `plugins/zap-full/index.ts:9-12`).

3. **Web UI favicon.** `src/web/public/index.html:3-8` has no icon link, `src/web/public/` has no
   favicon, `PUBLIC_FILES` (`src/web/server.ts:34-39`) has no favicon route and `CONTENT_TYPES`
   (`src/web/server.ts:40-44`) has no `.svg` entry, so the browser's request 404s through
   `serveStatic` (`src/web/server.ts:247-258`). Add `src/web/public/favicon.svg` (the five-line
   SVG already used by the docs site at `docs/assets/favicon.svg:1-5`), link it from
   `src/web/public/index.html:7`, register the route and MIME type in `src/web/server.ts`, and
   prove it with a server test beside the CSP assertions at `src/web/server.test.ts:73-79`.

## Open questions

- **Q: do the ZAP scripts zap-baseline.py and zap-full-scan.py have a version flag worth a table entry?**
  In-repo evidence: `AGENTS.md:134` records that zap-baseline is probed with `-h`, not
  `--version`; the container recipe relies on `/zap/zap.sh -version` per
  `docs/openscan-container-plan.md:115` (historical, not edited). The real output of
  `zap-baseline.py --version` is **unverified** here: external directories are denied to this
  session. What would settle it: `zap-baseline.py -h 2>&1 | head -20` on a host with `zaproxy`
  installed (or `docker run --rm ghcr.io/simonmak-ascent/openscan:1.2.0 zap-baseline.py -h`); if
  that prints a version line, add `"zap-baseline.py": ["-h"]` and `"zap-full-scan.py": ["-h"]` to
  the table as a data-only change. The plan does not depend on the answer: both plugins fall back
  to the manifest version exactly as they do today.
- **Q: are the external log measurements correct?** The parent session's evidence lives outside
  this repository (`/home/simonmak/git/worktrees/regal-scan/.openscan/runs/20261229T124525Z-cafafa`,
  `/home/simonmak/.ZAP-108084`, `/home/simonmak/git/openscan/.playwright-mcp`) and every read of
  those paths was refused by the permission system in this session, so those citations are
  **unverified** here. What would settle it, and is Task 0 of the Tasks section: grep the run's
  metadata JSON at /home/simonmak/git/worktrees/regal-scan/.openscan/runs/20261229T124525Z-cafafa/run.json
  for the manifest-version count, list the three `~/.ZAP-*` directories, grep the two console logs
  for the favicon 404. The in-repo half of every claim is verified by the citations in the
  Decision (`src/core/tools.ts:57-67`, `src/core/run/run-plugin.ts:126-144`,
  `src/web/server.ts:34-44`) and stands on its own.
- **Q: should a non-zero exit status still be rejected?** Decided yes (conservative; the argv table
  covers the measured failures), which means a tool that prints its version and exits non-zero
  keeps the manifest fallback. Whether any measured tool behaves that way is **unverified**
  without running the binaries. What would settle it: `node src/cli.ts doctor --json` on the host
  that produced the log, after Task 1, and comparing `versionSource` per tool against the list in
  Task 0.

## File-by-file change list

- `src/core/tools.ts` — replace `probeUncached` (lines 57-67) with the table-driven probe; add
  `VERSION_PROBE_ARGS`, `probeArgs`, `parseProbeVersion`, `probeEnv`; raise `PROBE_TIMEOUT_MS` to
  5 000; import `node:os` and `childEnv` from `./run/exec.ts`; update the header comment (lines
  1-7). Keep `probeVersion`, `VersionProbe`, `resolveToolVersion`, `toolInfoOf`,
  `buildToolInventory` and the memo/stat exports unchanged in signature.
- `src/core/tools.test.ts` — new cases: `parseProbeVersion` (ANSI-wrapped, banner-first,
  stderr-only, empty, no digits, 120-char cap, stdout-before-stderr); `probeArgs` for every table
  entry and the default; `probeEnv` (allowlist, `HOME` passthrough, `SEMGREP_ENABLE_VERSION_CHECK`,
  planted-token drop); a POSIX-only spawn test with a fake `ffuf` executable on a prepended
  `PATH` that exits 2 unless given `-V`, and a second fake that prints a banner on stderr and the
  version on stdout. Keep the existing memo test at `src/core/tools.test.ts:139-151` green.
- `src/core/plugin.ts` — add `env?: Record<string, string>` to the `RunContext.exec` options
  (line 161) with a one-line comment that the map is merged over the allowlisted environment.
- `src/core/run/code-plugin.ts` — mirror `env?` in the `exec` type at lines 25-29 (the forwarding
  spread at lines 88-89 then carries it unchanged).
- `templates/plugin/index.ts` — mirror `env?: Record<string, string>` in the template's own
  `RunContext.exec` options type at lines 39-41 so a generated plugin matches the contract; keep
  the template self-contained (no imports from core).
- `src/core/run/run-plugin.ts` — one in-place expression change at line 139 to merge
  `execOptions.env` over the allowlisted `env`. **Zero added lines**: the file is 398 lines and
  `src/structure/file-size.test.ts:6` caps source files at 400; no new comment line here.
- `src/core/run/run-plugin.test.ts` — one runner test through `runScan` using the fixtures in
  `src/core/run/test-helpers.ts`: a code-plugin fixture whose `run` calls
  `ctx.exec("node", ["-e", …], { env: { ZAP_DATA_DIR: "override-value" } })` and returns a finding
  carrying stdout; the test plants `process.env.OPENSCAN_TEST_TOKEN`, asserts the child prints
  `override-value` and that the unlisted token is not visible to it, then deletes the variable in
  `finally` (same pattern as `src/core/run/exec.test.ts:21-39`). `src/core/run/code-plugin.test.ts`
  stubs `exec` and so cannot detect a missing merge; it is not the place for this test, and
  `src/core/run/exec.test.ts` stays the negative control for the allowlist.
- `plugins/_lib/zap-scan.ts` — compute `zapHome = path.join(ctx.workDir, "zap-home")`, create it,
  pass `env: { ZAP_DATA_DIR: zapHome }` alongside `timeoutMs: 0`, and remove it in a `finally`
  (best-effort, inside `try { fs.rmSync(..., { recursive: true, force: true }) } catch {}` so a
  cleanup failure can never mask a finding or the report error). Update the module comment.
- `plugins/_lib/zap-scan.test.ts` — let `fakeContext` (`plugins/_lib/zap-scan.test.ts:35-56`)
  forward the exec options to its callback; update the exact-options assertion at
  `plugins/_lib/zap-scan.test.ts:156` to expect `timeoutMs: 0` plus the `ZAP_DATA_DIR` entry;
  new tests that the directory exists during exec and holds a written file, that on the success
  path the evidence report is present and 0600 while the directory is gone, and that on the
  no-report error and aborted paths (which produce no report) the directory is gone.
- `plugins/zap-baseline/index.test.ts`, `plugins/zap-full/index.test.ts` — update any assertion
  that compares the exec options object exactly; their fake `exec` now receives an `env` key.
- `src/web/public/favicon.svg` — new file, the five-line SVG from `docs/assets/favicon.svg`.
- `src/web/public/index.html` — add `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`
  beside the stylesheet link at line 7.
- `src/web/server.ts` — add `"/favicon.svg": "favicon.svg"` to `PUBLIC_FILES` (lines 34-39) and
  `".svg": "image/svg+xml"` to `CONTENT_TYPES` (lines 40-44). Two added lines take the file from
  388 to 390, inside the ratchet; no other change.
- `src/web/server.test.ts` — add `/favicon.svg` to the CSP/nosniff loop at lines 73-79 and add a
  test that `GET /favicon.svg` is 200 with `image/svg+xml` and an `<svg` body, and that the UI
  HTML at `/` references the icon.
- `docs/plugins.md` — rewrite the probe contract at lines 187-188 (flag table with `--version`
  default, per-binary overrides, 5 s, neutral cwd, runner allowlist plus the semgrep version-check
  opt-out, combined stderr+stdout, first ANSI-stripped line with a `major.minor` pair, exit 0,
  manifest fallback, absent binary never spawned) and add one clause to the safety model bullet at
  lines 215-216 that a code plugin may pass per-call `env` merged over the allowlist.
- `docs/container.md` — amend the writable-paths bullet at lines 57-58: OpenScan's ZAP plugins now
  point `ZAP_DATA_DIR` at the plugin work directory and remove it after the run; `$HOME/.ZAP-*`
  remains only for a standalone `zap-x.sh` invocation.
- `docs/tools.md` — one sentence in the zap-full section at line 308 noting the per-run ZAP data
  directory under the plugin work directory.
- `docker/zap-x.sh` — comment only (lines 3-5): the directory is removed by OpenScan's ZAP plugins
  via `ZAP_DATA_DIR`; the `$HOME` fallback applies to a standalone invocation. Line 7 unchanged.
- `CHANGELOG.md` — three bullets under `## [Unreleased]` → `### Fixed` (starting at line 9): the
  version probe, the ZAP data directory, and the web UI favicon.
- `AGENTS.md` — one clause in the runner bullet (lines 74-76): a code plugin may pass an `env`
  override to `ctx.exec`, merged over the allowlisted environment. No other AGENTS change.
- `TASKS.md` — a new work package section after `TASKS.md:406` with rows 29.1 to 29.9 (one per
  Task 0 to 8) in the existing four-column style (`#`, task, gate that was run, status) using the
  legend at `TASKS.md:5`, written before the review packet is built.
- `specs/log-audit/plan.md` — this plan (the gate input).

No historical plan under `docs/openscan-*.md` is edited. No implementation file outside this list
is touched.

## Test plan

- **Version probe, pure.** `parseProbeVersion` over fixture strings: ANSI-wrapped version
  (`\u001b[32m1.2.3\u001b[0m`), a banner then the version line, stderr-only output, empty output
  → `undefined`, a line with digits but no `major.minor` → `undefined`, a 200-char line capped at
  120, stdout lines preferred over stderr lines. `probeArgs` for ffuf, kics, kubescape,
  kube-score, kubeconform, naabu, nikto and an unlisted binary (default `--version`). `probeEnv`
  includes `SEMGREP_ENABLE_VERSION_CHECK` set to `0` and `DO_NOT_TRACK` set to `1`, passes `HOME`
  when the process has it, and omits a planted unlisted variable.
- **Version probe, spawned.** A temporary directory prepended to `process.env.PATH` holds a fake
  `ffuf` that exits 2 on any argument except `-V` and prints a version line otherwise; the default
  probe must return that version (this fails if the table is not wired into the spawn, and fails
  if the exit-0 rule is dropped by printing only on the error path). A second fake prints a banner
  line on stderr and the version on stdout, proving the combined search. `it.skipIf(process.platform === "win32")`;
  `clearProbeCache()` in `beforeEach` and `process.env.PATH` restored in `finally`. The existing
  memo test at `src/core/tools.test.ts:139-151` still runs the default probe once against `node`.
- **Runner env override.** In `src/core/run/run-plugin.test.ts`, through `runScan` with the
  `src/core/run/test-helpers.ts` fixtures (`src/core/run/code-plugin.test.ts` stubs `exec` and cannot see a
  missing merge): with `process.env.OPENSCAN_TEST_TOKEN` planted, a code plugin that passes
  `{ env: { ZAP_DATA_DIR: "override-value" } }` sees `override-value` in the child and does not
  see the planted token. Negative control: the same plugin without the override sees neither, and
  `src/core/run/exec.test.ts` keeps the allowlist-drop assertions.
- **ZAP data directory.** In `plugins/_lib/zap-scan.test.ts`: the exec options carry
  `ZAP_DATA_DIR` equal to `path.join(ctx.workDir, "zap-home")`; the directory exists and is
  writable inside the fake exec; after a successful run the directory is absent, the evidence
  report file is present and 0600, and the pre-existing file the fake exec wrote inside `zap-home`
  is gone; after the no-report throw and after the aborted path the directory is absent (no report
  exists on those paths).
- **Web favicon.** In `src/web/server.test.ts`: `GET /favicon.svg` is 200, content type starts
  with `image/svg+xml`, body contains `<svg`, and the response carries the CSP and nosniff
  headers (loop extended at lines 73-79); `GET /` body contains the icon link. The existing 405
  read-only and 403 guard tests are untouched and must stay green.

## Verification commands

- Before the first edit (settles Q2): `grep -c 'versionSource": "manifest"' /home/simonmak/git/worktrees/regal-scan/.openscan/runs/20261229T124525Z-cafafa/run.json`, `ls -d /home/simonmak/.ZAP-108084 /home/simonmak/.ZAP-108655 /home/simonmak/.ZAP-43517`, `grep -c favicon /home/simonmak/git/openscan/.playwright-mcp/console-2026-12-14T13-55-36-059Z.log`. Expected: a non-zero manifest count for the DAST tools, three directories, a non-zero 404 count. Record each read as verified or unavailable and continue unless a measured count contradicts the Decision, in which case stop and re-scope before editing.
- `pnpm exec vitest run src/core/tools.test.ts src/structure/file-size.test.ts` — the probe suite and the ratchet.
- `pnpm exec vitest run src/core/run/run-plugin.test.ts src/core/run/exec.test.ts` — the env override through `runScan` and the unchanged allowlist behaviour.
- `pnpm exec vitest run plugins/_lib/zap-scan.test.ts plugins/zap-baseline plugins/zap-full` — the ZAP data directory and both plugin entries.
- `pnpm exec vitest run src/web/server.test.ts` — favicon route, icon link, CSP and nosniff.
- `pnpm run check:marketing && pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` — docs claims and docs validators after the prose edits.
- `node src/cli.ts doctor --json` in this worktree — expected: `ffuf`, `httpx`, `katana`, `nuclei`, `njsscan`, `kics`, `kubescape`, `kube-score`, `kubeconform`, `conftest`, `nikto`, `naabu`, `cdxgen` (whichever are installed here) now report `versionSource: "binary"` with a clean version string; already-working tools keep the same value. Settles Q3.
- `pnpm typecheck && pnpm --filter owasp-lab test && pnpm test && pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && pnpm run check:marketing && python3 ~/.config/opencode/bin/pre-review.py --base HEAD` — the whole-change gate; the pre-review script must print PASS.
- `python3 ~/.config/opencode/bin/plan-gate.py specs/log-audit/plan.md` — must print PASS.

## Risks and rollback

- **Ratchet pressure on `src/core/run/run-plugin.ts`.** The file is 398 lines and the limit is 400
  (`src/structure/file-size.test.ts:6`). The Task 2 edit is one expression on line 139 with no new
  line; if the executor wants a comment it goes on the same line or in `src/core/plugin.ts` instead.
  `src/web/server.ts` gains two lines (388 → 390). Verified by the ratchet test in every task's
  verify chain.
- **Doctor output drift.** Tools that previously resolved now report the real binary version, so
  the run metadata's `tools[].version` differs in new runs. Existing run stores are not rewritten,
  and the e2e golden normalises binary versions (`src/e2e/contract.ts:38`), so no golden needs
  updating; if `pnpm test:e2e` fails on a version string, regenerate only after confirming the
  diff is a real version, never by loosening the normaliser.
- **False-positive version strings.** Accepting stderr widens what can be parsed; the
  `major.minor` line filter plus the exit-0 requirement keep a usage banner out. A tool that prints
  a version only on failure stays on the manifest fallback, which is today's behaviour for it.
- **Probe environment is wider than before.** `childEnv()` passes `HOME`, `LANG`, `TMPDIR` and any
  operator-set proxy variables to the probe, and the probe now runs in `os.tmpdir()`. The probe
  runs no target data and sets no credentials; the only added override is the semgrep version-check
  opt-out. No secret is read or logged.
- **ZAP cleanup.** The `finally` removes only `<workDir>/zap-home`, a path the plugin itself
  created under the run's work directory; it runs after the report is read and chmodded, and a
  cleanup failure is swallowed so findings are never lost. If a user pointed `ZAP_DATA_DIR` at a
  directory they cared about the plugin now ignores that variable and uses its own directory; the
  container doc and the wrapper comment say so.
- **Favicon.** A served SVG under `default-src 'self'` with `nosniff`; it is a static file with no
  script. The `PUBLIC_FILES` allowlist means only the named file is reachable; path traversal is
  not introduced because the key is exact.
- **Rollback.** All three changes are additive and per-commit separable: revert the change-set
  commit (or the branch) with `git revert`; no data migration, no schema change, no persisted state
  to undo. Reverting `src/web/public/favicon.svg` alone leaves the route returning a read error
  through `serveStatic`, so revert the `src/web/server.ts` lines in the same commit. Reverting the
  ZAP change restores the old `$HOME/.ZAP-*` behaviour; leftover `zap-home` directories under
  `.openscan/runs/<runId>/work/<plugin>/` are ordinary work-directory contents pruned by
  `scan.keepRuns` like any other run directory. No rollback touches the three existing
  `/home/simonmak/.ZAP-*` directories (they are operator data and are not removed by this change).

## Tasks

### Task 0 — Re-verify the external log evidence
Run all three reads from the first bullet of the Verification commands section (the manifest count, the three ZAP directories and the favicon log). Record each read as verified or unavailable and continue unless a measured count contradicts the Decision; if one does, stop and re-scope.
verify: `grep -c 'versionSource": "manifest"' /home/simonmak/git/worktrees/regal-scan/.openscan/runs/20261229T124525Z-cafafa/run.json ; ls -d /home/simonmak/.ZAP-108084 /home/simonmak/.ZAP-108655 /home/simonmak/.ZAP-43517 ; grep -c favicon /home/simonmak/git/openscan/.playwright-mcp/console-2026-12-14T13-55-36-059Z.log`

### Task 1 — Version probe implementation and tests
Test-first in `src/core/tools.test.ts` (pure parse, argv table, env, fake-binary spawn), then rewrite `probeUncached` and add the exports in `src/core/tools.ts` as described in the Decision and file list. Add `os` and `childEnv` imports; do not change the public probe signature. Acceptance: the new cases pass, the memo test at `src/core/tools.test.ts:139-151` passes, `node --version` still resolves.
verify: `pnpm exec vitest run src/core/tools.test.ts`

### Task 2 — Exec env override plumbing
Add `env?` to the exec options in `src/core/plugin.ts`, `src/core/run/code-plugin.ts` and the self-contained template `templates/plugin/index.ts` (lines 39-41), merge it over the allowlisted `env` on `src/core/run/run-plugin.ts:139` with no added lines, and add the runner test in `src/core/run/run-plugin.test.ts` through `runScan` with the `src/core/run/test-helpers.ts` fixtures, proving the override reaches the child while the planted unlisted variable does not. Acceptance: the new test passes, `src/core/run/exec.test.ts` stays green, `pnpm typecheck` covers the template, and the file-size ratchet holds.
verify: `pnpm typecheck && pnpm exec vitest run src/core/run/run-plugin.test.ts src/core/run/exec.test.ts src/structure/file-size.test.ts`

### Task 3 — ZAP data directory
Change `plugins/_lib/zap-scan.ts` to create `<workDir>/zap-home`, pass `ZAP_DATA_DIR`, and remove it in a best-effort `finally`; update `plugins/_lib/zap-scan.test.ts` (including the exact-options assertion at line 156) and any options assertion in `plugins/zap-baseline/index.test.ts` / `plugins/zap-full/index.test.ts`. Acceptance: the directory exists during exec and is gone after success, error and abort; the report exists and is 0600 on the success path only.
verify: `pnpm exec vitest run plugins/_lib/zap-scan.test.ts plugins/zap-baseline plugins/zap-full`

### Task 4 — Web UI favicon
Create `src/web/public/favicon.svg` from `docs/assets/favicon.svg`; link it in `src/web/public/index.html`; add the route and `.svg` MIME type in `src/web/server.ts`; extend `src/web/server.test.ts`. Acceptance: `GET /favicon.svg` is 200 `image/svg+xml`, the UI HTML references it, and every existing server test stays green.
verify: `pnpm exec vitest run src/web/server.test.ts`

### Task 5 — Doctor read-back
Run `node src/cli.ts doctor --json` in this worktree and compare each previously failing tool against Task 0's list. Record the resolved and still-falling-back tools in the task notes; add a table entry only for a measured flag, never a guess.
verify: `node src/cli.ts doctor --json`

### Task 6 — Docs, CHANGELOG, AGENTS and the wrapper comment
Edit `docs/plugins.md`, `docs/container.md`, `docs/tools.md`, `docker/zap-x.sh` (comment only), `CHANGELOG.md` and `AGENTS.md` exactly as the file-by-file list states. Acceptance: marketing claims and the docs validators pass, and no sentence still claims a 3 s PATH-only probe.
verify: `pnpm run check:marketing && pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts`

### Task 7 — Whole-change verification gate
Run the required chain over the final bytes and paste each command's tail into the TASKS rows. Acceptance: typecheck clean, the lab suite passes, root suite green, e2e ok, pack ok, versions ok, marketing ok, the pre-review script prints PASS.
verify: `pnpm typecheck && pnpm --filter owasp-lab test && pnpm test && pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && pnpm run check:marketing && python3 ~/.config/opencode/bin/pre-review.py --base HEAD`

### Task 8 — TASKS.md rows, review gate and plan-state close
Write the TASKS.md rows first: append rows 29.1 to 29.9 (Tasks 0 to 8) in the existing style after `TASKS.md:406` with the legend at `TASKS.md:5`. Rows 29.1 to 29.8 record their task's measured gate output and status; row 29.9 names the pending review gate with status **applied** and asserts no verdict the reviewer has not given. Then build the review packet with `python3 ~/.config/opencode/bin/review-packet.py --base HEAD --file <each changed file>` over every file in the file-by-file list including `TASKS.md`, and dispatch `reviewer` on it (and `security` for the env-merge and schema-adjacent files in `src/core/run/`, since the change alters what environment reaches a child process). Apply any finding and re-run Task 7 and then this task from its first step whenever a byte changes; once `reviewer` returns `REVIEW-VERDICT: ship` nothing is edited again, so the verdict closes row 29.9 without changing the reviewed bytes. Acceptance: the packet's verdict is `REVIEW-VERDICT: ship` and `plan-state` exits 0 with no actionable row.
verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
