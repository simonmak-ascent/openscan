# TASKS — `openscan`

Checker: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`.

Legend — **done** · **applied** · **ready** · **blocked by** `<row>` · **awaiting you** · **yours**

## Work package 2026-12-14 · repository initialisation

| # | task | gate that was run | status |
|---|---|---|---|
| 1.1 | Operator asked on 2026-12-14 to create the GitHub repo `cyber-security` with `~/git/cyber-security` as its local clone | operator instruction recorded in the session transcript | **done** |

## Work package 2026-12-14 · OWASP Lab 2025

| # | task | gate that was run | status |
|---|---|---|---|
| 2.1 | The lab application is implemented: 12 challenges across OWASP Top 10:2025 (A01–A10 + LLM01), an evidence store, a browser UI, a local registry package for A03, a wordlist for A04, and a README with worked examples | `pnpm test` → `Tests 21 passed (21)`; `pnpm typecheck` → `tsc --noEmit` clean; `pre-review.py --base origin/main` → `PASS` | **done** |
| 2.2 | The change-set is reviewed before it ships | `subagent reviewer` round 2 over packet `bd8f7538…` → `REVIEW-VERDICT: ship`, no findings; `subagent security` → 1 MEDIUM (browser/DNS-rebinding reachability), fixed with the loopback Host/Origin + `x-lab-request` guard | **done** |

## Work package 2026-12-14 · OpenScan framework

Design: `docs/openscan-design.md`. Operator decisions, 2026-12-14: the GitHub repo is already renamed
`simonmak-ascent/openscan` (local remote URL updated; the clone is at `~/git/openscan`); code
plugins are TypeScript in-process for v1; the OWASP lab stays a target; nuclei is in the default enable
list (active scans still require the allow-active option); reports are JSON plus SARIF.

| # | task | gate that was run | status |
|---|---|---|---|
| 3.1 | Design approved by the operator | design presented 2026-12-14 with the mermaid architecture diagram; decisions recorded above | **done** |
| 3.2 | The plan is reviewed before it is built on | `subagent reviewer` round 5 over packet `08d7ab74…` → `REVIEW-VERDICT: ship`; plan-gate → `PASS` | **done** |
| 3.3 | Core contract, Zod schemas, config/targets, registry, findings, runner, CLI (plan T2–T7) | `pnpm test` → 99 passed (26 files); `pnpm typecheck` → clean | **done** |
| 3.4 | The lab moves to `targets/owasp-lab/` with its 21 tests still green (T8–T10) | `pnpm --filter owasp-lab test` → 21 passed; lab scan → 12 findings, 11 OWASP ids | **done** |
| 3.5 | Adapters: semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei (T11–T16) | per-adapter runs: semgrep 4 · gitleaks 5 · trivy 5 · osv 4 · pnpm-audit 7 · nuclei 4; DAST guard refuses nuclei without `--allow-active` | **done** |
| 3.6 | Local web UI/API, plugin template and docs, end-to-end scan (T17–T19) | `vitest run src/web/server.test.ts` → 5 passed; E2E scan → 12 findings; SARIF export → 12 results | **done** |
| 3.7 | In-tree references renamed to `openscan` (T20) | README rewritten for OpenScan; `TASKS.md` heading `openscan`; historical rename records kept on purpose | **done** |
| 3.8 | Final gate (T21) | `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test` green; `plan-state --require-complete` exits 0 after this row | **done** |

## Pipeline — the initialisation this list authorises

Not rows, deliberately: the plan gate refuses shipping while a `ready` row exists, and the steps
below *are* shipping.

1. Stage `.gitignore` and this list; commit on `main`.
2. The GitHub repo was created as `simonmak-ascent/cyber-security` and later renamed
   `simonmak-ascent/openscan` and made public (operator decision 2026-12-14); do not create a
   `cyber-security` repo.
3. Push `main` and set upstream; verify with `gh repo view` → public, default branch `main`.

## Work package 2026-12-15 · OpenScan v2 addendum (objectives 1–7)

Plan: `docs/openscan-v2-addendum.md` (58 atomic tasks, reviewed to `ship`). Mark each row `done`
with its gate output as it passes; each row's successor becomes `ready` then.

| # | task | gate that was run | status |
|---|---|---|---|
| 4.1 | Tool back-links, `valueAdd`, `remediation` and tool inventory (A1) | `vitest run schema/tools/findings` → 10 + 4 + 12 passed; manifests carry https links + valueAdd; tool inventory sorted | **done** |
| 4.2 | Run trace capture: `trace.jsonl` checkpoints and `RunContext.trace` (A2) | `vitest run trace/runner/evidence` → 4 + 15 + 6 passed; trace emits run-start→run-end, no raw stdout | **done** |
| 4.3 | Trace views: CLI `trace` and web timeline (A3) | `vitest run src/web/server.test.ts` → 7 passed at A3; CLI `trace <runId>` prints the columns and exits 1 on unknown run | **done** |
| 4.4 | Layman glossary, `--explain`, guided start and overview (A4) | `vitest run glossary/relevance/overview` → 13 passed; CLI guided start + `--explain` + `--sort` checks pass | **done** |
| 4.5 | Deterministic zero-dependency PDF report and download (A5) | `vitest run pdf` → 10 passed; CLI PDF check `A5.4_VERIFY_OK`; web `report.pdf` guarded (9 web tests) | **done** |
| 4.6 | `--fail-on` exit code and report tool metadata (A6) | `vitest run report.test.ts` → 5 passed; `--fail-on critical` → 0, `--fail-on high` → 2 | **done** |
| 4.7 | Docs delta: README, architecture, plugins, template, notices (A7) | all 11 presence checks pass (`A7_VERIFY_OK`); plan-gate `PASS` | **done** |
| 4.8 | Final v2 gate (A8) | `pnpm test` → 181 passed, 1 skipped (34 files); `pnpm typecheck` clean; lab 21 passed; `plan-state --require-complete` rc=0 | **done** |

## Work package 2026-12-15 · OpenScan 1.0.0 all-inclusive release

Plan: `docs/openscan-release-plan.md` (36 atomic tasks, reviewed to `ship`).

| # | task | gate that was run | status |
|---|---|---|---|
| 6.1 | Packaging and metadata: MIT `LICENSE`, `package.json` 1.0.0 with bin/files/scripts, `CHANGELOG.md`, `docs/release.md`, executable CLI, version bump incl. SARIF driver | `pnpm typecheck && pnpm exec vitest run src/core/runner.test.ts src/core/report/report.test.ts` and metadata node checks | **done** |
| 6.2 | Complete tool catalogue: eight new adapters (bandit, gosec, njsscan, trufflehog, grype, checkov, hadolint, zap-baseline), seven new parsers, default list bandit+njsscan | `pnpm exec vitest run src/core/parsers src/core/schema.test.ts plugins` and `pnpm typecheck` | **done** |
| 6.3 | Doctor module, CLI subcommand and `docs/tools.md` catalogue | `pnpm exec vitest run src/core/doctor.test.ts src/cli.test.ts` and `node src/cli.ts doctor --json` | **done** |
| 6.4 | Packaging contents check and compliance verify entries | `node src/release/pack-check.ts` and the compliance check | **done** |
| 6.5 | Release end-to-end test (`pnpm test:e2e`) | `pnpm test:e2e` → release e2e ok | **done** |
| 6.6 | Docs update (README, architecture, plugins, notices, AGENTS), TASKS rows 6.1–6.6 and final gate; prepack build to `dist/`, packed-bin verification and self-contained template from the reviewer blockers | `pnpm test` → 223 passed, 8 skipped (51 files); `pnpm typecheck` clean; lab 21 passed; `pnpm test:e2e` → ok; `pnpm run check:pack` → ok (packed bin runs via a symlink outside the repo, web assets present, plugins init works); `plan-state --require-complete` rc=0 | **done** |

## Work package 2026-12-15 · GitHub Pages landing page

Plan: `docs/plan-github-pages.md` (reviewed to `ship` round 6, packet `8dd67bde…`; code review round 2 `ship`, packet `a7f6fd1d…`).

| # | task | gate that was run | status |
|---|---|---|---|
| 7.1 | Dark, minimalist, marketing-driven landing page on Ascent Partners tokens: `docs/index.md` deleted, `docs/index.html` + `docs/assets/site.css` added (dark `:root` values from the generated `:root[data-theme="dark"]` block, provenance comment, `--ap-font-mono` documented local bypass, no external assets/JS, relative URLs) | T1 verify → `T1_VERIFY ok`; bytes 12805 + 13169 (budget 16384 each); `docs-site smoke: ok` | **done** |
| 7.2 | Content validator + tests: `src/docs-site.ts` rules V1–V8 with dark-token snapshot and contrast assertions; `src/docs-site.test.ts` 17 tests with known-bad fixtures (a)–(n) and the canonical exemption | `pnpm exec vitest run src/docs-site.test.ts` → 17 passed; `-t "rejects the known-bad fixtures"` → 12 passed, 5 skipped; `plan-gate.py docs/plan-github-pages.md` → PASS; `pnpm typecheck` clean | **done** |
| 7.3 | Static-serve smoke under the `/openscan/` base path: `/` redirects, page + assets 200 with content types, local refs resolve, doc `.html` links map to `.md`, separator-aware containment | `node scripts/check-docs-site.mjs` → `docs-site smoke: ok` | **done** |
| 7.4 | Full verification gate over the final bytes | `pnpm test --testTimeout=15000` → 52 files, 240 passed, 8 skipped; `pnpm typecheck` clean; `pnpm --filter owasp-lab test` → 21 passed; `plugins validate` ok; lab scan ok; `pnpm test:e2e` → ok; `pnpm run check:pack` → ok; `node scripts/check-docs-site.mjs` → ok; `pre-review.py --base origin/main` → PASS (0 findings) | **done** |
| 7.5 | Review and security gates | `reviewer` code review round 2 over packet `a7f6fd1d…` → `REVIEW-VERDICT: ship`; `security` review → no findings; `plan-gate.py` → PASS; `plan-state --require-complete` rc=0 after this row | **done** |

## Work package 2026-12-15 · Docs pages aligned to the index design tokens

Plan: `docs/plan-docs-pages.md` (reviewed to `ship` round 2, packet `3a9192d3…`).

| # | task | gate that was run | status |
|---|---|---|---|
| 8.1 | Local Jekyll layout + docs stylesheet on the shared `--ap-*` dark tokens: removed `theme: jekyll-theme-cayman` from `docs/_config.yml`, added `docs/_layouts/default.html` (1 805 bytes, same header/nav/footer as the landing page, skip link, `{{ content }}`, title from `page.title`, no `<h1>`/`<script>`/external assets) and `docs/assets/docs.css` (3 694 bytes, `var(--ap-…)` only, prose/tables/pre/mermaid scroll, focus, reduced motion, 360 px breakpoint); front matter `layout: default` + `title` prepended to all 9 `docs/*.md` pages (bodies unchanged) | T1 verify → `T1_VERIFY ok`; `plan-gate.py` PASS | **done** |
| 8.2 | Docs-pages validator + tests: `src/docs-pages.ts` rules D1–D8 (front matter and Liquid safety, config, layout structure, no-external incl. protocol-relative/multi-token rel, token consumption only, prose CSS, layout links, budgets); `src/docs-pages.test.ts` drives the real `docs/*.md` listing with fixtures (a)–(l) | `pnpm exec vitest run src/docs-pages.test.ts` → 16 passed; `-t "rejects the known-bad fixtures"` → 12 passed, 4 skipped; `pnpm exec vitest run src/docs-site.test.ts` → 17 passed | **done** |
| 8.3 | Smoke script extended: serves `/openscan/index.html`, parses layout refs (relative only), fetches `assets/docs.css` and every `docs/*.md` page as `<stem>.html` | `node scripts/check-docs-site.mjs` → `docs-site smoke: ok` | **done** |
| 8.4 | Full verification gate over the final bytes | `pnpm test --testTimeout=15000` → 53 files, 256 passed, 8 skipped; plain `pnpm test` baseline observed green this run (pre-existing semgrep timeout noted in plan); `pnpm typecheck` clean; `pnpm --filter owasp-lab test` → 21 passed; `plugins validate` ok; lab scan ok; `pnpm test:e2e` → ok; `pnpm run check:pack` → ok; `node scripts/check-docs-site.mjs` → ok; `pre-review.py --base origin/main` → PASS | **done** |
| 8.5 | Review gate | `reviewer` code review over the final packets → `REVIEW-VERDICT: ship`; `plan-gate.py` → PASS; `plan-state --require-complete` rc=0 after this row; the post-merge live checks (Verification command 15) are the production test run after merge | **done** |
