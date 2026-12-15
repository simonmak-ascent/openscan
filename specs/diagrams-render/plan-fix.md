---
layout: default
title: Fix diagram script gating and JS MIME on the docs site
---

# Plan fix — diagram script gating predicate and JS content type

**Depth: quick / one area** (two live defects in the GitHub Pages docs diagram gate under `docs/`).
**Branch:** `docs/fix-diagram-gating`, base `origin/main` at `2bb1c27`.

## Decision

Fix the two post-merge defects in PR #11 with the smallest change set; no markdown bodies, no new
assets, no rule-code or budget changes.

1. **Defect 1 — over-broad Liquid gate.** `docs/_layouts/default.html:11` currently tests
   `content contains "language-mermaid"`, so the rendered `docs/plan-docs-pages.html` prose mention
   of `language-mermaid` loads both diagram scripts even though that page has zero mermaid fences.
   Live check (observed after PR #11): the exact rendered fence marker
   `<pre><code class="language-mermaid">` appears only on the 4 diagram pages (tools 17,
   architecture 7, plugins 3, openscan-design 1) and 0 times on the 9 other pages, including
   <https://simonmak-ascent.github.io/openscan/plan-docs-pages.html>. Change the Liquid predicate
   in `docs/_layouts/default.html:11` to the single-quoted Liquid string
   `content contains '<pre><code class="language-mermaid">'` (the outer single quotes let the
   string contain the double quotes of the rendered HTML marker). Keep the two script tags inside
   the conditional (`docs/_layouts/default.html:12-14`) and keep all D4 script allowlist/attribute
   checks. Update `src/docs-pages.ts:171` so D4's conditional regex requires that exact predicate
   and closing endif tag, not the old broad phrase; update fixture (o) at
   `src/docs-pages.test.ts:200-205` to remove the new conditional and add an assertion that the
   old broad predicate (or a different marker) fails D4.
2. **Defect 2 — wrong JS content type.** GitHub Pages serves `.js` as
   `application/javascript; charset=utf-8` (observed live via `curl -fsSI`), not `text/javascript`.
   Change `scripts/check-docs-site.mjs:18` `CONTENT_TYPES[".js"]` to
   `application/javascript; charset=utf-8` and change both smoke assertions
   (`scripts/check-docs-site.mjs:142` and `:151`) to require `application/javascript`.
3. **Historical plan sync.** Update `specs/diagrams-render/plan.md` so the shipped-behaviour text
   matches: the predicate sentences at lines 52, 111, 169, 172, 194, 333, 353 and the T1 verify
   expectation at line 356 must describe the exact rendered-fence marker; the content-type
   expectations at lines 174, 245-246, 277, 312-313 and 375-377 must say
   `application/javascript`.
4. **No other changes.** `docs/*.md`, `docs/assets/mermaid.min.js`, `docs/assets/diagrams.js`,
   `docs/assets/docs.css`, `docs/assets/site.css`, `docs/index.html`, `docs/_config.yml`,
   `THIRD-PARTY-NOTICES.md`, `package.json` and the rule budgets stay unchanged; the docs page set
   remains the 13 pages listed in `src/docs-pages.ts:5-19`; this plan is under `specs/`, not
   rendered by Jekyll.

## Open questions

1. **Is `<pre><code class="language-mermaid">` the exact marker Jekyll/kramdown emits for every
   mermaid fence?** Answered by the post-merge live observation: the exact marker appears on the 4
   diagram pages with counts 17/7/3/1 and 0 times on all 9 other pages, while the broad phrase
   matched prose on <https://simonmak-ascent.github.io/openscan/plan-docs-pages.html> (cite the
   observed live page <https://simonmak-ascent.github.io/openscan/tools.html>). Local Jekyll is not
   run here; settle with the post-merge curl and browser checks (Verification commands 15 and 16).
2. **Does GitHub Pages serve the script assets with `application/javascript`?** Observed live via
   `curl -fsSI` (parent brief) as `application/javascript; charset=utf-8` at
   <https://simonmak-ascent.github.io/openscan/assets/diagrams.js> and
   <https://simonmak-ascent.github.io/openscan/assets/mermaid.min.js>. The current smoke script
   expects the old `text/javascript` at `scripts/check-docs-site.mjs:18`, `:142` and `:151`.
   The post-merge header is **unverified** until the next Pages build; settle with `curl -fsSI` of
   both live asset URLs (Verification command 15).
3. **Does the docs page set stay 13?** Answered: `EXPECTED_DOC_PAGES` at
   `src/docs-pages.ts:5-19` lists 13 stems; no `docs/*.md` file changes and this plan is at
   `specs/diagrams-render/plan-fix.md`, outside `docs/`.
4. **Does tightening the predicate break any existing D4 fixture?** Answered by inspection:
   fixture (d) `src/docs-pages.test.ts:131-135` rejects external scripts/stylesheets, fixture (n)
   `:179-198` rejects disallowed/root-absolute/protocol-relative/duplicated/query/onload scripts,
   and fixture (o) `:200-205` removes the conditional; fixture (o) is updated for the new exact
   predicate and a new sub-assertion rejects the old broad predicate. Settle with
   `pnpm exec vitest run src/docs-pages.test.ts` in T2.
5. **Is the full suite green on this machine?** Observed in the current worktree: plain
   `pnpm test` fails the pre-existing semgrep integration test at
   `plugins/semgrep/index.test.ts:43` (5 s vitest default timeout; ~6.5 s here); the green
   invocation is `pnpm test --testTimeout=15000` (baseline recorded in `TASKS.md:145`: 56 files,
   280 passed, 8 skipped before this change; new tests add to the counts). The review gate
   recognises `pnpm test --testTimeout=15000` and keeps only the last test-like command: run plain
   `pnpm test` FIRST for the record and keep the green run LAST.
6. **Is a real browser/Playwright check available?** **Unverified** in this planning role: the
   repo has no Playwright dependency and the estate browser tooling is external (headed Chrome over
   CDP `http://172.22.0.1:9223` via `~/.local/bin/win-chrome-cdp.sh`). Settle after merge with the
   browser check in Verification command 16 against
   <https://simonmak-ascent.github.io/openscan/plan-docs-pages.html> and the other 12 pages.

## File-by-file change list

| path | action | change (identifiers, not bodies) | why |
|---|---|---|---|
| `docs/_layouts/default.html` | modify | line 11 Liquid predicate changes from the broad phrase to `content contains '<pre><code class="language-mermaid">'`; lines 12-14 script tags and endif unchanged | match only rendered mermaid fences, not prose |
| `src/docs-pages.ts` | modify | D4 conditional regex at line 171 requires the exact predicate `content contains '<pre><code class="language-mermaid">'` and closing endif tag; keep allowed-script, attribute (`src`/`defer` only), relative/ref and other D4/D6/D9/D8 checks unchanged; no rule-code changes | validator enforces the tightened gate |
| `src/docs-pages.test.ts` | modify | fixture (o) at lines 200-205 strips the new exact-predicate conditional lines and asserts D4 failure; add a sub-assertion that replacing the exact predicate with the old broad phrase (or another marker) fails D4; keep fixtures (a)–(r) and the `describe("rejects the known-bad fixtures", …)` wrapper | fail-before / pass-after proof |
| `scripts/check-docs-site.mjs` | modify | `CONTENT_TYPES[".js"]` at line 18 becomes `application/javascript; charset=utf-8`; the `.js` checks at lines 142 and 151 assert `application/javascript`; existing CSS/HTML/script/page checks unchanged | match the live GitHub Pages content type |
| `specs/diagrams-render/plan.md` | modify | update predicate sentences (lines 52, 111, 169, 172, 194, 333, 353 and T1 verify expectation at line 356) to the exact rendered-fence predicate; update content-type expectations (lines 174, 245-246, 277, 312-313, 375-377) to `application/javascript` | historical plan still describes shipped behaviour |
| `TASKS.md` | modify | append work package rows **12.1–12.4** using the legend at `TASKS.md:5` (next free rows after 11.5 at `TASKS.md:146`); record gate outputs; no `ready` row at ship | state tracking |
| `specs/diagrams-render/plan-fix.md` | new | this plan | artefact |

Explicitly not changed: `docs/*.md` (13 pages), `docs/assets/mermaid.min.js`,
`docs/assets/diagrams.js`, `docs/assets/docs.css`, `docs/assets/site.css`, `docs/index.html`,
`docs/_config.yml`, `THIRD-PARTY-NOTICES.md`, `package.json`, `compliance.json`,
`src/docs-site.ts`, `src/docs-site.test.ts`.

## Test plan

- **D4 predicate (validator `src/docs-pages.ts`, test `src/docs-pages.test.ts`):** D4 requires the
  layout conditional to contain the exact Liquid predicate
  `content contains '<pre><code class="language-mermaid">'` and rejects the old broad predicate
  `content contains "language-mermaid"` (as well as any other marker or a missing conditional);
  the two allowed script tags must still be exactly once each, relative, `defer`-only, and inside
  that conditional; all existing D4 checks (inline, external, root-absolute, protocol-relative,
  query/fragment, unexpected attributes) stay.
- **Fixture (o)** removes the new conditional lines and asserts `D4-no-external`; it also asserts
  that switching the predicate back to the old broad phrase or another marker produces
  `D4-no-external`. Existing fixtures (a)–(r) stay; the negative control
  `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` must show a
  non-zero matched/passed count (one test per fixture label).
- **Real-page tests:** the existing docs-pages test over the 13 real `docs/*.md` pages and the
  fence counts (tools 17, architecture 7, plugins 3, openscan-design 1 = 28 on 4 pages; 0 on the 9
  others) stay green; `src/docs-site.test.ts` stays green.
- **Smoke:** `scripts/check-docs-site.mjs` must return `docs-site smoke: ok` with
  `application/javascript` matching for `.js` in both the layout-ref loop and explicit asset
  fetches; it must fail if a `.js` response is served as `text/javascript`.
- **Post-merge checks:** Verification command 15 checks the GitHub Pages build is `built`, all 13
  pages return 200 with exactly one `<h1>` and both stylesheets, the 4 diagram pages carry the 2
  local scripts, all 9 non-diagram pages (including `plan-docs-pages.html`) carry 0 script tags,
  and both script assets return 200 with `content-type: application/javascript`. Verification
  command 16 is the real browser render check over the 4 diagram pages (`.mermaid svg` counts
  17/7/3/1, zero console errors, scripts same-origin only) and all 9 non-diagram pages (zero
  script elements and zero `.mermaid svg`).

## Verification commands

| # | command | expected |
|---|---|---|
| 1 | `pnpm exec vitest run src/docs-pages.test.ts` | all docs-pages tests pass, including updated fixture (o) and the exact-predicate assertion |
| 2 | `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` | negative control passes with a non-zero matched/passed count (one per fixture label) |
| 3 | `pnpm exec vitest run src/docs-site.test.ts` | landing-page validator, fixtures and smoke invocation stay green |
| 4 | `node scripts/check-docs-site.mjs` | prints `docs-site smoke: ok`, exit 0 (JS content type is `application/javascript`) |
| 5 | `pnpm test` | baseline record only: fails the pre-existing semgrep timeout on this machine (`plugins/semgrep/index.test.ts:43`); run FIRST |
| 6 | `pnpm test --testTimeout=15000` | green full suite, 0 failed / 8 skipped (baseline `TASKS.md:145`: 56 files, 280 passed, 8 skipped; new tests add to the counts); LAST test-like command |
| 7 | `pnpm typecheck` | `tsc --noEmit` clean |
| 8 | `pnpm --filter owasp-lab test` | 21 lab tests pass |
| 9 | `node src/cli.ts plugins validate templates/plugin` and `node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json` | template manifest valid; scan exit 0, report written |
| 10 | `pnpm test:e2e` | offline release end-to-end check passes |
| 11 | `pnpm run check:pack` | `pack-check: ok (...)` |
| 12 | `python3 ~/.config/opencode/bin/plan-gate.py specs/diagrams-render/plan-fix.md` | `PASS` on this plan |
| 13 | `python3 ~/.config/opencode/bin/pre-review.py --base origin/main` | `PASS`, no findings |
| 14 | `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | run at **T6**, after row 12.4 is marked done with the reviewer verdict recorded: exit 0 |
| 15 | `gh api repos/simonmak-ascent/openscan/pages/builds/latest --jq .status` plus the live curl loops below | build `built`; all 13 doc pages 200, exactly one `<h1>`, both stylesheets; 4 diagram pages load `docs/assets/mermaid.min.js` + `docs/assets/diagrams.js`; 9 non-diagram pages including `plan-docs-pages.html` load 0 script tags; both script assets 200 `application/javascript` |
| 16 | browser render check (estate Playwright/browser tooling, after merge) | 4 diagram pages: `.mermaid svg` counts 17/7/3/1, zero console errors, scripts same-origin only; all 9 non-diagram pages: zero script elements and zero `.mermaid svg` |

**Final gate — T5 command (baseline plain `pnpm test` run separately first for the record; green
suite LAST):**

```bash
pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && pnpm test --testTimeout=15000
```

**T6 completion step (after the reviewer verdict is recorded and row 12.4 is marked done):**

```bash
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

**Post-merge live curl check:**

```bash
for p in tools architecture plugins openscan-design; do
  body=$(curl -fsS "https://simonmak-ascent.github.io/openscan/$p.html") || exit 1
  n=$(printf '%s' "$body" | grep -o '<h1[ >]' | wc -l); [ "$n" -eq 1 ] || exit 1
  printf '%s' "$body" | grep -q 'assets/site.css' || exit 1
  printf '%s' "$body" | grep -q 'assets/docs.css' || exit 1
  printf '%s' "$body" | grep -q 'assets/mermaid.min.js' || exit 1
  printf '%s' "$body" | grep -q 'assets/diagrams.js' || exit 1
done
for p in container openscan-container-plan openscan-release-plan openscan-v2-addendum owasp-asvs plan-docs-pages plan-github-pages release threat-model; do
  body=$(curl -fsS "https://simonmak-ascent.github.io/openscan/$p.html") || exit 1
  n=$(printf '%s' "$body" | grep -o '<h1[ >]' | wc -l); [ "$n" -eq 1 ] || exit 1
  printf '%s' "$body" | grep -q 'assets/site.css' || exit 1
  printf '%s' "$body" | grep -q 'assets/docs.css' || exit 1
  scripts=$(printf '%s' "$body" | grep -o '<script\b' | wc -l); [ "$scripts" -eq 0 ] || exit 1
done
curl -fsSI https://simonmak-ascent.github.io/openscan/assets/mermaid.min.js | grep -qi 'content-type: application/javascript'
curl -fsSI https://simonmak-ascent.github.io/openscan/assets/diagrams.js | grep -qi 'content-type: application/javascript'
```

**Browser render check (after merge, estate Playwright/browser tooling).** Open
`https://simonmak-ascent.github.io/openscan/tools.html`, `architecture.html`, `plugins.html`,
`openscan-design.html`; wait for `.mermaid svg` in each; assert counts 17, 7, 3, 1; assert no
console errors; assert every script resource URL is same-origin and ends in
`/assets/mermaid.min.js` or `/assets/diagrams.js`. Then open all 9 non-diagram pages
(`container.html`, `openscan-container-plan.html`, `openscan-release-plan.html`,
`openscan-v2-addendum.html`, `owasp-asvs.html`, `plan-docs-pages.html`, `plan-github-pages.html`,
`release.html`, `threat-model.html`) and assert zero script elements and zero `.mermaid svg`.

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| Exact Liquid predicate string is mis-escaped or Jekyll mis-parses the single-quoted string containing double quotes | the string is plain Liquid single-quoted literal containing the kramdown-emitted HTML marker; D4 requires the exact predicate; fixture (o) proves old/broad predicates fail; post-merge curl loop checks 0 scripts on all 9 non-diagram pages and 2 on the 4 diagram pages | revert the commit; the previous predicate returns, or adjust quoting if the build shows the marker differs |
| Predicate fails to match even on diagram pages, leaving diagrams unrendered | post-merge curl detects missing scripts on the 4 diagram pages; browser check asserts `.mermaid svg` counts 17/7/3/1 and console errors zero | revert the commit or fix the predicate to the rendered marker; re-run tests and live checks |
| `application/javascript` differs from a browser/proxy expectation | observed live Pages header is `application/javascript; charset=utf-8`; smoke asserts it; browsers execute application/javascript as standard JS | revert the MIME change in the smoke only if Pages changes; assets still work either way |
| Historical plan and shipped code drift | `specs/diagrams-render/plan.md` predicate and MIME text updated in this change; T1/T3 verify and D4 fixture assert the new values | revert the plan edits along with the code commit |
| Review gate ordering / baseline semgrep timeout | run plain `pnpm test` FIRST for the record; keep `pnpm test --testTimeout=15000` LAST in the final gate; `TASKS.md` is not in the review packet file set (packet carries the plan path `specs/diagrams-render/plan-fix.md`) | rerun the final gate ending in `pnpm test --testTimeout=15000`; omit `TASKS.md` from packet arguments |

## Tasks

1. **T1 — Tighten the layout gate and sync the historical plan's predicate text.**
   Files: modify `docs/_layouts/default.html` (line 11 exact predicate), `specs/diagrams-render/plan.md`
   (predicate sentences and T1 verify expectation).
   Acceptance: `docs/_layouts/default.html:11` uses the single-quoted Liquid expression
   `content contains '<pre><code class="language-mermaid">'`, with the two allowed `defer` script
   tags inside the conditional; the old broad phrase `content contains "language-mermaid"` is
   gone; the historical plan's predicate sentences and T1 verify expectation name the exact
   rendered-fence marker; no other layout edits.
   verify: `node -e 'const fs=require("fs");const lay=fs.readFileSync("docs/_layouts/default.html","utf8");const plan=fs.readFileSync("specs/diagrams-render/plan.md","utf8");const exact="content contains \u0027<pre><code class=\"language-mermaid\">\u0027";const old="content contains \"language-mermaid\"";const ok=lay.includes(exact)&&!lay.includes(old)&&plan.includes("language-mermaid")&&!plan.includes(old)&&(lay.match(/<script\b/gi)||[]).length===2;process.exit(ok?0:1)'`

2. **T2 — Update D4's conditional regex and tests for the exact predicate.**
   Files: modify `src/docs-pages.ts`, `src/docs-pages.test.ts`.
   Acceptance: `src/docs-pages.ts:171` requires the exact predicate string and closing endif tag;
   fixture (o) removes the new conditional and asserts `D4-no-external`, and also asserts the old
   broad predicate or another marker fails `D4-no-external`; fixtures (a)–(r), the fence counts and
   the real 13-page validation stay green; no rule codes or budgets change.
   verify: `pnpm exec vitest run src/docs-pages.test.ts` (negative control:
   `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` with a non-zero
   matched/passed count)

3. **T3 — Switch the smoke JS expectation to `application/javascript` and sync the historical plan.**
   Files: modify `scripts/check-docs-site.mjs`, `specs/diagrams-render/plan.md` (content-type
   expectations).
   Acceptance: `CONTENT_TYPES[".js"]` is `application/javascript; charset=utf-8`; the `.js` checks
   at lines 142 and 151 require `application/javascript`; the historical plan's content-type text
   and curl expectations say `application/javascript`; no `text/javascript` expectation remains in
   the smoke or historical plan.
   verify: `node -e 'const fs=require("fs");const s=fs.readFileSync("scripts/check-docs-site.mjs","utf8");const p=fs.readFileSync("specs/diagrams-render/plan.md","utf8");const ok=s.includes("application/javascript; charset=utf-8")&&!s.includes("text/javascript")&&p.includes("application/javascript")&&!p.includes("text/javascript");process.exit(ok?0:1)' && node scripts/check-docs-site.mjs`

4. **T4 — Record the work package in `TASKS.md`.**
   File: modify `TASKS.md`.
   Acceptance: new work package rows **12.1–12.4** in the legend format of `TASKS.md:5` (next free
   rows after 11.5 at `TASKS.md:146`); gate outputs recorded as rows pass; no `ready` row remains
   at ship.
   verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
   (exits 0 once rows 12.1–12.4 are done; intermediate failure is expected while rows are open)

5. **T5 — Run the full verification gate and record outputs.**
   Files: modify `TASKS.md` (rows 12.1–12.3 gate outputs).
   Acceptance: Verification commands 1–4 and 6–13 pass (command 5 plain `pnpm test` is recorded as
   the expected baseline semgrep-timeout failure); the final-gate command ends with the green
   `pnpm test --testTimeout=15000` as the LAST test-like command; outputs are pasted into rows
   12.1–12.3.
   verify: `pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && pnpm test --testTimeout=15000`

6. **T6 — Pass the review gate, record its verdict, and close the task gate.**
   Files: modify `TASKS.md` (row 12.4); apply any review findings to the changed files, then re-run
   T5 if bytes change.
   Acceptance: the parent builds the review packet over the plan artefact
   `specs/diagrams-render/plan-fix.md` and the changed files (`TASKS.md` is not included); reviewer
   ends with `REVIEW-VERDICT: ship`; verdict and packet path are recorded in row 12.4, which is
   then marked `done`; editing `TASKS.md` after the verdict is safe because it is neither a code
   extension nor a plan artefact in the review file set; then run the T6 completion step and
   confirm `plan-state --require-complete` exits 0; after merge, run Verification commands 15 and
   16 against <https://simonmak-ascent.github.io/openscan/> as the production test over all 13
   pages (4 diagram + 9 non-diagram, including `plan-docs-pages.html` with 0 scripts).
   verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
