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
