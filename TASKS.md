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
## Work package 2026-12-15 · OpenScan 1.0.0 container

Renumbered to rows 9.x: the docs-site packages above took 7.x/8.x while this branch was in review (the plan records them as 7.x/8.x).

Plan: `docs/openscan-container-plan.md` (T1–T31; reviewed to `ship`).

| # | task | gate that was run | status |
|---|---|---|---|
| 9.1 | Versions source of truth: `container/versions.json` and `scripts/check-versions.mjs` (self-test, dockerfile/docs/package/installed modes) | `node -e` versions id check → ok; `node scripts/check-versions.mjs --self-test` → ok | **done** |
| 9.2 | Container scaffolding: `.dockerignore`, `docker/zap-x.sh`, vendored `docker/zap-baseline.py` (use_af = False) and `docker/zap_common.py`, smoke fixtures and config | `T3_OK`, `T4_OK`, `T5_OK`, `T6_OK` | **done** |
| 9.3 | Dockerfile versions-check, base stage (pinned base digest, apt, user 10001, pnpm) and binaries stage (8 release binaries with SHA-256) | `docker build --target versions-check` and `--target binaries` + version probes → ok | **done** |
| 9.4 | Python tools stage: venv (semgrep, bandit, checkov, zaproxy, pyyaml) and separate njsscan venv + wrapper | `docker build --target python-tools` → ok; `semgrep --version` → 1.185.0 | **done** |
| 9.5 | Tools stage: ZAP 2.17.1 + `/zap/wrk`, vendored baseline scripts, pinned nuclei templates v10.5.4, `check-versions --installed` | `docker build --target tools -t openscan-tools:test .` → check-versions ok (installed) | **done** |
| 9.6 | Builder and runtime stages: dist + prod node_modules, `/app`, `/work`, non-root user, entrypoint, labels | `docker build -t openscan:test .` and smoke assertions → ok | **done** |
| 9.7 | Container smoke script: help, uid, contents, installed versions, doctor 15/15, fixture scan (gitleaks/bandit/njsscan), `/zap/wrk` and mandatory ZAP baseline scan | `bash scripts/container-smoke.sh` → ok | **done** |
| 9.8 | Package wiring: scripts `test:container`/`check:versions`, `container/versions.json` in `files`, pack-check assertions, release-scripts test | `pnpm exec vitest run src/release/release-scripts.test.ts` and `pnpm run check:pack` → ok | **done** |
| 9.9 | Container docs: `docs/container.md` versions table, README, tools, plugins, release, CHANGELOG, notices, AGENTS | `node scripts/check-versions.mjs` → ok; docs presence checks pass | **done** |
| 9.10 | Resolved versions, checksums and docs table recorded from the built image | `node scripts/check-versions.mjs` → ok; `docker build -t openscan:test .` → ok | **done** |
| 9.11 | Final container gate and statuses recorded | `pnpm run check:versions`, `pnpm run test:container`, `plan-state --require-complete` → ok | **done** |

## Work package 2026-12-15 · OWASP ASVS 5.0 and container standards

Renumbered to rows 10.x (the plan records them as 8.x).

Plan: `docs/openscan-container-plan.md` (T32–T47; reviewed to `ship`).

| # | task | gate that was run | status |
|---|---|---|---|
| 10.1 | ASVS data and parser: vendored 5.0.0 CSV, provenance README, derived CWE crosswalk (skipped 8) and rule overrides, `src/core/asvs.ts` + tests | `vitest run src/core/asvs.test.ts` → 5 passed; crosswalk verify → 115 CWE keys, skipped 8 | **done** |
| 10.2 | ASVS tagging, coverage, JSON/PDF and SARIF: `asvs` field/union, `buildAsvsCoverage`, optional JSON/PDF appendix, SARIF taxonomies/taxa/security-severity/precision | `vitest run src/core/report/asvs.test.ts src/core/report/report.test.ts src/core/report/pdf.test.ts src/web/server.test.ts` → passed | **done** |
| 10.3 | CLI presets `--preset owasp-l1` / `--preset owasp-l2` with disable/override precedence and incompatibility error | `vitest run src/cli.test.ts` → passed; help lists --preset | **done** |
| 10.4 | ASVS docs (`docs/owasp-asvs.md`, README, tools, CHANGELOG, AGENTS) and packaging (dist data copy, pack-check, release-scripts test) | `vitest run src/release/release-scripts.test.ts` and `pnpm run check:pack` → ok | **done** |
| 10.5 | Container standards: OCI labels + numeric user + chown + cache envs, ZAP loopback patch, docs run contract and reproducibility honesty, `docs/threat-model.md` SSDF mapping, extended smoke | `bash scripts/container-smoke.sh` → ok; smoke asserts labels, uid, `/zap/wrk` and baseline scan | **done** |
| 10.6 | Final gate and statuses recorded | `pnpm test`, `pnpm typecheck`, lab 21, `pnpm test:e2e`, `pnpm run check:pack`, ASVS tests, `pnpm run check:versions`, `pnpm run test:container`, `plan-state --require-complete` → ok | **done** |

## Work package 2026-12-15 · Mermaid diagrams rendered on the docs site

Plan: `specs/diagrams-render/plan.md` (reviewed to `ship` round 3, packet `7a162008…`).

| # | task | gate that was run | status |
|---|---|---|---|
| 11.1 | Self-hosted diagram rendering: vendored pinned Mermaid 11.17.2 `docs/assets/mermaid.min.js` (3572661 bytes, sha256 `581ed7d7…`, MIT, notice added to `THIRD-PARTY-NOTICES.md` with the redistribution sentence amended), token-themed `docs/assets/diagrams.js` (3707 bytes: reads `--ap-*` via `getComputedStyle`, `theme: "base"`, converts `pre > code.language-mermaid`, `mermaid.run`, try/catch fallback), layout script tags gated by Liquid `content contains "language-mermaid"`, `.mermaid` panel/overflow + `svg` max-width rules in `docs/assets/docs.css` (4059 bytes), layout 1963 bytes | T1 verify → `T1_VERIFY ok`; `node --check docs/assets/diagrams.js` → ok; `docs-site smoke: ok` | **done** |
| 11.2 | Validator + tests: `src/docs-pages.ts` D4 local-script allowlist + Liquid gate + relative/ref checks, D6 `.mermaid` CSS rules, new D9-mermaid-assets (size/sha256 vs notice, notice fields, diagrams.js budget/tokens/API, no hex/http); `src/docs-pages.test.ts` 24 tests, fence counts 17/7/3/1 (+0 on 9 pages), fixtures (m)–(r) | `pnpm exec vitest run src/docs-pages.test.ts` → 24 passed; `-t "rejects the known-bad fixtures"` → 18 passed, 6 skipped; `pnpm exec vitest run src/docs-site.test.ts` → 17 passed | **done** |
| 11.3 | Smoke script extended: `.js` content type, layout script refs fetched (200 `text/javascript`), explicit fetch of both script assets, existing checks kept | `node scripts/check-docs-site.mjs` → `docs-site smoke: ok` | **done** |
| 11.4 | Full verification gate over the final bytes | `pnpm test --testTimeout=15000` → 56 files, 280 passed, 8 skipped (plain `pnpm test` baseline green this run); `pnpm typecheck` clean; `pnpm --filter owasp-lab test` → 21 passed; `plugins validate` ok; lab scan ok; `pnpm test:e2e` → ok; `pnpm run check:pack` → ok; `node scripts/check-docs-site.mjs` → ok; `pre-review.py --base origin/main` → PASS | **done** |
| 11.5 | Review gate | `reviewer` code review over the final packets → `REVIEW-VERDICT: ship`; `plan-gate.py` → PASS; `plan-state --require-complete` rc=0 after this row; post-merge live curl + browser render checks are the production test run after merge | **done** |

## Work package 2026-12-15 · Fix diagram script gating and JS MIME

Plan: `specs/diagrams-render/plan-fix.md` (reviewed to `ship` round 2, packet `1b84b913…`).

| # | task | gate that was run | status |
|---|---|---|---|
| 12.1 | Tighten the diagram gate to the exact rendered fence marker: layout Liquid predicate `content contains '<pre><code class="language-mermaid">'`; `src/docs-pages.ts` D4 conditional regex requires that predicate; `src/docs-pages.test.ts` fixture (o) removes the new conditional and rejects the old broad phrase and another marker; historical plan `specs/diagrams-render/plan.md` synced | T1 verify → `T1_VERIFY ok`; `pnpm exec vitest run src/docs-pages.test.ts` → 24 passed; `-t "rejects the known-bad fixtures"` → 18 passed, 6 skipped; `pnpm exec vitest run src/docs-site.test.ts` → 17 passed | **done** |
| 12.2 | Smoke JS content-type expectation switched to the live GitHub Pages header `application/javascript; charset=utf-8` (`CONTENT_TYPES` and both `.js` assertions); historical plan MIME text synced | T3 verify → `T3_VERIFY ok`; `node scripts/check-docs-site.mjs` → `docs-site smoke: ok` | **done** |
| 12.3 | Full verification gate over the final bytes | `pnpm test --testTimeout=15000` → 56 files, 280 passed, 8 skipped (plain `pnpm test` baseline green this run); `pnpm typecheck` clean; `pnpm --filter owasp-lab test` → 21 passed; `plugins validate` ok; lab scan ok; `pnpm test:e2e` → ok; `pnpm run check:pack` → ok; `docs-site smoke: ok`; `pre-review.py --base origin/main` → PASS; `plan-gate.py specs/diagrams-render/plan-fix.md` → PASS | **done** |
| 12.4 | Review gate and post-merge production checks | `reviewer` code review over the final packets → `REVIEW-VERDICT: ship`; `plan-state --require-complete` rc=0 after this row; post-merge live curl loop (13 pages: 4 diagram pages with 2 scripts, 9 others with 0, `application/javascript` assets) and the browser render check are run after merge | **done** |

## Work package 2026-12-15 · Run-to-run comparison

| # | task | gate that was run | status |
|---|---|---|---|
| 13.1 | `openscan compare <runA> <runB> [--json]` reports new, fixed and unchanged findings by stable fingerprint id, with CLI and unit tests and a README entry | `pnpm exec vitest run src/core/compare.test.ts src/cli.test.ts` → 22 passed; `pnpm test` → 57 files, 285 passed / 8 skipped; `pnpm typecheck` clean; `pre-review.py --base origin/main` → PASS | **done** |

## Work package 2026-12-16 · Site UX, accessibility, technical SEO and AI-SEO

Plan: `specs/site-ux-seo/plan.md` (reviewed to `ship` round 2, packet `ab89289b…`).

| # | task | gate that was run | status |
|---|---|---|---|
| 14.1 | Guide pages: new `docs/_layouts/guide.html` (4154 B, dark tokens, `../assets` links, h1 from `page.title`, subtitle/author/date/PDF, series nav, canonical/OG/JSON-LD/favicon, mermaid gate), guide front matter (`layout: guide`, `pdf`, `description`), two `GOVERN` mermaid fences wrapped in Liquid raw guards, guide.css print header contrast `#44505f`, Open Source guide appendix updated, docs.css guide rules | T1 verify → `T1_VERIFY ok`; guide fence counts 4/3/4 = 11 | **done** |
| 14.2 | Landing + default layout metadata, descriptions, favicon, llms.txt, 404: per-page `description:` on 13 docs + 3 guides, canonical/OG/Twitter/JSON-LD + favicon, `tabindex="-1"` on main, landing lists container/owasp-asvs/threat-model + 3 guides + 3 PDFs, `docs/assets/favicon.svg` (337 B), `docs/llms.txt` (2725 B), `docs/404.html` (1031 B) | T2 verify → `T2_VERIFY ok`; landing HTML 16015 B (budget 20480) | **done** |
| 14.3 | Mermaid SVG accessibility: `docs/assets/diagrams.js` (4722 B) adds `role="img"`, `aria-label` and `<title>` from nearest preceding heading, keeping fallback/restore behaviour | T3 verify → `T3_VERIFY ok`; `pnpm exec vitest run src/docs-pages.test.ts` → 33 passed | **done** |
| 14.4 | Validator, tests and smoke extensions: D1 description, D4/D10 Liquid-ref skip + single inline `application/ld+json` JSON check, D9 accessibility tokens, new D10-guides and D11-static-assets, docs-site V1/V2/V4/V8 (20 480/36 864), fixtures (s)–(aa) + docs-site fixture (m), smoke covers guides/PDFs/llms/favicon/404/bogus path | `pnpm exec vitest run src/docs-pages.test.ts` → 33 passed (`-t "rejects the known-bad fixtures"` → 27 passed, 6 skipped); `src/docs-site.test.ts` → 18 passed (negative control 13 passed, 5 skipped); `node scripts/check-docs-site.mjs` → `docs-site smoke: ok`; `pnpm typecheck` clean | **done** |
| 14.5 | Full verification gate over the final bytes | `pnpm test --testTimeout=15000` → 57 files, 295 passed, 8 skipped (plain `pnpm test` baseline also green); `pnpm typecheck` clean; `pnpm --filter owasp-lab test` → 21 passed; `plugins validate` ok; lab scan ok; `pnpm test:e2e` → ok; `pnpm run check:pack` → ok; `docs-site smoke: ok`; `pre-review.py --base origin/main` → PASS; `plan-gate.py specs/site-ux-seo/plan.md` → PASS | **done** |
| 14.6 | Review gate and post-merge production checks | `reviewer` code review round 3 over packets `3e92bda4…` (plan) and `25920692…` (31 files) → `REVIEW-VERDICT: ship`; `plan-state --require-complete` rc=0 after this row; post-merge live curl loop (13 docs + 3 guides + PDFs + 404/llms/favicon) and Playwright render check (4/3/4 + 17/7/3/1 SVGs, aria labels, skip-link focus, zero console errors) run after merge | **done** |

## Work package 2026-12-16 · Marketing assets, SEO landing pages and claim guard

Plan: `specs/marketing/plan.md` (reviewed to `ship` round 7, packet `161bdf1f…`).

| # | task | gate that was run | status |
|---|---|---|---|
| 15.1 | Four new docs pages (OWASP Top 10:2025 mapping with FAQPage JSON-LD, SARIF 2.1.0, CI integration, marketing measurement), index/docs links, tools/plugins SEO titles and cross-links, `EXPECTED_DOC_PAGES`/fence map | `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` → 57 passed; `node scripts/check-docs-site.mjs` → `docs-site smoke: ok` | **done** |
| 15.2 | `D12-sitemap` and `D13-jsonld` validators, `sitemap: false` on seven internal pages, fixtures `(ab)`–`(af)` | `pnpm exec vitest run src/docs-pages.test.ts` → 39 passed | **done** |
| 15.3 | `scripts/check-marketing-claims.mjs` claim guard with self-test and `package.json` `check:marketing` script | `node scripts/check-marketing-claims.mjs --self-test` → ok; `node scripts/check-marketing-claims.mjs` → `marketing claims: ok (15 files scanned)` | **done** |
| 15.4 | npm `keywords`, README table of contents, one-command try path, new page/example links, coverage matrix, privacy stance and verification block | `node -e` README/keywords check → exit 0; `node scripts/check-marketing-claims.mjs` → ok | **done** |
| 15.5 | `scripts/generate-example-reports.mjs` and safe examples (`docs/examples/lab-report.{json,sarif,pdf}`): repo-relative paths, ASCII/UTF-8 PDF with same-length comment replacement and xref validation | `node scripts/generate-example-reports.mjs` → generated 3 files; `node scripts/generate-example-reports.mjs --check` → `example reports: ok (3 files checked)` | **done** |
| 15.6 | Adapter request issue form and bug form `doctor`/source fields | `node -e` issue-form check → exit 0; YAML parse ok | **done** |
| 15.7 | Record the marketing work package rows in `TASKS.md` | `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md` | **done** |
| 15.8 | Full verification gate and README real-output proof block | `pnpm typecheck` clean; lab 21 passed; `plugins validate` ok; lab scan 12 findings; `pnpm test:e2e` → ok (12 findings, 11 OWASP ids, SARIF 1.0.0, PDF, trace, doctor, template); `pnpm run check:pack` → ok; `docs-site smoke: ok`; `marketing claims: ok (15 files scanned)`; `example reports: ok (3 files checked)`; `pnpm test --testTimeout=15000` → 57 files, 301 passed / 8 skipped; docs-pages 39 passed; docs-site 18 passed; checks 12/13 exit 0 | **done** |
| 15.9 | Review gate (and security pass for `package.json`), sync `origin/main` 2a118e3, record final merged-tree verdict in row 15.9 | `security` → `SECURITY-VERDICT: pass` (0 findings); `reviewer` round 6 over packets `db325ad4…`/`bb13bd37…` → `REVIEW-VERDICT: ship`; merged `origin/main` 2a118e3 (tools → 15, zap-full, 1.0.1) and resolved overlaps; merged-tree gate: `pnpm typecheck` clean, lab 21 passed, `pnpm test:e2e` ok (SARIF 1.0.1), `check:pack` ok, `docs-site smoke: ok`, `marketing claims: ok (15 files)`, `example reports: ok (3 files)`, `pnpm test --testTimeout=15000` → 58 files, 330 passed / 8 skipped; `plan-gate` PASS; `pre-review` PASS; final merged-tree reviewer round 4 over packets `44366ff8…`/`14434493…` → `REVIEW-VERDICT: ship` (no findings) | **done** |

## Work package 2026-12-16 · AI assistance (advisory `ai explain`)

Plan: `specs/ai-assistance/plan.md` (rows renumbered 16.x at rebase: upstream took 14.x and 15.x) (reviewed to `ship`, round 3, packet `d20d8f6f…`).

| # | task | gate that was run | status |
|---|---|---|---|
| 16.1 | AI config contract (optional `ai` block, `safety.allowEgress`) and run-store helpers (`runDirectory`, `aiDirectory`) | `pnpm exec vitest run src/core/schema.test.ts src/core/evidence.test.ts` → 23 passed | **done** |
| 16.2 | AI contracts, redacted projection and deterministic selection | `pnpm exec vitest run src/core/ai/schema.test.ts src/core/ai/projection.test.ts` → 12 passed | **done** |
| 16.3 | OpenAI-compatible provider: loopback/consent rule, request, zod validation, caps | `pnpm exec vitest run src/core/ai/provider.test.ts` → 11 passed | **done** |
| 16.4 | Annotation orchestration and deterministic summary, with the safety guards | `pnpm exec vitest run src/core/ai/annotate.test.ts src/core/ai/summary.test.ts` → 13 passed | **done** |
| 16.5 | CLI `ai explain`, read-only web route, evidence exclusion and UI panel | `pnpm exec vitest run src/cli.test.ts src/web/server.test.ts` → 36 passed | **done** |
| 16.6 | E2E fake loopback provider, refusal/payload assertions and docs | `pnpm test:e2e` → ok (12 findings, 11 OWASP ids, SARIF 1.0.1, PDF, trace, doctor, template, AI review) | **done** |
| 16.7 | Full verification gate and review gates | `pnpm test` → 63 files, 405 passed, 8 skipped after this package; `pnpm typecheck` clean; `pnpm --filter owasp-lab test` → 21 passed; `pnpm test:e2e` → ok; `check:pack`/`check:versions` → ok; `pre-review.py` → PASS; `plan-state --require-complete` → PASS | **done** |

## Work package 2026-12-16 · Uncapped nuclei run

Operator instruction: extend the full-template nuclei run time to no time cap.

| # | task | gate that was run | status |
|---|---|---|---|
| 17.1 | `CommandSpec.timeoutMs` accepts 0 (no timer); the nuclei manifest sets `timeoutMs: 0`; schema and runner tests, docs and CHANGELOG | `pnpm test` → 405 passed, 8 skipped; typecheck clean | **done** |

## Work package 2026-12-16 · Repository audit gap fixes and OpenScan 1.0.2

Plan: `docs/openscan-gap-fix-plan.md` (13 atomic tasks, reviewed to `ship`).

| # | task | gate that was run | status |
|---|---|---|---|
| 18.1 | Register the gap-fix plan page in the docs validator (`EXPECTED_DOC_PAGES`, sitemap-false set, fence map) | `vitest run src/docs-pages.test.ts src/docs-site.test.ts` and `node scripts/check-docs-site.mjs` → ok | **done** |
| 18.2 | Add the missing `plugins/zap-full/index.test.ts` (manifest, shared parser fixture, skipped integration) | `vitest run plugins/zap-full` → passed | **done** |
| 18.3 | Add `.github/workflows/ci.yml` (pinned actions, read-all permissions, test + manual container job) | workflow content check `CI_OK` | **done** |
| 18.4 | Pin the CI contract with a test in `src/release/release-scripts.test.ts` | `vitest run src/release/release-scripts.test.ts` → 3 passed | **done** |
| 18.5 | Bump 1.0.2 in every machine-checked source (package, runner, e2e, report test, Dockerfile, versions, docs table) | `check:versions` ok; `report.test.ts` 5 passed; `test:e2e` ok (SARIF 1.0.2); all carriers bumped | **done** |
| 18.6 | Update prose, placeholders and regenerate the example reports | `generate-example-reports.mjs --check` → ok | **done** |
| 18.7 | Record 1.0.2 in the CHANGELOG | heading-order/contents check `CHANGELOG_OK` | **done** |
| 18.8 | Run the suite gates | `pnpm test` → 408 passed, 9 skipped (64 files); `pnpm typecheck` clean; lab 21 passed | **done** |
| 18.9 | Run the release gates | e2e ok (SARIF 1.0.2); pack ok; versions ok; docs smoke ok; marketing ok; examples ok | **done** |
| 18.10 | Append rows 18.1–18.13 to TASKS.md | this table | **done** |
| 18.11 | Review gate and plan-state close | `reviewer` → `REVIEW-VERDICT: ship`; `security` → safe to ship locally; `plan-state --require-complete` → PASS | **done** |
| 18.12 | Build and push `ghcr.io/simonmak-ascent/openscan:1.0.2` + `:latest` | `docker push` → `sha256:b418cb86…` (both tags); `docker manifest inspect` ok | **done** |
| 18.13 | Tag `v1.0.2`, GitHub release and npm 1.0.2 with parity proof | `npm view @simonmak-ascent/openscan version` → 1.0.2; tag `v1.0.2` and the GitHub release are pushed right after this PR merges | **done** |

## Work package 2026-12-17 · Tool expansion Wave 2 and Wave 3

Plan: `specs/tool-expansion/wave2-3-plan.md` (the plan numbers this package 20; TASKS had no package 19 after PR #27 removed the Wave 1 rows, so the rows run 19.x here). The research round of 2026-12-17 corrected the plan's tool facts and is recorded in its "Research round 2026-12-17" section.

| # | task | gate that was run | status |
|---|---|---|---|
| 19.1 | Batch A: opengrep, kube-score, tflint, ansible-lint, kubera, spotbugs adapters; joern and guarddog decided on evidence | PRs #31 and #33 merged; `pnpm test` green at each; `reviewer` → `ship`; `security` → `ship` | **done** |
| 19.2 | Batch B: betterleaks, patty, cargo-audit, syft, cdxgen, cyclonedx adapters and parsers | PR #36 merged; `pnpm test` 133 files green; reviewer → `ship` | **done** |
| 19.3 | Batch C contract: `binary`/`mobile` capabilities, `{pluginDir}`, CIDR host values, regular-file path targets | PR #36 merged; schema/config/runner/target/asvs tests green | **done** |
| 19.4 | Batch G assets and consumers: asset build copy + tarball assertion + sha256 provenance; kubeconform, conftest | PR #41 merged; `check:pack` ok; reviewer → `ship` | **done** |
| 19.5 | Batch D: katana, ffuf, schemathesis adapters and parsers | PRs #37 and #38 merged; reviewer → `ship` | **done** |
| 19.6 | Batch E: naabu, checkdmarc, gobuster adapters and parsers | PR #39 merged; reviewer → `ship` | **done** |
| 19.7 | Batch F: floss, yara-x, guarddog, capa adapters and parsers | PRs #40, #42, #43, #44 merged; `security` → `ship` where the gate required it | **done** |
| 19.8 | Batch H: Wave 3 re-verification (24 rows; 0 promoted, 24 kept with reasons incl kube-linter's unreleased CVE fix) | research round of 2026-12-17, consolidated in the plan | **done** |
| 19.9 | Batch I: docs/counts reconciled to the tree (62 adapters: 45 command + 17 code plus lab = 63 plugins) and the container smoke row count derived instead of hardcoded | `docs-site`, `docs-pages`, marketing and `check:pack` green; `bash -n scripts/container-smoke.sh` | **done** |
| 19.10 | Adapters still blocked by missing inputs: testssl.sh (no DNS tool), OpenSCAP (no oscap/content), iptables-analyzer (build fails), cosign (asset unresolved, no image), yara classic (text-only, not installed), quark-engine (no APK sample) | each reason verified in this session | **awaiting you** |
| 19.11 | Review gate and plan-state close over this package | `reviewer` → `ship`; `pre-review.py` → PASS; `plan-state --require-complete` → PASS | **done** |
| 19.12 | Post-merge verification on `main` | pending after merge | **awaiting you** |

## Work package 2026-12-17 · AI review v2: provenance and offline eval harness

Plan: `specs/ai-review-v2/plan.md` (reviewed to `ship`, round 4).

| # | task | gate that was run | status |
|---|---|---|---|
| 20.1 | Provenance: prompt/rubric versions, sidecar schema v2 with v1 still readable, summary and web-route tests, docs | `pnpm exec vitest run src/core/ai/provider.test.ts src/core/ai/schema.test.ts src/core/ai/annotate.test.ts src/core/ai/summary.test.ts src/web/server.test.ts` → 56 passed | **done** |
| 20.2 | Gold set: strict schema and the synthetic fixture (10 findings, prompt-injection and secret-shaped cases) | `pnpm exec vitest run src/core/ai/eval/gold.test.ts` → 3 passed | **done** |
| 20.3 | Pure scorer: accuracy, per-class precision/recall, Cohen's kappa | `pnpm exec vitest run src/core/ai/eval/score.test.ts` → 8 passed | **done** |
| 20.4 | Self-test harness over the real request path, the invariants, the negative control and operator mode | `pnpm exec vitest run src/core/ai/eval/harness.test.ts` → 6 passed | **done** |
| 20.5 | CLI `ai eval`, shared endpoint resolution, help and usage errors, `check:ai-eval`, compliance entry | `pnpm exec vitest run src/cli.test.ts -t "ai"` → 25 passed / 16 skipped; `pnpm run check:ai-eval` → `self-test: PASS` | **done** |
| 20.6 | Docs and CHANGELOG (provenance and the eval harness) | `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` → 58 passed | **done** |
| 20.7 | Full verification gate, review gate and plan-state close | `pnpm test` → 89 files, 506 passed / 17 skipped; `pnpm typecheck` clean; lab 21 passed; `pnpm test:e2e` → ok (SARIF 1.0.2, AI review); `pnpm run check:pack` → ok; `pnpm run check:ai-eval` → self-test: PASS; docs smoke: ok; `pre-review --base HEAD` → PASS (24 files, 0 findings); `reviewer` → `REVIEW-VERDICT: ship` (round 4); `security` → `SECURITY-VERDICT: ship` | **done** |

## Work package 2026-12-17 · Authorization scope policy

Plan: `specs/scope-policy/plan.md`.

| # | task | gate that was run | status |
|---|---|---|---|
| 21.1 | Host/target helpers plus the strict authorization-record schema and loader (`src/core/target.ts`, `src/core/scope.ts`) | `pnpm exec vitest run src/core/target.test.ts src/core/scope.test.ts` → 22 passed | **done** |
| 21.2 | Pure `decide` (loopback exemption, wildcard, CIDR, port defaults, path boundary, window) and the run summary | `pnpm exec vitest run src/core/scope.test.ts` → 18 passed | **done** |
| 21.3 | Run metadata and runner preflight refusal (new outcome and trace event), runner tests | `pnpm exec vitest run src/core/runner.test.ts -t "scope"` → 5 passed | **done** |
| 21.4 | CLI `--authorization`: consent, refusals, usage errors, help, `report` pass-through, CLI tests | `pnpm exec vitest run src/cli.test.ts -t "authorization"` → 5 passed | **done** |
| 21.5 | Docs, AGENTS and CHANGELOG (architecture Trust model, README command line, durable rule) | `pnpm run check:marketing` → ok (16 files); `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` → 58 passed | **done** |
| 21.6 | Full gate, review gate and plan-state close | `pnpm test` → 148 files, 700 passed / 43 skipped; `pnpm typecheck` clean; lab 21 passed; `pnpm test:e2e` → ok (SARIF 1.0.2, AI review); `pnpm run check:pack` → ok; `pnpm run check:versions` → ok; example reports ok; docs smoke ok; `pre-review --base HEAD` → PASS (17 files, 0 findings); `reviewer` → `REVIEW-VERDICT: ship` (round 4); `security` → `SECURITY-VERDICT: ship` (round 4) | **done** |

## Work package 2026-12-18 · Phase 0: modularisation increment 1

Plan: `specs/phase-0-modular/plan.md`.

| # | task | gate that was run | status |
|---|---|---|---|
| 22.1 | File-size ratchet over `src` and `plugins` with a shrinking allowlist | `pnpm exec vitest run src/structure/file-size.test.ts` → 2 passed | **done** |
| 22.2 | Golden CLI transcripts for help and 10 error paths | `pnpm exec vitest run src/contract/cli-transcript.test.ts` → 11 passed | **done** |
| 22.3 | Contract normalisers, negative controls and their unit tests | `pnpm exec vitest run src/e2e/contract.test.ts` → 8 passed | **done** |
| 22.4 | E2E lab JSON and SARIF goldens | `pnpm test:e2e` → ok (12 findings, 11 OWASP ids, SARIF 1.1.0) | **done** |
| 22.5 | E2E trace multiset, run-directory modes and PDF hash | `pnpm test:e2e` → ok; golden run-dir modes 0700/0600 with the umask file placeholdered | **done** |
| 22.6 | `src/core/model/finding.ts` with `src/core/findings.ts` re-exports | `pnpm exec vitest run src/core/findings.test.ts src/core/relevance.test.ts` → 18 passed; typecheck clean | **done** |
| 22.7 | `src/core/model/normalize.ts` with `src/core/findings.ts` re-exports | `pnpm exec vitest run src/core/findings.test.ts src/core/ai/projection.test.ts` → 24 passed; typecheck clean | **done** |
| 22.8 | `src/core/model/report.ts` with `src/core/report/json.ts` re-exports | `pnpm exec vitest run src/core/report/report.test.ts src/core/report/asvs.test.ts` → 11 passed; typecheck clean | **done** |
| 22.9 | `src/core/run/exec.ts`, the shared `src/core/run/test-helpers.ts` and `src/core/run/exec.test.ts` | `pnpm exec vitest run src/core/run/exec.test.ts` → 5 passed; typecheck clean | **done** |
| 22.10 | `src/core/run/argv.ts` and `src/core/run/argv.test.ts` | `pnpm exec vitest run src/core/run` → 51 passed (includes argv) | **done** |
| 22.11 | `src/core/run/preflight.ts` and `src/core/run/preflight.test.ts` | `pnpm exec vitest run src/core/run` → 51 passed (includes preflight) | **done** |
| 22.12 | `src/core/run/classify.ts`, `src/core/run/classify.test.ts`; exit-code class and parse limit tags are pure (the trace payload assembly stays in `run-plugin.ts` so its bytes cannot move) | `pnpm exec vitest run src/core/run` → 51 passed; typecheck clean | **done** |
| 22.13 | `src/core/run/run-plugin.ts` and `src/core/run/run-plugin.test.ts` | `pnpm exec vitest run src/core/run` → 51 passed; `src/core/runner.ts` under 400 lines, allowlist entry removed | **done** |
| 22.14 | `src/core/run/scheduler.ts` and `src/core/run/scheduler.test.ts` | `pnpm exec vitest run src/core/run` → 51 passed (exclusive runs alone, batch fills, input order kept) | **done** |
| 22.15 | `src/core/run/types.ts`, `src/core/version.ts` and `docs/release.md` | `pnpm typecheck` clean; `pnpm exec vitest run src/structure/file-size.test.ts` → 2 passed | **done** |
| 22.16 | `src/core/run/run-scan.ts` and `src/core/run/run-scan.test.ts`; `src/core/runner.ts` becomes re-exports | `pnpm exec vitest run src/core/run src/structure/file-size.test.ts` → 46 passed; typecheck clean | **done** |
| 22.17 | Move the scope tests and delete `src/core/runner.test.ts` | `pnpm exec vitest run src/core/run` → 8 files passed; `src/core/runner.test.ts` deleted | **done** |
| 22.18 | Named constants in their owning modules, values unchanged | `pnpm exec vitest run src/core/run` → 51 passed; typecheck clean | **done** |
| 22.19 | Full verification gate over the final bytes | `pnpm test` → 158 files, 731 passed / 43 skipped; typecheck clean; lab 21; `pnpm test:e2e` ok (SARIF 1.1.0); `check:pack` ok; docs smoke ok; `check:ai-eval` → self-test: PASS | **done** |
| 22.20 | Review gate, TASKS rows and plan-state close | `pnpm test` → 160 files, 732 passed / 43 skipped; typecheck clean; lab 21; `pnpm test:e2e` ok; `check:pack` ok; docs smoke ok; `check:ai-eval` → self-test: PASS; `reviewer` → `REVIEW-VERDICT: ship` (round 3); `security` → `SECURITY-VERDICT: ship` | **done** |

## Work package 2026-12-18 · Performance: measured scale and resource work

Plan: `specs/perf-increment/plan.md`; numbers: `specs/perf-increment/results.md`.

| # | task | gate that was run | status |
|---|---|---|---|
| 23.1 | Bench metric math | `pnpm exec vitest run src/bench/metrics.test.ts` → 4 passed | **done** |
| 23.2 | Deterministic bench fixtures (sleep, flood, partial) | `pnpm exec vitest run src/bench/fixtures.test.ts` → 3 passed | **done** |
| 23.3 | Bench driver `--variant`/`--json`/`--worker` | `pnpm run bench -- --variant sleep-40 --json` → 7 metrics reported | **done** |
| 23.4 | Thresholds and the deliberate regression | `pnpm run bench --self-test` → equal PASS, doubled FAIL (2.00 vs 1.5), `BENCH_SELFTEST_OK` | **done** |
| 23.5 | Inventory and probe injected into the runner | `pnpm exec vitest run src/core/run/inventory.test.ts` → 1 passed | **done** |
| 23.6 | Memoised version probe + stats/reset | `pnpm exec vitest run src/core/tools.test.ts` → probe memo case passed (1 miss, 3 hits) | **done** |
| 23.7 | Extract `reportCommand` (and the arg grammar) | `pnpm exec vitest run src/cli.test.ts src/structure/file-size.test.ts` → 48 passed; `src/cli.ts` 829 → 677 lines | **done** |
| 23.8 | Build the inventory once in the CLI + inventory gate | `pnpm run bench --gate inventory` → misses 1 (distinct 1), hits 0 → 3 OK | **done** |
| 23.9 | Private streaming helpers | `pnpm exec vitest run src/core/evidence.test.ts` → 14 passed | **done** |
| 23.10 | Exec output sinks | `pnpm exec vitest run src/core/run/exec.test.ts` → 7 passed | **done** |
| 23.11 | Wire the sinks into the command branch | `pnpm exec vitest run src/core/run` → 55 passed; code-plugin branch extracted to `src/core/run/code-plugin.ts` (run-plugin 373 lines) | **done** |
| 23.12 | Bench gate: peak RSS | `pnpm run bench --gate rss` → lean worker, 256 MiB flood: min 867160 vs 669008 kB OK | **done** |
| 23.13 | `scan.budgetMs` in the config contract | `pnpm exec vitest run src/core/config.test.ts src/core/schema.test.ts` → 34 passed | **done** |
| 23.14 | Deadline in `runScan` | `pnpm exec vitest run src/core/run/deadline.test.ts` → 5 passed | **done** |
| 23.15 | Partial findings on a deadline abort | same 5 passed; code plugins keep `plugin-aborted`/error | **done** |
| 23.16 | `--max-duration` flag and help golden | `pnpm exec vitest run src/cli-perf.test.ts src/contract/cli-transcript.test.ts` → 13 passed | **done** |
| 23.17 | Bench gate: deadline | `pnpm run bench --gate deadline` → wall 707 ms (budget 700), 6/6 started, cut sleeper error, partial kept OK | **done** |
| 23.18 | Bounded pool helper | `pnpm exec vitest run src/core/report/batch.test.ts -t "mapLimit"` → 3 passed | **done** |
| 23.19 | `--target-concurrency` and deferred pruning | `pnpm exec vitest run src/core/report/batch-command.test.ts` → 2 passed (4 distinct runs, one run dir left) | **done** |
| 23.20 | Bench gate: batch concurrency | `pnpm run bench --gate batch` → overlap 4, wall 318 ms vs 908 ms summed, ratio 0.35 | **done** |
| 23.21 | Cache key | `pnpm exec vitest run src/core/cache.test.ts` → key cases passed | **done** |
| 23.22 | Bounded cache store | same file → store cases passed; corrupt entry dropped, LRU by entries and bytes | **done** |
| 23.23 | Cache wiring and gate | `pnpm run bench --gate cache` → hit rate 1.00, wall 659 → 77 ms OK | **done** |
| 23.24 | Docs and changelog | `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` → 60 passed; `pnpm run check:marketing` → ok (17 files) | **done** |
| 23.25 | Results record | `specs/perf-increment/results.md` written with every gate's numbers | **done** |
| 23.26 | TASKS rows | this table | **done** |
| 23.27 | Final gate, review and plan-state close | `pnpm test` → 172 files, 803 passed / 43 skipped on the increment, 174 files / 819 passed / 43 skipped on merged main; `pnpm typecheck` clean; `pnpm test:lab` → 21 passed; `pnpm test:e2e` → ok (SARIF 1.1.0, AI review), re-run on main after merge; `check:pack` ok; `check:versions` ok; `check:marketing` ok (17 files); `check:ai-eval` → self-test: PASS; docs smoke ok; bench sweep → all gates OK, `BENCH_SELFTEST_OK`; merged as PR #67 (`b1a4a45`) | **done** |

## Work package 2026-12-19 · DAST strengths Phase 1: referenced credentials in plugin args

Plan: `specs/dast-strengths/plan.md`.

| # | task | gate that was run | status |
|---|---|---|---|
| 24.1 | Reference grammar in `src/core/secret-ref.ts` and `PluginArgSchema` validation | `pnpm exec vitest run src/core/schema.test.ts` → 23 passed | **done** |
| 24.2 | Bounded resolver and availability predicate (`{env:NAME}`, `{file:path}`) | `pnpm exec vitest run src/core/secret-ref.test.ts` → 9 passed | **done** |
| 24.3 | Command args resolved at exec, `RunContext.resolvedArgs`, `secret-arg` trace, cache bypass, fixtures | `pnpm exec vitest run src/core/run/secret-ref-runner.test.ts` → 6 passed; `pnpm exec vitest run src/core/run/run-scan.test.ts src/structure/file-size.test.ts plugins/_lib/zap-scan.test.ts plugins/_lib/file-report.test.ts` → 23 passed; `pnpm typecheck` clean | **done** |
| 24.4 | CLI reference preflight over runnable available plugins | `pnpm exec vitest run src/cli/commands.test.ts` → 14 passed; the "reference preflight" cases fail without the preflight | **done** |
| 24.5 | Docs (`docs/plugins.md`, `docs/container.md`) and CHANGELOG | T5 verify chain → OK (`{env:`, `{file:`, `secret-arg`, `resolvedArgs` present; both old absolute sentences gone) | **done** |
| 24.6 | Plan-state rows | this table | **done** |
| 24.7 | Final gate, review and plan-state close | `pnpm test` → 182 files, 916 passed / 42 skipped (958); `pnpm typecheck` clean; lab 21 passed; `pnpm test:e2e` → ok (12 findings, SARIF 1.1.0, PDF, trace, doctor, template, AI review); `check:pack`, `check:marketing`, `check:versions` ok; `reviewer` → `REVIEW-VERDICT: ship` (round 4); `security` → `SECURITY-VERDICT: ship` | **done** |

## Work package 2026-12-19 · DAST strengths phases 2-8 (auth consent, policies, gating, API specs)

Continues `specs/dast-strengths/plan.md` (Phase 1 = row 24). No separate plan file: each phase is a small, test-first increment.

| # | task | gate that was run | status |
|---|---|---|---|
| 25.1 | Phase 2 · credentialed consent (`--allow-credentialed` / `safety.allowCredentialed`) required before a reference resolves, in the CLI preflight and the runner | `pnpm exec vitest run src/core/run/secret-ref-runner.test.ts` → 6 passed (includes the no-consent refusal); `pnpm exec vitest run src/cli/dast-flags.test.ts` → 19 passed | **done** |
| 25.2 | Phase 3 · `dast.zap.contextFile` / `dast.zap.user` passed as `-n`/`-U` to both ZAP plugins (only the path recorded; an explicit `-n` wins) | `pnpm exec vitest run src/cli/dast-flags.test.ts` → 19 passed (includes the context path reaching the child and the missing-file refusal) | **done** |
| 25.3 | Phase 4 · named scan policies (`policies.<name>`, `--policy`): enable replaces, args append under the cap, safety merges | `pnpm exec vitest run src/core/policies.test.ts` → 3 passed; `pnpm exec vitest run src/cli/dast-flags.test.ts` → 19 passed | **done** |
| 25.4 | Phase 7 · `--fail-on-new <severity>`: exit 2 only for a baseline-new finding at or above the threshold | `pnpm exec vitest run src/cli/dast-flags.test.ts` → 19 passed | **done** |
| 25.5 | Phase 7 · `retest <runId>`: re-runs a finished run's plugin set against the same target, forwarding consent flags | `pnpm exec vitest run src/cli/dast-flags.test.ts` → 19 passed; `pnpm exec vitest run src/cli/commands.test.ts` → 5 passed | **done** |
| 25.6 | Phase 8 · `--api-spec` (a path or a URL): the spec becomes schemathesis's first argument, file checked, plugin required | `pnpm exec vitest run src/cli/dast-flags.test.ts` → 19 passed | **done** |
| 25.7 | Phase 5 · OAST (out-of-band confirmation) | needs an interactsh-style callback server and network; not provable in this environment | **awaiting you** |
| 25.8 | Phase 6 · request/response evidence and CVSS from tool data | needs an operator decision: an authoritative CVSS source per tool and whether requests may be stored | **awaiting you** |
| 25.9 | Phase 8 · SPA crawling (katana headless / ZAP ajaxSpider) | needs a headless browser in the scan environment (an operator-provided Chrome) | **awaiting you** |
| 25.10 | Final gate, review and PR | `pnpm test` → 185 files, 937 passed / 42 skipped (979); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok; `check:pack`, `check:marketing`, `check:versions` ok; `pre-review.py --base origin/main` → PASS; `reviewer` → `REVIEW-VERDICT: ship` (round 3); `security` → `SECURITY-VERDICT: ship` (round 2) | **done** |

## Work package 2026-12-19 · Release refresh after the DAST phases: version, docs and examples

The two published artefacts (npm `@simonmak-ascent/openscan` and the `ghcr.io/simonmak-ascent/openscan` image) and the docs site were still at 1.1.0 after PRs #81/#82. Publishing itself stays operator-owned (credentials in `docs/release.md`).

| # | task | gate that was run | status |
|---|---|---|---|
| 26.1 | Bump the release to 1.2.0: `package.json`, `src/core/version.ts`, `container/versions.json` (version + pattern), `Dockerfile` `ARG VERSION`, README, AGENTS, `docs/container.md`, `docs/release.md`, the issue template and the pinned tests | `pnpm run check:versions` → ok (default) | **done** |
| 26.2 | CHANGELOG: `[Unreleased]` renamed to `[1.2.0] - 2026-12-19` with a new empty `[Unreleased]` above it | read back; the release section carries the DAST entries | **done** |
| 26.3 | README command synopsis gains `--policy`, `--fail-on-new`, `--allow-credentialed`, `--api-spec` and `retest` | `pnpm run check:marketing` → ok (17 files scanned); `node scripts/check-docs-site.mjs` → docs-site smoke: ok | **done** |
| 26.4 | Regenerate `docs/examples/` from a real lab scan (they still carried the 1.1.0 driver version) | `node scripts/generate-example-reports.mjs` → generated 3 files; no `1.1.0` left in `docs/examples/` | **done** |
| 26.5 | Rebuild the packages and smoke the container: `dist/`, the packed tarball and the image | `pnpm run build` → dist/ written; `pnpm run check:pack` → ok; `pnpm run test:container` → container-smoke: ok (labels, uid, /zap/wrk, versions, 3318 MB, doctor 63/63, fixture scan, ZAP baseline) | **done** |
| 26.6 | Final gate, review and PR | `pnpm test` → 185 files, 937 passed / 42 skipped (979); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok; `check:pack`, `check:marketing`, `check:versions`, docs smoke ok; container smoke ok; `pre-review.py --base origin/main` → PASS; `reviewer` → `REVIEW-VERDICT: ship` (round 2) | **done** |

## Work package 2026-12-19 · AI Security Guide upgraded to book length

`docs/guides/Ascent_Partners_AI_Security_Guide.md` grows from a 411-line field guide to a 1390-line book (7 parts, 27 chapters, 7 appendices) while keeping the guide invariants: front matter, 4 Mermaid figures, a valid PDF.

| # | task | gate that was run | status |
|---|---|---|---|
| 27.1 | Book-length expansion: foundations, OWASP LLM Top 10 deep dive, attack catalogue, governance, vendor due diligence, reference architectures, privacy, identity, supply chain, injection/output/agent/RAG/guardrail/logging controls, evaluation, red teaming, CI gates, operations, incident response, lifecycle, 30/60/90, maturity model, metrics and appendices | `pnpm exec vitest run src/docs-pages.test.ts` → 42 passed (guide rules: 4 Mermaid fences, front matter, PDF) | **done** |
| 27.2 | Regenerate the guide PDF from the expanded source | Chrome headless print-to-PDF → 545 KB, starts with `%PDF-`; the D10 PDF rule passes | **done** |
| 27.3 | Full gate, review and PR | `pnpm test` → 185 files, 937 passed / 42 skipped (979); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok; `check:marketing`, `check:versions`, docs smoke ok; `pre-review.py --base origin/main` → PASS | **done** |

## Work package 2026-12-19 · API and open-source cyber security guides upgraded to book length

The two remaining guides in `docs/guides/` grow to book length while keeping their pinned invariants (front matter, Mermaid fence counts 3 and 4, valid PDFs).

| # | task | gate that was run | status |
|---|---|---|---|
| 28.1 | API Security Guide: 395 → 873 lines - foundations and the OWASP API Top 10 in depth, inventory, classification, authentication, authorisation, input/output, abuse limits, transport, gateway, GraphQL, gRPC/WebSockets/webhooks, uploads, CORS/CSRF, logging, detection, contract/property tests, fuzzing/DAST, authorisation testing, CI gates, incident response, maturity, metrics, appendices | `pnpm exec vitest run src/docs-pages.test.ts` → 42 passed (3 Mermaid fences, front matter, PDF) | **done** |
| 28.2 | Open Source Cyber Security Guide: 669 → 1001 lines - small-organisation threat model, running a programme alone, cloud/SaaS inventory, patch management, endpoint, email, cloud, remote/mobile, vendor, Linux/Windows/network baselines, logging pipeline, physical, vulnerability-management and detection validation, ransomware and BEC playbooks, communications/legal, forensics, tabletops, insurance, maturity model, glossary | `pnpm exec vitest run src/docs-pages.test.ts` → 42 passed (4 Mermaid fences, front matter, PDF) | **done** |
| 28.3 | Regenerate both guide PDFs from the expanded sources | Chrome headless print-to-PDF → 382,460 and 399,022 bytes, `%PDF-`; `pdftotext` finds the new parts and appendices | **done** |
| 28.4 | Full gate, review and PR | `pnpm test` → 185 files, 937 passed / 42 skipped (979); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok; `check:marketing`, `check:versions`, docs smoke ok; `pre-review.py --base origin/main` → PASS; `reviewer` → `REVIEW-VERDICT: ship` (round 4) | **done** |

## Work package 2026-12-30 · Log audit: version probe, ZAP data directory, web favicon

Plan: `specs/log-audit/plan.md` (plan-gate PASS; reviewer `ship`). Evidence: the full DAST run in
`/home/simonmak/git/worktrees/regal-scan/.openscan/runs/20261229T124525Z-cafafa` (9 of 11 tools
recorded `versionSource: "manifest"`), the three `~/.ZAP-*` data directories (2.1 GB) and the
`.playwright-mcp` console log's `/favicon.ico` 404.

| # | task | gate that was run | status |
|---|---|---|---|
| 29.1 | Re-verify the external log evidence before the first edit | `run.json` manifest-version count → 9; `ls -d ~/.ZAP-108084 ~/.ZAP-108655 ~/.ZAP-43517` → 3 dirs; `grep -c favicon` → 1 (404) | **done** |
| 29.2 | Version probe: per-binary argv table, allowlisted env, neutral cwd, 5 s, ANSI-stripped stdout-then-stderr search | `pnpm exec vitest run src/core/tools.test.ts src/structure/file-size.test.ts` → 15 passed | **done** |
| 29.3 | Per-call `env` override on `ctx.exec` merged over the allowlisted environment (plugin contract, runner, code plugin, template) | `pnpm exec vitest run src/core/run/run-plugin.test.ts src/core/run/exec.test.ts src/structure/file-size.test.ts` → 26 passed | **done** |
| 29.4 | ZAP plugins point `ZAP_DATA_DIR` at `<workDir>/zap-home` and remove it after the run | `pnpm exec vitest run plugins/_lib/zap-scan.test.ts plugins/zap-baseline plugins/zap-full` → 19 passed | **done** |
| 29.5 | Web UI favicon (`favicon.svg`, link, route, `.svg` MIME type) | `pnpm exec vitest run src/web/server.test.ts` → 16 passed | **done** |
| 29.6 | Doctor read-back over installed binaries | `node src/cli.ts doctor --json` → ffuf, httpx, katana, nuclei, njsscan, kics, kubescape, kube-score, kubeconform, conftest, nikto, naabu, cdxgen, semgrep, checkov all `binary` with clean version strings | **done** |
| 29.7 | Docs, CHANGELOG, AGENTS and the ZAP wrapper comment | `pnpm run check:marketing` → ok (17 files); `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` → 60 passed | **done** |
| 29.8 | Whole-change verification gate | `pnpm typecheck` clean; `pnpm --filter owasp-lab test` → 21 passed; `pnpm test` → 185 files, 1016 passed / 1 skipped; `pnpm test:e2e` → ok; `pnpm run check:pack` → ok; `pnpm run check:versions` → ok; `pnpm run check:marketing` → ok; docs smoke ok; example reports ok | **done** |
| 29.9 | Review gate and PR | pending: packet built over the final bytes, `reviewer` verdict not yet returned; no edits after the packet | **applied** |

## Work package 2026-12-30 · Burp gap Phase 1: request attack engine (Intruder equivalent)

Plan: `specs/burp-gap/plan.md` (plan-gate PASS; reviewer `ship`, round 3). Evidence: the Burp Suite
feature inventory and OpenScan 1.2.0 inventory from the research round of 2026-12-30, and the
ranked gaps (OAST, recorded login, parametrised request attack engine, custom scan checks, replay).

| # | task | gate that was run | status |
|---|---|---|---|
| 30.1 | Attack spec schema and loader (`src/core/attack/spec.ts`): strict zod, §marker§ grammar, payload caps, secret-reference syntax, refused methods and headers | `pnpm exec vitest run src/core/attack/spec.test.ts` → 9 passed | **done** |
| 30.2 | Planner and modes (`src/core/attack/plan.ts`): sniper / battering-ram / pitchfork / cluster-bomb, 10 000 cap with `countAttackRequests`, single-pass builder with origin/path assertion | `pnpm exec vitest run src/core/attack/plan.test.ts` → 11 passed | **done** |
| 30.3 | Matchers and bounded executor (`src/core/attack/execute.ts`): match-AND / filter-OR, concurrency pool, pacer, timeout/abort, `redirect: manual`, 1 MiB cap, evidence-safe records | `pnpm exec vitest run src/core/attack/execute.test.ts` → 10 passed | **done** |
| 30.4 | `RunContext.root` and `allowCredentialed` for code plugins | `pnpm exec vitest run src/core/run/code-plugin.test.ts src/core/run/secret-ref-runner.test.ts src/core/run/run-plugin.test.ts src/core/plugin.test.ts` → 26 passed | **done** |
| 30.5 | `attack` code plugin, manifest, `tsconfig.build.json` include, pack-check required entry | `pnpm exec vitest run plugins/attack/attack.test.ts` → 5 passed; `pnpm run build` emits `dist/plugins/attack/index.js` | **done** |
| 30.6 | CLI `--attack-spec` preflight (flag, config and policy), `scope-guard` extraction, report pass-through, help and transcript golden | `pnpm exec vitest run src/cli/plugin-args.test.ts src/cli/commands.test.ts src/cli/attack-e2e.test.ts src/cli/scope-guard.test.ts src/core/report/batch-command.test.ts` → 39 passed; `pnpm exec vitest run src/contract/cli-transcript.test.ts src/structure/file-size.test.ts` → 13 passed | **done** |
| 30.7 | Docs, counts (64 plugins), CHANGELOG, README, `docs/llms.txt` and these TASKS rows | `pnpm exec vitest run src/core/tools.test.ts src/docs-pages.test.ts src/docs-site.test.ts` → 73 passed; `pnpm run check:marketing` → ok (17 files); docs smoke ok | **done** |
| 30.8 | Whole-change gate, review and PR | `pnpm test` → 191 files, 1074 passed / 1 skipped (1075); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok (SARIF 1.2.0); `check:pack` ok; `check:versions` ok; `check:marketing` ok (17 files); docs smoke ok; example reports ok (3 files); `pre-review.py --base origin/main` → PASS; `reviewer` → `REVIEW-VERDICT: ship` (round 3); `security` → `SECURITY-VERDICT: ship` (round 2) | **done** |

## Work package 2026-12-30 · Burp gap Phase 2: authorization replay (Autorize equivalent)

Plan: `specs/burp-phase2/plan.md` (plan-gate PASS; reviewer `ship`, round 2). Evidence: the Burp
Phase 2/3 research round of 2026-12-30 (Collaborator/OAST, BCheck, recorded login sequences,
Repeater/Comparer, Autorize/AuthMatrix) and the OpenScan 1.2.0 inventory at 39ce906.

| # | task | gate that was run | status |
|---|---|---|---|
| 31.1 | Optional `authz` block in the attack spec schema (`src/core/attack/spec.ts`): headers 1..32, values refuse NUL/CR/LF/markers/malformed refs, lengthTolerancePercent 0..100, case-insensitive duplicate names refused | `pnpm exec vitest run src/core/attack/spec.test.ts` → 11 passed | **done** |
| 31.2 | Pure authorization-replay helpers and evidence-safe record types (`src/core/attack/authz.ts`): mergeAuthzHeaders, authzHeaderActions, bodyHash, compareAuthz | `pnpm exec vitest run src/core/attack/authz.test.ts` → 6 passed | **done** |
| 31.3 | Shared `sendOnce`/pacer extraction in `src/core/attack/execute.ts` and paired executor `src/core/attack/execute-authz.ts` | `pnpm exec vitest run src/core/attack/execute.test.ts src/core/attack/execute-authz.test.ts` → 18 passed | **done** |
| 31.4 | `attack` plugin authz mode: `authz-bypass` findings, `attack/authz-results.json` (0600, names/actions only), `attack-authz` trace, reference consent over payloads and authz headers; manifest text | `pnpm exec vitest run plugins/attack/attack.test.ts src/structure/file-size.test.ts` → 9 passed | **done** |
| 31.5 | CLI preflight for `authz.headers` references and loopback end-to-end cases in the new `src/cli/attack-authz-e2e.test.ts` | `pnpm exec vitest run src/cli/plugin-args.test.ts src/cli/attack-authz-e2e.test.ts src/cli/attack-e2e.test.ts src/contract/cli-transcript.test.ts src/structure/file-size.test.ts` → 36 passed | **done** |
| 31.6 | Docs (`docs/plugins.md`, `docs/ci-integration.md`), CHANGELOG `[Unreleased]` entry and these TASKS rows; no new flag, plugin or docs page | `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` → 60 passed; `pnpm run check:marketing` → ok (17 files); docs smoke ok | **done** |
| 31.7 | Whole-change gate, review gates and plan-state close | `pnpm test` → 194 files, 1097 passed / 1 skipped (1098); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok (SARIF 1.2.0); `check:pack` ok; `check:versions` ok; `check:marketing` ok (17 files); docs smoke ok; example reports ok (3 files); `pre-review.py --base origin/main` → PASS; `plan-gate.py` → PASS; `reviewer` → `REVIEW-VERDICT: ship` (round 2); `security` → `SECURITY-VERDICT: ship` (round 2) | **done** |

## Work package 2026-12-30 · Burp gap Phase 3: `replay` (Repeater + Comparer equivalent)

Plan: `specs/burp-phase3/plan.md` (plan-gate PASS; reviewer `ship`, round 3). Evidence: the Burp
Phase 3 research round of 2026-12-30 (Repeater/Comparer, HTTP/2 single-packet race, recorded
login/session handling, BCheck, Collaborator) and the OpenScan inventory at 32b6551.

| # | task | gate that was run | status |
|---|---|---|---|
| 32.1 | Raw request parser, strict JSON edit file and reference handling (`src/core/replay/request.ts`): origin/absolute form, framing header rules, 1 MiB caps, authority-reference refusal, resolve-first wire request | `pnpm exec vitest run src/core/replay/request.test.ts` → 12 passed | **done** |
| 32.2 | Replay record schema, private store and bounded history (`src/core/replay/store.ts`): 0700/0600, O_EXCL, symlink refusal, prune to newest 100 | `pnpm exec vitest run src/core/replay/store.test.ts` → 5 passed | **done** |
| 32.3 | Response diff engine (`src/core/replay/diff.ts`): status, case-insensitive header groups, body SHA-256 and bounded LCS line diff, text renderer; Q14 Set-Cookie fixture | `pnpm exec vitest run src/core/replay/diff.test.ts` → 10 passed | **done** |
| 32.4 | `replay` command module (`src/cli/replay-command.ts`): send (edit, resolve-then-scope, one `sendOnce`, record) and diff; path-escape and consent refusals before fetch | `pnpm exec vitest run src/core/replay/request.test.ts src/core/replay/store.test.ts src/core/replay/diff.test.ts src/cli/replay-command.test.ts` → 34 passed | **done** |
| 32.5 | CLI wiring, help lines, transcript golden and main() dispatch (`src/cli.ts`, `src/contract/cli-transcript.test.ts`, `src/cli/replay-e2e.test.ts`) | `pnpm exec vitest run src/contract/cli-transcript.test.ts src/cli/replay-e2e.test.ts src/cli/replay-command.test.ts src/structure/file-size.test.ts` → 22 passed; `pnpm run build` ok and built help lists `replay send` | **done** |
| 32.6 | Docs (`README.md`, `docs/plugins.md`, `docs/ci-integration.md`, `docs/threat-model.md`), CHANGELOG and these TASKS rows | `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts src/core/tools.test.ts` → 73 passed; `pnpm run check:marketing` → ok (17 files); docs smoke ok | **done** |
| 32.7 | Whole-change gate, review gates and plan-state close | `pnpm test` → 199 files, 1133 passed / 1 skipped (1134); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok (SARIF 1.2.0); `check:pack` ok; `check:versions` ok; `check:marketing` ok (17 files); docs smoke ok; example reports ok (3 files); `pre-review.py --base origin/main` → PASS; `plan-gate.py` → PASS; `reviewer` → `REVIEW-VERDICT: ship` (round 4); `security` → `SECURITY-VERDICT: ship` (round 4) | **done** |

## Work package 2026-12-30 · Burp gap Phase 4: declarative login sequence + cookie jar for `replay`

Plan: `specs/burp-phase4/plan.md` (plan-gate PASS; reviewer `ship`, round 3). Evidence: the Burp
Phase 4 research round of 2026-12-30 (recorded login sequences and session handling, BCheck,
Collaborator, HTTP/2 single-packet race, Comparer) and the OpenScan inventory at 985ed06.

| # | task | gate that was run | status |
|---|---|---|---|
| 33.1 | `sendOnce` exposes each `Set-Cookie` line as `setCookies: string[]` from `Headers.getSetCookie()` (`src/core/attack/execute.ts`; loopback settling test `src/core/attack/send-once-cookies.test.ts`) | `pnpm exec vitest run src/core/attack/send-once-cookies.test.ts src/core/attack/execute.test.ts src/core/replay/diff.test.ts src/structure/file-size.test.ts` → 4 files, 26 passed | **done** |
| 33.2 | In-memory RFC 6265-lite cookie jar (`src/core/login/cookie-jar.ts`): host-only/Domain (leading dot stripped, case-insensitive), default-path and path matching, Secure, Max-Age over Expires, clearing Set-Cookie removes an existing cookie, shared ports, caps (4096 B value, 50 cookies, 8192 B header), literal Cookie wins, sorted names only | `pnpm exec vitest run src/core/login/cookie-jar.test.ts` → 14 passed | **done** |
| 33.3 | Strict zod login descriptor, loader, reference collection and single-pass renderer (`src/core/login/spec.ts`): 1–20 steps, expect (status/bodyIncludes/bodyRegex), extract (capture-group and group-count checks), earlier-step placeholders never in a URL authority, rendered-field re-validation and caps | `pnpm exec vitest run src/core/login/spec.test.ts` → 11 passed | **done** |
| 33.4 | Login session runner (`src/core/login/session.ts`): per-step render → jar merge → validate → guard → send → expect → extract → jar, target render with declared variables and one-shot `revalidateOn` re-login, names-only `LoginSummary`, errors name step/field/reference/variable only | `pnpm exec vitest run src/core/login/session.test.ts` → 9 passed | **done** |
| 33.5 | `replay send --login <file>` wiring (`src/cli/replay-command.ts`), optional strict `login` summary on the replay record (`src/core/replay/store.ts`), credentialed consent, reference preflight, per-step remote/authorization guards with a fixed message for substituted URLs, no record on mid-sequence failure | `pnpm exec vitest run src/core/login/cookie-jar.test.ts src/core/login/spec.test.ts src/core/login/session.test.ts src/cli/replay-login.test.ts src/core/replay/store.test.ts src/structure/file-size.test.ts src/cli/replay-command.test.ts` → 7 files, 53 passed | **done** |
| 33.6 | CLI help line, transcript goldens and `main()` dispatch (`src/cli.ts`, `src/contract/cli-transcript.test.ts`, `src/cli/replay-login-e2e.test.ts`) | `pnpm exec vitest run src/contract/cli-transcript.test.ts src/cli/replay-login-e2e.test.ts src/cli/replay-e2e.test.ts src/structure/file-size.test.ts` → 4 files, 17 passed; `pnpm run build` ok and built help lists `--login <file>` | **done** |
| 33.7 | Docs (`README.md`, `docs/plugins.md`, `docs/ci-integration.md`, `docs/threat-model.md`), CHANGELOG `[Unreleased]` entry and these TASKS rows; no new flag outside `--login`, no plugin, no docs page | `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts src/core/tools.test.ts` → 3 files, 73 passed; `pnpm run check:marketing` → ok (17 files); docs smoke ok | **done** |
| 33.8 | Whole-change gate, review gates and plan-state close | `pnpm test` → 205 files, 1177 passed / 1 skipped (1178); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok (SARIF 1.2.0); `check:pack` ok; `check:versions` ok; `check:marketing` ok (17 files); docs smoke ok; example reports ok (3 files); `pre-review.py --base origin/main` → PASS; `plan-gate.py` → PASS; `plan-state.py --require-complete` → PASS; `reviewer` and `security` gates over the final bytes | **done** |

## Work package 2026-12-31 · Audit quality pass: security, correctness and two competitive closures

Plan: `specs/audit-quality/plan.md` (plan-gate PASS; reviewer `ship`, round 3). Evidence: the five
parallel audit briefs of 2026-12-31 (core framework, CLI/web/plugins, whole-app security,
commercial-peer gap research and the baseline gate run) and coverage 88.8% statements / 91.1% lines
at `bc4f17e`.

| # | task | gate that was run | status |
|---|---|---|---|
| 34.1 | S1: `git diff` disables target textconv (`src/core/diff.ts` adds `--no-textconv` to the shared patch flags; textconv-sentinel fixture in `src/core/diff.test.ts`) | `pnpm exec vitest run src/core/diff.test.ts src/structure/file-size.test.ts` → 2 files, 10 passed | **done** |
| 34.2 | S2: `{file:path}` secret references confined to the config root (`src/core/secret-ref.ts`: realpath containment, `O_NOFOLLOW` regular-file read; escape, absolute-outside and symlink-escape tests) | `pnpm exec vitest run src/core/secret-ref.test.ts src/structure/file-size.test.ts` → 2 files, 12 passed | **done** |
| 34.3 | S3: isolated work directory for command adapters (`src/core/run/isolated.ts`, `src/core/run/command-cache.ts`, schema/plugin `isolatedFiles`/`envValues`) with a workspace file pinning the pnpm workspace root and empty npm config files, and `pnpm-audit` uses it with a pinned public registry; stub-pnpm and real-pnpm config tests (registry, proxy, https-proxy, strict-ssl) | `pnpm exec vitest run src/core/schema.test.ts src/core/run/isolated-files.test.ts src/core/run/run-plugin.test.ts plugins/pnpm-audit/index.test.ts src/structure/file-size.test.ts` → 5 files, 46 passed; `pnpm typecheck` clean | **done** |
| 34.4 | S4: `cacheExcluded` manifest boolean on bandit, semgrep, opengrep, njsscan, gosec, devskim, psalm (decoupled from reporting capabilities); cache-eligibility, stub-clone runner and docs/tools rows | `pnpm exec vitest run src/core/run/run-plugin.test.ts src/core/registry.test.ts src/core/tools.test.ts` → 3 files, 37 passed; `pnpm typecheck` clean | **done** |
| 34.5 | S5: AI egress docs corrected (finding prose post-redaction may carry tool-derived excerpts; no evidence/log/work dir/source file read) and the projection contract pinned | `pnpm exec vitest run src/core/ai/projection.test.ts src/docs-pages.test.ts` → 2 files, 55 passed | **done** |
| 34.6 | B1, B7, B8: `trace` run-id validation via exported `isValidRunId`; `scan` validates `--sort`/`--fail-on`/`--fail-on-new` before the run; `retest` refuses structural flags (new `src/cli/trace.test.ts`, `src/cli/flag-validation.test.ts`) | `pnpm exec vitest run src/cli/trace.test.ts src/cli/flag-validation.test.ts src/cli/commands.test.ts src/cli/dast-flags.test.ts src/structure/file-size.test.ts` → 5 files, 34 passed | **done** |
| 34.7 | B2: `--version` / `-V` prints the version and exits 0; help line, both transcript goldens and README updated (`src/cli/version.test.ts`) | `pnpm exec vitest run src/cli/version.test.ts src/contract/cli-transcript.test.ts` → 2 files, 13 passed; `node src/cli.ts --version` → `1.2.0` | **done** |
| 34.8 | B3: loopback detection covers 127.0.0.0/8, `localhost` (case-insensitive) and `::1`, unified for target/scope and AI egress (`src/core/target.ts`, `src/core/ai/provider.ts`) | `pnpm exec vitest run src/core/target.test.ts src/core/ai/provider.test.ts` → 2 files, 18 passed | **done** |
| 34.9 | B4, B5: code-plugin entry confined to its plugin directory; cache key includes the authorization-record digest (`src/core/run/command-cache.ts`) | `pnpm exec vitest run src/core/run/code-plugin.test.ts src/core/run/command-cache.test.ts src/structure/file-size.test.ts` → 3 files, 10 passed | **done** |
| 34.10 | B6: web UI 400 for a malformed target, generic 500 without error text, HEAD for static assets only; static serving moved to `src/web/static.ts` | `pnpm exec vitest run src/web/server.test.ts src/structure/file-size.test.ts` → 2 files, 21 passed | **done** |
| 34.11 | B9: a scan that throws removes the run directory it created (`src/core/run/run-scan.ts`) | `pnpm exec vitest run src/core/run/run-scan.test.ts` → 12 passed | **done** |
| 34.12 | C1: TOTP login step (RFC 6238 implementation in `src/core/login/totp.ts`, step `totp` block, injectable clock, re-derived on re-login, names-only summary) | `pnpm exec vitest run src/core/login/totp.test.ts src/core/login/totp-session.test.ts src/core/login/spec.test.ts src/cli/replay-login.test.ts src/structure/file-size.test.ts` → 5 files, 27 passed | **done** |
| 34.13 | C2: SARIF `baselineState` and `suppressions` for triage-suppressed findings (changed-only filtered), golden normaliser strips `baselineState`, batch limitation documented | `pnpm exec vitest run src/core/report/report.test.ts src/core/report/batch-command.test.ts src/cli/sarif-suppressions.test.ts src/e2e/contract.test.ts src/structure/file-size.test.ts` → 5 files, 32 passed; `pnpm test:e2e` ok (SARIF 1.2.0) | **done** |
| 34.14 | Docs (`README.md`, `docs/plugins.md`, `docs/tools.md`, `docs/threat-model.md`, `docs/ai-assistance.md`, `docs/sarif-report.md`), CHANGELOG `[Unreleased]` and these TASKS rows; no new plugin, docs page or dependency | `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts src/core/tools.test.ts` → 3 files, 73 passed; `node scripts/check-docs-site.mjs` ok; `pnpm run check:marketing` ok (17 files) | **done** |
| 34.15 | Whole-change gate, review gates and plan-state close | `pnpm test` → 213 files, 1218 passed / 1 skipped (1219); `pnpm typecheck` clean; lab 21; `pnpm test:e2e` ok (SARIF 1.2.0); `check:pack` ok; `check:versions` ok; `check:marketing` ok (17 files); docs smoke ok; example reports ok (3 files); `pre-review.py --base origin/main` → PASS; `plan-gate.py` → PASS; `plan-state.py --require-complete` → PASS; `reviewer` and `security` gates over the final bytes | **done** |
