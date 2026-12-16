---
layout: default
title: Repository audit gap fixes and OpenScan 1.0.2
description: Fix plan for the 2026-12-16 repository audit - the zap-full adapter test, continuous integration, and the 1.0.2 release
sitemap: false
---
# Repository audit gap fixes and OpenScan 1.0.2

Depth: **cross-cutting** - the audit spans plugins, delivery automation, release metadata and docs.

Citation convention: `file:line` for repository evidence; `[A]` for the audit evidence gathered by the
dispatching session on 2026-12-16 against the pre-plan tree (`pnpm test` 405 passed, 8 skipped over 63 files;
`pnpm typecheck` clean; 21 lab tests; e2e/pack/versions/plan-state green; pre-review PASS twice; working tree
clean before this page). This page is new and must land with its 18.1 registration in `src/docs-pages.ts` and
`src/docs-pages.test.ts`, or the unexpected stem and the missing fence-map entry fail the docs test.

## Decision

Fix the three real gaps in one work package (18), then cut release 1.0.2 from the resulting tree.

- **GAP A is real.** `plugins/zap-full/` has a manifest (`plugins/zap-full/plugin.json`) and an entry (`plugins/zap-full/index.ts`) but no test, while every
  other adapter directory carries one - `plugins/zap-baseline/index.test.ts:1-57` is the shape.
  `plugins/zap-full/plugin.json:1-25` declares a code plugin with real binaries, so an unvalidated
  manifest or entry path would only surface at scan time. Fixed by task 18.2.
- **GAP B is real.** `.github/` holds only issue templates and a pull-request template; there is no
  workflow, so nothing runs the suite on a push or PR even though the package is published to npm
  and GHCR (`docs/release.md:8-10`, `README.md:212-215`). Fixed by tasks 18.3 (workflow) and 18.4
  (a test pinning its contract). The workflow file is a gated file: task 18.11 runs a security
  review over it.
- **GAP C is real.** The npm registry serves 1.0.1 today (registry.npmjs.org latest metadata,
  fetched 2026-12-16), and the release metadata in the tree still names it, while `main` carries
  Unreleased features in `CHANGELOG.md:7-23` (per-plugin args, zap-full, partial timeout results,
  uncapped nuclei). Users installing the package get bytes older than `main`. Cut 1.0.2 with npm
  and GHCR on the same number: tasks 18.5-18.9 (bump and gates), 18.12-18.13 (operator publishes).
- **GAP D is not a coverage gap - no test added.** `src/core/target.ts` is imported and exercised
  directly by `src/core/config.test.ts:7` (tests at `:78-118`: loopback, the allow-remote refusal,
  the http(s) refusal), and `src/core/report/json.ts` / `src/core/report/sarif.ts` are imported and
  exercised directly by `src/core/report/report.test.ts:6-7` (`buildReport`, `renderJson`,
  `buildSarif`, `sarifLevel`). A same-named file is a naming convention, not coverage; adding
  wrappers would duplicate tests. Recorded as covered.
- **GAP E is out of scope - no `funding` field.** No funding channel is operated, and a placeholder
  URL would be a fabricated claim, exactly what `scripts/check-marketing-claims.mjs` exists to
  prevent. Revisit only when a real channel exists.

Current counts need no edit: 15 tool adapters are stated consistently (`README.md:219`,
`docs/container.md:8`, `AGENTS.md:104`, `docs/tools.md:245`), and the 16-plugin total is already
used where plugins are counted (`scripts/container-smoke.sh:49`).

## Open questions

None. The remaining uncertainty (will the first real CI run be green on a bare runner) is a risk
with a mitigation, not an undecided fork; see Risks and rollback.

## File-by-file change list

| path | change | task |
|---|---|---|
| `docs/openscan-gap-fix-plan.md` | new plan page (this artefact): front matter with `sitemap: false`, the seven sections | 18.1 |
| `src/docs-pages.ts` | add the stem to `EXPECTED_DOC_PAGES` (`:6-27`) and `INTERNAL_SITEMAP_FALSE_PAGES` (`:29-38`) | 18.1 |
| `src/docs-pages.test.ts` | add the stem with 0 mermaid fences to the count map (`:147-168`) | 18.1 |
| `plugins/zap-full/index.test.ts` | new adapter test, same shape as `plugins/zap-baseline/index.test.ts` | 18.2 |
| `.github/workflows/ci.yml` | new CI workflow (push to main, pull requests, manual container job) | 18.3 |
| `src/release/release-scripts.test.ts` | new test pinning the workflow contract | 18.4 |
| `package.json` | `version` 1.0.2 (`:3`) | 18.5 |
| `src/core/runner.ts` | `OPENSCAN_VERSION` 1.0.2 (`:42`) | 18.5 |
| `src/e2e/release.e2e.ts` | SARIF driver assertion (`:102`) and the ok line (`:227`) | 18.5 |
| `src/core/report/report.test.ts` | driver version assertion (`:132`) | 18.5 |
| `Dockerfile` | `ARG VERSION` 1.0.2 (`:150`) | 18.5 |
| `container/versions.json` | openscan `version` and `versionPattern` (`:46`, `:49`) | 18.5 |
| `docs/container.md` | prose and tags (`:8`, `:25-26`, `:149`) and the versions-table row (`:159`) | 18.5, 18.6 |
| `README.md` | container tags (`:223-225`) and the e2e proof line (`:378`) | 18.6 |
| `docs/release.md` | checklist versions, tag command, image tags and rollback example (`:43-45`, `:64`, `:66-67`, `:72-73`, `:87`) | 18.6 |
| `AGENTS.md` | version mentions (`:3`, `:108`); the protected-tag history at `:101` stays | 18.6 |
| `.github/ISSUE_TEMPLATE/bug_report.yml` | version placeholder (`:36`) | 18.6 |
| `docs/examples/lab-report.json` | regenerated at 1.0.2 | 18.6 |
| `docs/examples/lab-report.sarif` | regenerated at 1.0.2 (driver version at `:9`) | 18.6 |
| `docs/examples/lab-report.pdf` | regenerated at 1.0.2 | 18.6 |
| `CHANGELOG.md` | 1.0.2 section; Unreleased emptied | 18.7 |
| `TASKS.md` | new work package 18 with rows 18.1-18.13 | 18.10 |

No dependency changes: `package.json:64-71` keeps the same set, so `pnpm-lock.yaml` is untouched.

## Test plan

New tests:

- **18.2** `plugins/zap-full/index.test.ts`: the manifest parses through `PluginManifestSchema`,
  the code entry exists, a ZAP JSON fixture through the shared `parseZap` yields the expected
  rule/severity/cwe, and an integration test guarded by `binaryAvailable("zap-full-scan.py")`
  runs `zap-full-scan.py -h` and asserts exit 0 with non-empty output (the same `-h` probe as
  `plugins/zap-baseline/index.test.ts:49-57`, because the ZAP scripts have no `--version`).
- **18.4** `src/release/release-scripts.test.ts`: the workflow file exists and carries the frozen
  install, the six gate commands, `workflow_dispatch`, and no `pull_request_target` or `secrets.`
  reference. This is a text contract, not a YAML parser - enough to fail when the workflow is
  deleted or a gate is dropped.

Regression suites (the existing suite stays green):

- `pnpm test` (baseline 405 passed, 8 skipped over 63 files), `pnpm typecheck`, and
  `pnpm --filter owasp-lab test` (21 lab tests).
- `pnpm test:e2e`, `pnpm run check:pack`, `pnpm run check:versions`,
  `node scripts/check-docs-site.mjs`, `pnpm run check:marketing`, and
  `node scripts/generate-example-reports.mjs --check`.
- `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` after row 18.11.

Release proof: `scripts/check-versions.mjs` enforces the same number in `package.json`,
`Dockerfile` and the docs table (`:66-76`, `:117-147`, `:149-158`); the e2e test and the example
reports pin the runtime version; the operator commands prove the published npm version and the
GHCR tag agree.

Not provable locally: the first real CI run (a workflow only proves itself on GitHub) and the
operator publishes. The workflow's own run and the parity command in 18.13 settle them.

## Verification commands

1. Docs registration: `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts && node scripts/check-docs-site.mjs`
2. zap-full adapter: `pnpm exec vitest run plugins/zap-full/index.test.ts`
3. CI workflow contract: `node -e "const fs=require('fs');const t=fs.readFileSync('.github/workflows/ci.yml','utf8');for(const s of ['pnpm install --frozen-lockfile','pnpm typecheck','pnpm test','pnpm --filter owasp-lab test','pnpm test:e2e','pnpm run check:pack','pnpm run check:versions','workflow_dispatch'])if(!t.includes(s)){console.error('missing '+s);process.exit(1)};if(/pull_request_target|secrets\./.test(t)){console.error('unsafe workflow reference');process.exit(1)}"`
4. Workflow test: `pnpm exec vitest run src/release/release-scripts.test.ts`
5. Version sources: `pnpm run check:versions && pnpm exec vitest run src/core/report/report.test.ts && pnpm test:e2e`
6. Prose and examples: `node scripts/generate-example-reports.mjs --check && node -e "const fs=require('fs');const want=[['README.md','openscan:1.0.2'],['README.md','SARIF 1.0.2'],['docs/container.md','OpenScan 1.0.2'],['docs/container.md','openscan:1.0.2'],['docs/release.md','v1.0.2'],['AGENTS.md','OpenScan 1.0.2'],['.github/ISSUE_TEMPLATE/bug_report.yml','1.0.2']];for(const [f,s] of want){const t=fs.readFileSync(f,'utf8');if(!t.includes(s)){console.error(f+' missing '+s);process.exit(1)}};const agents=fs.readFileSync('AGENTS.md','utf8');if((agents.match(/1\.0\.2/g)||[]).length<2){console.error('AGENTS.md has fewer than two 1.0.2 mentions');process.exit(1)}"`
7. Changelog order: `node -e "const t=require('fs').readFileSync('CHANGELOG.md','utf8');const iu=t.indexOf('## [Unreleased]'),i2=t.indexOf('## [1.0.2]'),i1=t.indexOf('## [1.0.1]');if(!(iu>=0&&i2>iu&&i1>i2)){console.error('bad heading order');process.exit(1)};if(t.slice(iu,i2).trim()!=='## [Unreleased]'){console.error('Unreleased is not empty');process.exit(1)};const s=t.slice(i2,i1);for(const w of ['zap-full','timeoutMs','codeTimeoutMs'])if(!s.includes(w)){console.error('1.0.2 misses '+w);process.exit(1)}"`
8. Suite gates: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test`
9. Release gates: `pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && node scripts/check-docs-site.mjs && pnpm run check:marketing && node scripts/generate-example-reports.mjs --check`
10. TASKS rows: `node -e "const t=require('fs').readFileSync('TASKS.md','utf8');const n=(t.match(/^\| 18\./gm)||[]).length;if(n!==13){console.error('rows '+n);process.exit(1)}"`
11. Plan state: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
12. Container tag: `pnpm run check:versions && docker manifest inspect ghcr.io/simonmak-ascent/openscan:1.0.2 >/dev/null`
13. Published parity: `node -e "const {execSync}=require('child_process');const run=(c)=>execSync(c,{encoding:'utf8'}).trim();if(run('npm view @simonmak-ascent/openscan version')!=='1.0.2'){console.error('npm version is not 1.0.2');process.exit(1)};execSync('docker manifest inspect ghcr.io/simonmak-ascent/openscan:1.0.2',{stdio:'ignore'});if(run('gh release view v1.0.2 --json tagName --jq .tagName')!=='v1.0.2'){console.error('release v1.0.2 missing');process.exit(1)}"`

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| The first CI run fails on a bare runner because an adapter integration test is not skip-guarded | integration tests guard on `binaryAvailable` (pattern in `plugins/zap-baseline/index.test.ts:49-57`); fix forward by guarding the test, never by deleting the job | revert the workflow commit - it is not shipped anywhere |
| A pinned action SHA is wrong or a version comment drifts | resolve each SHA at implementation time with `gh api repos/<owner>/<repo>/commits/<tag> --jq .sha` and keep the `# vX.Y.Z` comment beside it | edit the workflow on a normal PR |
| A 1.0.2 occurrence is missed, so npm and GHCR diverge | `pnpm run check:versions` covers package/Dockerfile/docs table; e2e and examples pin the runtime; the verification section greps the prose; 18.13 compares the published pair | one revert of the version-bump commit before publishing; after publishing, cut 1.0.3 |
| npm publish is irreversible | run 18.8-18.9 first; publish only from the reviewed tree | publish a 1.0.3 patch (`docs/release.md:86`) |
| `:latest` is overwritten with a bad image | smoke the image (`pnpm run test:container`) before pushing | re-tag the previous digest as `:latest` and push it (`docs/release.md:71-73`) |
| Operator credentials are unavailable, so 18.12-18.13 stall | the rows are `awaiting you`; `plan-state --require-complete` treats operator rows as non-actionable | none needed - the code work is already complete |
| The new docs page breaks the docs-site smoke | 18.1 is the first task and runs the validator, docs-site test and smoke | delete the page and its three registrations |

## Tasks

Dependency table:

| id | depends on |
|---|---|
| 18.1 | none |
| 18.2 | none |
| 18.3 | none |
| 18.4 | 18.3 |
| 18.5 | 18.1, 18.2, 18.3, 18.4 |
| 18.6 | 18.5 |
| 18.7 | 18.5 |
| 18.8 | 18.6, 18.7 |
| 18.9 | 18.8 |
| 18.10 | 18.9 |
| 18.11 | 18.10 |
| 18.12 | 18.11 |
| 18.13 | 18.12 |

Traceability: GAP A → 18.2 · GAP B → 18.3, 18.4 · GAP C → 18.5-18.9, 18.12, 18.13 · GAP D and
GAP E → the Decision record (no task) · docs/AGENTS/TASKS → 18.1, 18.6, 18.10 · review → 18.11.

**18.1 · Register the plan page in the docs validator.**
depends on: none
files: `docs/openscan-gap-fix-plan.md`, `src/docs-pages.ts`, `src/docs-pages.test.ts`
est: 8 min
acceptance: the page keeps the D1 front matter (`layout: default`, title, description, `sitemap: false`) and the `# ` heading; `openscan-gap-fix-plan` is in `EXPECTED_DOC_PAGES` and `INTERNAL_SITEMAP_FALSE_PAGES` (`src/docs-pages.ts:6-27`, `:29-38`); `src/docs-pages.test.ts:147-168` gains `"openscan-gap-fix-plan": 0` and its mermaid total stays 29; the docs-pages tests, docs-site tests and the smoke pass.
verify: `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts && node scripts/check-docs-site.mjs`

**18.2 · Add the missing zap-full adapter test.**
depends on: none
files: `plugins/zap-full/index.test.ts` (new); it reads `plugins/zap-full/plugin.json` and `plugins/zap-full/index.ts`
est: 10 min
acceptance: mirrors `plugins/zap-baseline/index.test.ts:14-57`: the manifest parses through `PluginManifestSchema`; id `zap-full`, capabilities `["dast"]`, targets `["url"]`, `exclusive` true, kind `code`, the manifest entry resolves to `plugins/zap-full/index.ts`, and `requires.binaries` names the zap-full-scan.py executable and `java` (`plugins/zap-full/plugin.json:10-12`); a ZAP JSON fixture through the shared `parseZap` (`plugins/_lib/zap-scan.ts:13`) yields the expected rule, severity and cwe; an integration test guarded by `binaryAvailable("zap-full-scan.py")` (`src/core/registry.ts:52`) runs `zap-full-scan.py -h` with a timeout and asserts exit 0 and non-empty output; no `any`, no new dependency.
verify: `pnpm exec vitest run plugins/zap-full/index.test.ts`

**18.3 · Add the CI workflow.**
depends on: none
files: `.github/workflows/ci.yml`
est: 15 min
acceptance: triggers cover push to `main`, `pull_request` and `workflow_dispatch`; top-level `permissions: read-all`; a `concurrency` block with `cancel-in-progress: true`; job `test` on `ubuntu-latest` with `actions/checkout`, `pnpm/action-setup` (version 10.30.3, matching `package.json:9`) and `actions/setup-node` (node 24, matching `package.json:47-49`; `cache: pnpm`), every `uses:` pinned to a 40-hex commit with a `# vX.Y.Z` comment, then `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm --filter owasp-lab test`, `pnpm test:e2e`, `pnpm run check:pack`, `pnpm run check:versions`; job `container` runs only for a manual dispatch (`if: github.event_name == 'workflow_dispatch'`, no expression braces) and runs `pnpm run test:container`; no `secrets`, no `pull_request_target`, no write permission.
verify: `node -e "const fs=require('fs');const t=fs.readFileSync('.github/workflows/ci.yml','utf8');for(const s of ['pnpm install --frozen-lockfile','pnpm typecheck','pnpm test','pnpm --filter owasp-lab test','pnpm test:e2e','pnpm run check:pack','pnpm run check:versions','workflow_dispatch'])if(!t.includes(s)){console.error('missing '+s);process.exit(1)};if(/pull_request_target|secrets\./.test(t)){console.error('unsafe workflow reference');process.exit(1)}"`

**18.4 · Pin the CI contract with a test.**
depends on: 18.3
files: `src/release/release-scripts.test.ts`
est: 8 min
acceptance: a new test reads `.github/workflows/ci.yml` and asserts it exists, carries every gate command named in 18.3, mentions `workflow_dispatch`, and contains neither `pull_request_target` nor `secrets.`; the existing two tests (`:7-46`) are unchanged and the file passes.
verify: `node -e "const t=require('fs').readFileSync('src/release/release-scripts.test.ts','utf8');if(!t.includes('ci.yml')){console.error('no CI contract test');process.exit(1)}" && pnpm exec vitest run src/release/release-scripts.test.ts`

**18.5 · Bump the release version in every machine-checked source.**
depends on: 18.1, 18.2, 18.3, 18.4
files: `package.json`, `src/core/runner.ts`, `src/e2e/release.e2e.ts`, `src/core/report/report.test.ts`, `Dockerfile`, `container/versions.json`, `docs/container.md`
est: 12 min
acceptance: 1.0.2 at `package.json:3`, `src/core/runner.ts:42`, `src/e2e/release.e2e.ts:102` and `:227`, `src/core/report/report.test.ts:132`, `Dockerfile:150`, `container/versions.json:46` with `versionPattern` `^1\.0\.2$` at `:49`, and the versions-table row `docs/container.md:159`; no other dependency entry changes.
verify: `pnpm run check:versions && pnpm exec vitest run src/core/report/report.test.ts && pnpm test:e2e && node -e "const fs=require('fs');for(const f of ['src/core/runner.ts','src/e2e/release.e2e.ts','src/core/report/report.test.ts'])if(!fs.readFileSync(f,'utf8').includes('1.0.2')){console.error(f+' not bumped');process.exit(1)}"`

**18.6 · Update the prose, placeholders and example reports.**
depends on: 18.5
files: `README.md`, `docs/container.md`, `docs/release.md`, `AGENTS.md`, `.github/ISSUE_TEMPLATE/bug_report.yml`, `docs/examples/lab-report.json`, `docs/examples/lab-report.sarif`, `docs/examples/lab-report.pdf`
est: 12 min
acceptance: 1.0.2 at `README.md:223-225`, `README.md:378` (the e2e proof line reads `SARIF 1.0.2`), `docs/container.md:8`, `:25-26`, `:149`, `docs/release.md:43-45`, `:64`, `:66-67`, `:72-73`, `:87`, `AGENTS.md:3`, `:108`, and `.github/ISSUE_TEMPLATE/bug_report.yml:36`; `AGENTS.md:101` keeps the historical v1.0.0/v1.0.1 sentence; the three example reports are regenerated with `node scripts/generate-example-reports.mjs` (`docs/examples/lab-report.sarif:9` then matches `package.json:3`) and pass `--check`.
verify: `node scripts/generate-example-reports.mjs --check && node -e "const fs=require('fs');const want=[['README.md','openscan:1.0.2'],['README.md','SARIF 1.0.2'],['docs/container.md','OpenScan 1.0.2'],['docs/container.md','openscan:1.0.2'],['docs/release.md','v1.0.2'],['AGENTS.md','OpenScan 1.0.2'],['.github/ISSUE_TEMPLATE/bug_report.yml','1.0.2']];for(const [f,s] of want){const t=fs.readFileSync(f,'utf8');if(!t.includes(s)){console.error(f+' missing '+s);process.exit(1)}};const agents=fs.readFileSync('AGENTS.md','utf8');if((agents.match(/1\.0\.2/g)||[]).length<2){console.error('AGENTS.md has fewer than two 1.0.2 mentions');process.exit(1)}"`

**18.7 · Record 1.0.2 in the changelog.**
depends on: 18.5
files: `CHANGELOG.md`
est: 6 min
acceptance: `## [Unreleased]` (`:7`) is empty, `## [1.0.2] - 2026-12-16` follows it, and `## [1.0.1]` (`:25`) follows 1.0.2; the entries currently under Unreleased (`:7-23`) move under 1.0.2 with Added/Changed headings kept; the section names zap-full, per-plugin args, partial timeout results, doctor data age, the scope note, `codeTimeoutMs` and the uncapped nuclei run.
verify: `node -e "const t=require('fs').readFileSync('CHANGELOG.md','utf8');const iu=t.indexOf('## [Unreleased]'),i2=t.indexOf('## [1.0.2]'),i1=t.indexOf('## [1.0.1]');if(!(iu>=0&&i2>iu&&i1>i2)){console.error('bad heading order');process.exit(1)};if(t.slice(iu,i2).trim()!=='## [Unreleased]'){console.error('Unreleased is not empty');process.exit(1)};const s=t.slice(i2,i1);for(const w of ['zap-full','timeoutMs','codeTimeoutMs'])if(!s.includes(w)){console.error('1.0.2 misses '+w);process.exit(1)}"`

**18.8 · Run the suite gates.**
depends on: 18.6, 18.7
files: none
est: 10 min
acceptance: `pnpm test` is green with no new failure against the baseline in Decision, `pnpm typecheck` is clean, and `pnpm --filter owasp-lab test` reports 21 passed.
verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test`

**18.9 · Run the release gates.**
depends on: 18.8
files: none
est: 12 min
acceptance: e2e ok (SARIF 1.0.2), pack check ok, versions check ok, docs smoke ok, marketing claims ok, example reports ok.
verify: `pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && node scripts/check-docs-site.mjs && pnpm run check:marketing && node scripts/generate-example-reports.mjs --check`

**18.10 · Append the work-package rows to TASKS.md.**
depends on: 18.9
files: `TASKS.md`
est: 8 min
acceptance: a new `## Work package 2026-12-16 · Repository audit gap fixes and OpenScan 1.0.2` follows row 17.1 (`TASKS.md:214`) and names `docs/openscan-gap-fix-plan.md` as its plan; a 4-column table carries rows 18.1-18.13; every status is a legend word (`ready` or `blocked by <row>` while executing, `awaiting you` for 18.12-18.13); every `blocked by` names an existing row; rows are marked done as their gate passes.
verify: `node -e "const t=require('fs').readFileSync('TASKS.md','utf8');const n=(t.match(/^\| 18\./gm)||[]).length;if(n!==13){console.error('rows '+n);process.exit(1)}"`

**18.11 · Review gate and plan-state close.**
depends on: 18.10
files: none
est: 15 min
acceptance: `reviewer` over the packet (`python3 ~/.config/opencode/bin/review-packet.py --base HEAD --file <each changed file>`) returns `REVIEW-VERDICT: ship`; `security` reviews `.github/workflows/ci.yml` and `package.json` and returns `SECURITY-VERDICT: pass`; findings are applied; `plan-state --require-complete` exits 0 because the only remaining rows are operator-gated.
verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`

**18.12 · Build and push the 1.0.2 container image.** (operator)
depends on: 18.11
files: none - produces `ghcr.io/simonmak-ascent/openscan:1.0.2` and `:latest`
est: operator-run, 20 min build
acceptance: `pnpm run check:versions` and `pnpm run test:container` pass; `docker build -t ghcr.io/simonmak-ascent/openscan:1.0.2 -t ghcr.io/simonmak-ascent/openscan:latest .`; `docker login ghcr.io` with operator credentials, never stored in the repo or transcript; both tags pushed. Status stays `awaiting you` until the operator runs it.
verify: `pnpm run check:versions && docker manifest inspect ghcr.io/simonmak-ascent/openscan:1.0.2 >/dev/null`

**18.13 · Tag, publish npm 1.0.2 and prove parity.** (operator)
depends on: 18.12
files: none - produces git tag `v1.0.2`, a GitHub release and the npm 1.0.2 tarball
est: operator-run, 10 min
acceptance: `git tag -a v1.0.2 -m "OpenScan 1.0.2"` on the release commit and pushed; `gh release create v1.0.2`; `pnpm publish --access public` with `NODE_AUTH_TOKEN` injected from the environment (the env indirection is `AGENTS.md:100`; the publish command is `docs/release.md:46-49`); the npm version and the GHCR tag are the same number; a fresh `pnpm add -g @simonmak-ascent/openscan` then `openscan doctor --json` works (`docs/release.md:50-55`). Rollback: publish a 1.0.3 patch for npm (`docs/release.md:86`), re-point `:latest` to the previous digest (`docs/release.md:71-73`).
verify: `node -e "const {execSync}=require('child_process');const run=(c)=>execSync(c,{encoding:'utf8'}).trim();if(run('npm view @simonmak-ascent/openscan version')!=='1.0.2'){console.error('npm version is not 1.0.2');process.exit(1)};execSync('docker manifest inspect ghcr.io/simonmak-ascent/openscan:1.0.2',{stdio:'ignore'});if(run('gh release view v1.0.2 --json tagName --jq .tagName')!=='v1.0.2'){console.error('release v1.0.2 missing');process.exit(1)}"`
