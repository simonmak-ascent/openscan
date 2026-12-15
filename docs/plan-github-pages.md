---
layout: default
title: GitHub Pages landing page plan
description: "Plan for the OpenScan GitHub Pages landing page: dark Ascent-token design, validator and smoke checks."
sitemap: false
---
# Plan — GitHub Pages landing page for OpenScan

**Depth: one area** (the GitHub Pages site under `docs/`).
**Branch:** `docs/github-pages-site`, base `origin/main` at `04edf69`.

## Decision

Replace the plain-markdown landing page with a self-contained, static, zero-JavaScript
landing page and one small stylesheet, validated by a new vitest test and an HTTP smoke check.
No new build step, no dependency, no CI workflow, no change to the other documentation pages.

1. **Deliverable 1 — static landing page.** Delete `docs/index.md` (54 lines of markdown rendered
   in stock Cayman, the legacy landing page `docs/index.md`) and add `docs/index.html` with **no YAML front matter**.
   Jekyll treats a file without front matter as a static file copied verbatim
   (<https://jekyllrb.com/docs/static-files/>: "A static file is a file that does not contain any
   front matter."); the live site is built by Jekyll v3.10.0 (observed 2026-12-15 at
   <https://simonmak-ascent.github.io/openscan/>). Deleting `docs/index.md` removes any collision
   for the `/openscan/` output path. The other pages keep `docs/_config.yml` unchanged
   (`baseurl: /openscan`, `docs/_config.yml:7`; `theme: jekyll-theme-cayman`, `docs/_config.yml:9`).
2. **Deliverable 2 — stylesheet.** Add `docs/assets/site.css` (no front matter → static file),
   linked with the relative URL `assets/site.css`, aligned with the Ascent Partners design tokens
   (semantic-tier `--ap-*` declarations in `:root`, values from the `ascent-shared` repository's
   generated `tokens.css` dark theme, with a provenance comment). It overwrites the
   aborted paper-brief first draft of `docs/assets/site.css` on disk. No external font, script,
   style or tracker; no `@import`; no `url(http…)`.
3. **Deliverable 3 — content validator.** Add `src/docs-site.ts` (pure validator, rule codes V1–V8,
   WCAG contrast helper) and `src/docs-site.test.ts` (vitest). Both are picked up by the existing
   setup: vitest uses its default include with the excludes in `vitest.config.ts:5`, and tsconfig
   includes `src` (`tsconfig.json:16`, see `AGENTS.md:24`). The validator asserts structure,
   content, link resolution, no external assets, contrast and the size budget, and it is proved
   able to fail on known-bad mutated fixtures.
4. **Deliverable 4 — static-serve smoke.** Add `scripts/check-docs-site.mjs`, a `node:http`
   server that emulates the `/openscan/` base path over `docs/` and fetches the page and every
   static asset it references.
5. **Deliverable 5 — state.** Add work package rows 7.1–7.5 to `TASKS.md` using the legend at
   `TASKS.md:5`, and pass the `plan-state.py --require-complete` gate (`TASKS.md:3`).
6. **Size constraint.** Everything under `docs/` is copied into the npm tarball
   (`package.json:24` ships `"docs"`; `src/release/pack-check.ts:77` requires every file under
   `docs/`): budget `docs/index.html` ≤ 16 KiB, `docs/assets/site.css` ≤ 16 KiB, combined ≤ 32 KiB,
   no binary assets.

### Design brief (frontend-design skill loaded)

**Aesthetic direction: dark, minimalist, marketing-driven.** Binding guidelines added by the
operator after plan approval: **dark theme**; **minimalist**; **marketing-driven**; **contains all
the technical information**; **aligned with the Ascent Partners design tokens**; **well
structured**. Rejected on purpose: the earlier warm-paper "audit dossier" brief, neon-on-black
terminal cliché, purple gradients, generic rounded card grids, emoji icons, and any external
webfont (the live Cayman page currently preloads Google Fonts; this page must not).

- **Design tokens (Ascent Partners, semantic tier only).** `docs/assets/site.css` declares
  semantic-tier `--ap-*` custom properties in `:root`, with dark values copied verbatim from the
  generated `:root[data-theme="dark"]` block at
  `~/git/ascent-shared/packages/shared/tokens/tokens.css:130-161`; the file's default `:root` block at
  `~/git/ascent-shared/packages/shared/tokens/tokens.css:5-33` is the light theme and must not be copied,
  with a provenance comment naming that source
  file and the dark theme. Required generated colour variables: `--ap-color-surface-page`,
  `--ap-color-surface-raised`, `--ap-color-text`, `--ap-color-text-body`,
  `--ap-color-text-accent`, `--ap-color-focus` (dark `#5bc8e8`), `--ap-color-teal-button`,
  `--ap-color-white` and `--ap-color-border-subtle` (dark `#3a3a3a` on `#141414` page surface ≈
  1.62:1 — a decorative hairline, not a 3:1 UI boundary and never asserted as one). The nine
  colour tokens must equal the dark-block values: `--ap-color-surface-page: #141414`,
  `--ap-color-surface-raised: #262626`, `--ap-color-text: #f4f4f4`,
  `--ap-color-text-body: #e2e2e2`, `--ap-color-text-accent: #5bc8e8`,
  `--ap-color-focus: #5bc8e8`, `--ap-color-teal-button: #005467`, `--ap-color-white: #ffffff`,
  `--ap-color-border-subtle: #3a3a3a` (snapshot assertions against
  `~/git/ascent-shared/packages/shared/tokens/tokens.css:130-161`; the light `:root` values in
  that same file are not acceptable). Fonts come
  from `--ap-font-heading`, `--ap-font-body` and `--ap-font-accent`; because `ascent-shared`
  declares no monospace font token, the stylesheet adds a recorded local bypass custom property
  `--ap-font-mono` in `:root` with a comment stating it is a local bypass for commands and ledger
  data. Components reference the custom properties only; no raw hex colour appears outside the
  `:root` token block. The old paper-brief tokens ("--paper", "--ink", "--ink-soft", "--rule",
  "--accent", "--serif", "--mono") must not appear.
- **Typography.** Display/heading uses `--ap-font-heading`, body copy `--ap-font-body`, accent
  labels `--ap-font-accent` and commands/ledger data the `--ap-font-mono` local bypass; rules
  append a generic fallback family, with no webfonts and no `@font-face`. The marketing hero uses
  a large tight-leading headline (`clamp()`), small tracked labels, and tabular numerals in data
  rows.
- **Palette and surface.** Dark `--ap-color-surface-page` canvas, `--ap-color-surface-raised`
  panels, `--ap-color-border-subtle` hairlines, and the accent/CTA tokens from the token file
  (primary CTA `--ap-color-teal-button` with `--ap-color-white` text; stamp and scan-sweep line
  use the accent token). No gradients, grain images, glows or heavy shadows; depth comes from the
  two dark surfaces and borders. Contrast is enforced by the validator against the actual dark
  token values: `--ap-color-text`, `--ap-color-text-body` and `--ap-color-text-accent` on both
  surfaces ≥ 4.5:1, `--ap-color-white` on `--ap-color-teal-button` ≥ 4.5:1, and
  `--ap-color-focus` on both surfaces ≥ 3:1. The subtle-border token is a decorative hairline and
  is deliberately not asserted at 3:1. No information is conveyed by colour alone:
  severity/default badges always carry text (`default`, `opt-in`, `needs --allow-active`).
- **Background (CSS only, no images).** Flat dark canvas; structure from token border rules only,
  no images or gradients.
- **Layout.** Max width 1160px, asymmetric rule-bordered grid, hero split roughly 7/5; a single
  narrow breakpoint `@media (max-width: 40rem)` stacks everything cleanly at 360px (tables reflow
  to stacked rows, no horizontal scroll).
- **Header and skip link.** `<header class="site-header">` with wordmark and
  `<nav aria-label="Primary">` (section links + GitHub); `<a class="skip-link" href="#main">` first
  in the body; `<main id="main">`.
- **Hero (the single `<h1>`).** `<h1>OpenScan</h1>` with eyebrow, the one-sentence description
  (local, plugin-driven security scanner; 14 open-source tools; OWASP Top 10:2025; JSON, SARIF and
  PDF), and two CTAs: primary accent button to `#quickstart`, secondary link to `architecture.html`.
- **The one memorable detail — the run-ledger hero panel.** `<aside class="ledger">` is a bordered monospace
  panel listing the eight main-path checkpoints from `docs/architecture.md:36-51` as an ordered
  list: `run-start`, `preflight`, `exec`, `parse`, `normalise`, `dedupe`, `report`, `run-end`;
  a CSS-only `@keyframes scan-sweep` accent caret sweeps down the rows, and a rotated `.stamp`
  ("LOCAL ONLY · 127.0.0.1") sits in an accent border. All motion is inside
  `@media (prefers-reduced-motion: no-preference)` so the default/reduced state is static.
- **Sections (ids, in order).**
  - `#what` — the five points from the legacy landing page `docs/index.md`: one framework over open-source tools,
    one finding schema, OWASP Top 10:2025 mapping, traceable runs, reports (plus the loopback UI).
  - `#tools` — the 15 catalogue entries from `docs/tools.md:8-24` (14 command adapters + `lab`),
    grouped by capability (SAST: semgrep, bandit, njsscan, gosec; secrets: gitleaks, trufflehog;
    dependencies/containers: trivy, osv-scanner, pnpm-audit, grype; IaC: checkov, hadolint;
    DAST: nuclei, zap-baseline; demo: lab). Default markers follow `openscan.config.json:4`
    (semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei, bandit, njsscan); nuclei is
    `default · needs --allow-active`, zap-baseline is `opt-in · needs --allow-active`, lab is
    `--plugin lab`.
  - `#owasp` — the 11 ids and names from `src/core/owasp.ts:3-15` (A01–A10 + LLM01), the statement
    that mapping is via CWE or explicit override and an unmapped finding is counted as unmapped,
    never guessed (as stated in the legacy landing page `docs/index.md`), and "not certified against any standard"
    (`README.md:10-11`).
  - `#quickstart` — command block from the legacy landing page `docs/index.md` and `README.md:33-38`:
    `pnpm install`, `node src/cli.ts doctor`, the lab scan with `--format pdf`,
    `node src/cli.ts serve` at `http://127.0.0.1:3001`, and the npm install path
    `pnpm add -g @simonmak-ascent/openscan` then `openscan doctor`.
  - `#reports` — JSON, SARIF 2.1.0 and deterministic PDF (`docs/architecture.md:97-103`),
    `trace.jsonl` checkpoints, the read-only loopback UI requiring `x-openscan-request: 1`
    (`AGENTS.md:80-84`), `--fail-on` with exit code `2` at/above the threshold, `0` otherwise and
    `1` for usage/run error (`README.md:65-66`), and the DAST `--allow-active` guard
    (`README.md:69`, `AGENTS.md:59`).
  - `#docs` — all seven rendered doc pages (`architecture.html`, `tools.html`, `plugins.html`,
    `openscan-design.html`, `openscan-v2-addendum.html`, `openscan-release-plan.html`,
    `release.html`) plus GitHub README, CONTRIBUTING, SECURITY, CHANGELOG and LICENSE, the npm
    package <https://www.npmjs.com/package/@simonmak-ascent/openscan>, and OWASP Top 10:2025
    <https://owasp.org/Top10/2025/>. This preserves every outbound link of the legacy landing page `docs/index.md`.
  - Footer — MIT licence, "not certified against any standard", and the lab warning that
    `targets/owasp-lab/` is for learning only and must never be deployed (`AGENTS.md:104-106`).
- **No JavaScript at all** (no `<script>` tag) and **relative URLs only**: `assets/site.css`,
  `architecture.html`, `tools.html`, etc. A root-absolute `/assets/...` is forbidden because the
  site lives under `/openscan/`.
- **Accessibility.** `<html lang="en">`, meta viewport and description, landmarks
  (`header`/`nav`/`main`/`footer`), one `h1`, ordered headings, `:focus-visible` outline
  (`3px solid var(--ap-color-focus)`, offset 3px), skip link, text-labelled badges, table/list semantics
  with captions where tables are used, responsive at 360px.

Out of scope and explicitly unchanged: application/CLI/library code, `targets/owasp-lab/`,
`package.json` (and so no dependency change), `docs/_config.yml`, other `docs/*.md` pages,
`compliance.json`, CI workflows, npm publishing, GitHub repository metadata.

## Open questions

1. **Will GitHub Pages' legacy Jekyll serve a no-front-matter `docs/index.html` at `/openscan/`
   and copy `docs/assets/site.css`?** Answered for the file contract: Jekyll classifies files
   without front matter as static files (<https://jekyllrb.com/docs/static-files/>), and the live
   site is Jekyll v3.10.0 (observed 2026-12-15 at <https://simonmak-ascent.github.io/openscan/>).
   The **post-merge GitHub Pages build is unverified** here; settle it after merge with
   `curl -fsS https://simonmak-ascent.github.io/openscan/ | grep -c 'class="ledger"'` (≥ 1).
2. **Do the markdown docs render at `*.html`?** Answered: the live sitemap
   <https://simonmak-ascent.github.io/openscan/sitemap.xml> (observed 2026-12-15) lists the root
   plus `architecture.html`, `openscan-design.html`, `openscan-release-plan.html`,
   `openscan-v2-addendum.html`, `plugins.html`, `release.html`, `tools.html` (7 doc pages + root =
   8 URLs).
3. **Does deleting `docs/index.md` break `pnpm run check:pack`?** Answered: pack-check computes the
   required docs list from the working tree at run time,
   ``...listFiles(path.join(root, "docs")).map((rel) => `docs/${rel}`),`` at
   `src/release/pack-check.ts:77`, and `package.json:24` ships `"docs"`. New files under `docs/`
   are picked up; the deleted file is no longer required. Settled by `pnpm run check:pack` in T5.
4. **Does any existing test or config hard-code the docs landing page or docs file list?**
   Answered by repo grep: only `src/release/pack-check.ts:77` and a comment at
   `src/core/findings.ts:92` match `docs/`; no test reads `docs/index.md` or `docs/index.html`.
   Settled by `pnpm test --testTimeout=15000` in T5, run after the plain `pnpm test` baseline
   record (which fails only on the pre-existing semgrep 5 s timeout).
5. **Do the existing vitest and tsconfig setups include new files `src/docs-site.ts` and
   `src/docs-site.test.ts`?** Answered: `vitest.config.ts:4-6` sets only `exclude` (default
   include applies) and `tsconfig.json:16` has `"include": ["src", "plugins", "templates",
   "vitest.config.ts"]`; `src/vitest-config.test.ts:5-9` only asserts the `exclude` entries and
   is unaffected.
6. **Can the local workflow preview the Jekyll build?** **Unverified**: there is no CI workflow
   (`AGENTS.md:12`), Jekyll was not run in planning (no shell in this role), and no local Jekyll
   dependency exists. Settle with the HTTP smoke (static serving under `/openscan/`) plus the
   post-merge `curl` in Q1 and one existing page check such as
   `curl -fsS https://simonmak-ascent.github.io/openscan/tools.html`.
7. **What is the review packet file set, and is `TASKS.md` in it?** Answered from the review-gate
   plugin: the packet is over the dirty code files (`.html`, `.css`, `.ts`, `.mjs`; the code
   extension list is at `~/.config/opencode/plugins/review-gate/index.ts:102-110`) plus the plan
   artefact named in the reviewer brief, while `TASKS.md` is excluded as a plan artefact
   (`~/.config/opencode/plugins/review-gate/plan-artefacts.ts:57`). `TASKS.md` is not a code file
   and the deleted `docs/index.md` is a `.md` file, so neither is passed to the review-packet file argument. The packet
   command names `docs/index.html`, `docs/assets/site.css`, `src/docs-site.ts`,
   `src/docs-site.test.ts`, `scripts/check-docs-site.mjs` and `docs/plan-github-pages.md`, and the
   brief names `docs/plan-github-pages.md`. Including `TASKS.md` would change the tree hash and
   the dispatch would be refused.

## File-by-file change list

| path | action | change (identifiers, not bodies) | why |
|---|---|---|---|
| `docs/index.md` | delete | its content and every outbound link move into `docs/index.html` | remove collision with static `index.html` at `/openscan/` |
| `docs/index.html` | new | static page, no front matter, ≤ 16 KiB; `<html lang="en">`, meta viewport/description, `<link rel="canonical" href="https://simonmak-ascent.github.io/openscan/">` (metadata, exempt from V2), `<link rel="stylesheet" href="assets/site.css">`; `.skip-link` → `#main`; `<header class="site-header">`, `<nav aria-label="Primary">`, `<main id="main">`, `<footer>`; one `<h1>OpenScan</h1>`; `.hero`, `<aside class="ledger">` (8 checkpoints), `.stamp`, sections `#what`, `#tools`, `#owasp`, `#quickstart`, `#reports`, `#docs`; no `<script>`; relative URLs only | the new landing page |
| `docs/assets/site.css` | new (overwrites the aborted paper-brief first draft on disk) | no front matter, ≤ 16 KiB; semantic-tier `--ap-*` declarations in `:root` copied from the `ascent-shared` generated `tokens.css` dark values, with a provenance comment: `--ap-color-surface-page`, `--ap-color-surface-raised`, `--ap-color-text`, `--ap-color-text-body`, `--ap-color-text-accent`, `--ap-color-focus` (`#5bc8e8`), `--ap-color-teal-button`, `--ap-color-white`, `--ap-color-border-subtle` (`#3a3a3a`, decorative hairline), `--ap-font-heading`, `--ap-font-body`, `--ap-font-accent`, and the documented local bypass `--ap-font-mono` for commands and ledger data (comment: `ascent-shared` declares no monospace font token); no legacy token names "--paper"/"--ink"/"--ink-soft"/"--rule"/"--accent"/"--serif"/"--mono", no raw hex outside `:root`, no `@font-face`/webfonts; dark canvas and raised-surface styling, hairline token borders; `.hero`, `.ledger`, `.stamp`, `@keyframes scan-sweep`, `.btn-primary`, `.badge`, `.tool-grid`, `.owasp-list`, `.cmd`, `.doc-links`; `:focus-visible` using `--ap-color-focus`; `@media (prefers-reduced-motion: no-preference)` and `reduce`; `@media (max-width: 40rem)`; no `http`, no `@import`, no `url(` | dark, minimalist, marketing-driven styling aligned with Ascent Partners tokens |
| `src/docs-site.ts` | new | pure validator: `validateDocsSite(input: DocsSiteInput): string[]` with rule codes `V1-structure`, `V2-no-external` (matches `(?:https?:)?//` on script/img/source/iframe and asset-bearing `<link>` tags, scanning every whitespace-separated `rel` token; `link[rel=canonical]` exempt as metadata), `V3-relative-refs` (rejects leading `/` and protocol-relative `//`), `V4-links`, `V5-content`, `V6-contrast`, `V7-css`, `V8-budget`; exported helper `contrastRatio(a: string, b: string): number`; imports only `node:*`; erasable TypeScript (no enums/namespaces/parameter properties, `AGENTS.md:25-27`) | testable contract for page and CSS |
| `src/docs-site.test.ts` | new | vitest: real `docs/index.html` + `docs/assets/site.css` validate with zero issues; `docs/index.md` absent; each mutated known-bad fixture yields its rule code; contrast and size checks | the proof that can fail |
| `scripts/check-docs-site.mjs` | new | `node:http` + `node:fs`, no deps; binds `127.0.0.1:0`; `/` redirects to `/openscan/`; `/openscan/` serves `docs/index.html`; `/openscan/assets/*` serves `docs/assets/*` with correct content type, with containment requiring the directory separator (`assetsDir + sep`, `docsDir + sep`) rather than a bare string prefix; fetches index and every local static ref (does not skip `//` refs), maps doc `.html` links to `.md`; exits 1 on any miss, prints `docs-site smoke: ok` | local static-serve smoke under the baseurl |
| `TASKS.md` | modify | new section `## Work package 2026-12-15 · GitHub Pages landing page` with rows 7.1–7.5 using the legend at `TASKS.md:5`, gate outputs recorded when done, no `ready` row left at ship | state tracking |
| `docs/plan-github-pages.md` | new | this plan | artefact |

Explicitly not changed: `docs/_config.yml`, `package.json`, `docs/tools.md`,
`docs/architecture.md`, `docs/plugins.md`, the other `docs/*.md` pages, `compliance.json`,
`vitest.config.ts`, `tsconfig.json`.

## Test plan

**Validator (`src/docs-site.ts`, exercised by `src/docs-site.test.ts`).**

- `V1-structure`: `<html lang="en">`, exactly one `<h1`, tags `header`/`nav`/`main`/`footer`,
  `main` has `id="main"`, a skip link with `href="#main"`, required section ids `what`, `tools`,
  `owasp`, `quickstart`, `reports`, `docs`.
- `V2-no-external`: no `<script` in the HTML; no `href`/`src` matching `(?:https?:)?//` — both
  absolute `http(s)://` and protocol-relative `//` references — on `<script>`, `<img>`, `<source>`,
  `<iframe>`, or any asset-bearing `<link>` whose `rel` contains a matching token; every
  whitespace-separated `rel` token is scanned (so `rel="alternate stylesheet"` with an absolute or
  protocol-relative URL is caught); `link[rel=canonical]` is explicitly exempt because it is
  metadata, not a fetched resource; CSS contains no `http`, no `@import`, no `url(`.
- `V3-relative-refs`: every local `href`/`src` rejects a leading `/` and protocol-relative `//`
  (reported as a root-absolute reference; `//` is not skipped); fragment-only refs must
  target an existing `id`; a `.html` local ref must have either that file under `docs/` or its
  source `.md` under `docs/`; any other local ref (e.g. `assets/site.css`) must resolve to an
  existing file under `docs/`.
- `V4-links`: required outbound URLs present: `https://github.com/simonmak-ascent/openscan`,
  `https://www.npmjs.com/package/@simonmak-ascent/openscan`,
  `https://owasp.org/Top10/2025/`, the GitHub blob paths for `README.md`, `CONTRIBUTING.md`,
  `SECURITY.md`, `CHANGELOG.md`, `LICENSE`, and the seven local doc-page links listed in Decision.
- `V5-content`: all 15 tool ids (semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei,
  bandit, gosec, njsscan, trufflehog, grype, checkov, hadolint, zap-baseline, lab); all 11 OWASP
  ids A01–A10 and LLM01 with their names from `src/core/owasp.ts:3-15`; JSON, SARIF, PDF,
  `trace.jsonl`, `x-openscan-request: 1`; `--fail-on` with its exit codes (`0`, `2` at/above the
  threshold, `1` usage/run error); `--allow-active` for the DAST guard; quick-start strings
  `pnpm add -g @simonmak-ascent/openscan`, `openscan doctor`, `node src/cli.ts scan`,
  `node src/cli.ts serve`; `not certified`, `never be deployed`, `MIT licence`; the five `#what`
  points.
- `V6-contrast`: parse the real generated dark token values from `:root` and compute WCAG
  relative-luminance contrast. **Dark-value snapshot assertions:** the nine colour tokens parse
  to exactly the generated `:root[data-theme="dark"]` values at
  `~/git/ascent-shared/packages/shared/tokens/tokens.css:130-161` — `--ap-color-surface-page:
  #141414`, `--ap-color-surface-raised: #262626`, `--ap-color-text: #f4f4f4`,
  `--ap-color-text-body: #e2e2e2`, `--ap-color-text-accent: #5bc8e8`,
  `--ap-color-focus: #5bc8e8`, `--ap-color-teal-button: #005467`, `--ap-color-white: #ffffff`,
  `--ap-color-border-subtle: #3a3a3a` (the light `:root` values at
  `~/git/ascent-shared/packages/shared/tokens/tokens.css:5-33` pass the
  ratios below, so this exact-value snapshot is what proves the dark theme was used). Then assert
  `--ap-color-text`, `--ap-color-text-body` and `--ap-color-text-accent` on **both**
  `--ap-color-surface-page` and `--ap-color-surface-raised` ≥ 4.5; assert `--ap-color-white` on
  `--ap-color-teal-button` ≥ 4.5 (primary CTA pairing); assert `--ap-color-focus` on
  `--ap-color-surface-page` and `--ap-color-surface-raised` ≥ 3.
  **Do not assert `--ap-color-border-subtle` ≥ 3**: its real dark value `#3a3a3a` on
  `--ap-color-surface-page` `#141414` computes to ≈ 1.62:1 — it is a decorative hairline, not a
  3:1 UI boundary.
- `V7-css`: CSS declares semantic-tier `--ap-*` tokens in `:root` —
  `--ap-color-surface-page`, `--ap-color-surface-raised`, `--ap-color-text`,
  `--ap-color-text-body`, `--ap-color-text-accent`, `--ap-color-focus`,
  `--ap-color-teal-button`, `--ap-color-white`, `--ap-color-border-subtle`,
  `--ap-font-heading`, `--ap-font-body`, `--ap-font-accent` — with a provenance comment naming
  `ascent-shared` and `tokens.css`; it accepts the recorded local bypass `--ap-font-mono` in
  `:root` when accompanied by a comment stating `ascent-shared` declares no monospace font token
  (local bypass for commands and ledger data); rules using font tokens include generic fallbacks;
  no webfont and no `@font-face`; no legacy
  legacy token name ("--paper"/"--ink"/"--ink-soft"/"--rule"/"--accent"/"--serif"/"--mono") appears; no raw hex
  colour appears outside the `:root` declaration block; CSS contains `:focus-visible`,
  `prefers-reduced-motion`, a `@media` narrow breakpoint; `docs/index.md` does not exist.
- `V8-budget`: byte length of `docs/index.html` ≤ 16 384, `docs/assets/site.css` ≤ 16 384,
  combined ≤ 32 768.

**Known-bad fixture proof.** The test builds in-memory copies of the real HTML/CSS and mutates
them, asserting the validator returns the matching rule code, so a validator that stops detecting
defects fails the suite: (a) add a second `<h1>` → `V1-structure`; (b) replace `assets/site.css`
with `/assets/site.css` or a doc link with `/openscan/tools.html` → `V3-relative-refs`;
(c) point a local link at `missing-page.html` → `V3-relative-refs`; (d) inject
`<script src="https://cdn.example/x.js">` or a Google Fonts `<link>` → `V2-no-external`;
(e) remove `hadolint` or an OWASP id → `V5-content`; (f) strip the `prefers-reduced-motion`
block → `V7-css`; (g) set `--ap-color-surface-page` equal to the `--ap-color-text` value →
`V6-contrast`; (h) pad the CSS beyond 16 KiB → `V8-budget`; (i) reintroduce a legacy "--paper"
declaration or a raw hex colour in a component rule → `V7-css`; (j) remove the comment on the
`--ap-font-mono` local bypass or add an `@font-face` → `V7-css`; (k) substitute the light default
`:root` colour values from `~/git/ascent-shared/packages/shared/tokens/tokens.css:5-33`
(`--ap-color-surface-page: #ffffff`, `--ap-color-text: #000000`, `--ap-color-text-body: #3c3c3c`,
`--ap-color-text-accent: #005467`, `--ap-color-focus: #005467`, etc.) → `V6-contrast`, proving the
dark-value snapshot rejects the light block even though its contrast ratios pass; (l) a
protocol-relative stylesheet `<link href="//cdn.example/site.css">` or `<img src="//cdn.example/x.png">`
→ `V2-no-external`; (m) `<link rel="alternate stylesheet" href="https://cdn.example/site.css">`
→ `V2-no-external`; (n) a protocol-relative doc link `href="//example.test/tools.html"` →
`V3-relative-refs`. The fixture tests are wrapped in
`describe("rejects the known-bad fixtures", …)` (or titles containing that exact phrase), so the
negative control is the filter `pnpm exec vitest run src/docs-site.test.ts -t "rejects the known-bad fixtures"`;
its recorded output must show a non-zero matched/passed test count (one per fixture) and exit 0.
A fixture for the canonical exemption is also included: a `<link rel="stylesheet" href="https://fonts.googleapis.com/...">`
is rejected by `V2-no-external`, while the real canonical `<link rel="canonical" href="https://simonmak-ascent.github.io/openscan/">`
is accepted.

**Static-serve smoke.** `scripts/check-docs-site.mjs` fails if `/openscan/` does not return 200
HTML with one `<h1>`, if `/openscan/assets/site.css` does not return 200 with a CSS content type,
if `/` does not redirect to `/openscan/`, or if any referenced local static file is missing. It
does not skip protocol-relative `//` refs (they fail as non-local/root-absolute). Path containment
requires the directory separator (`assetsDir + sep` and `docsDir + sep`) rather than a bare string
prefix, so sibling paths sharing a prefix cannot be served. It maps the seven doc `.html` links to
their existing `.md` sources (Jekyll renders them live, as observed in the sitemap).

**Regression.** `pnpm test --testTimeout=15000` runs the new test alongside the existing
suite; `pnpm typecheck`, `pnpm --filter owasp-lab test`, `pnpm test:e2e` and `pnpm run check:pack`
prove no collateral breakage (in particular that the npm tarball still carries exactly the
working-tree `docs/` files). **Pre-existing baseline on `origin/main` in this worktree:** `pnpm test`
fails one of 231 tests before this change — `plugins/semgrep/index.test.ts` › `pins the installed
binary's version command` takes about 6.5 s here and exceeds vitest's 5 s default
(`TestTimeoutError` at 5000 ms); the same file passes under the diagnostic
`pnpm exec vitest run plugins/semgrep/index.test.ts --testTimeout=15000` (3 passed). Fixing that
test is an orthogonal change and is out of scope. **Run order matters for the review gate:**
`pnpm` is recognised as a test run only when the first non-flag argument is `test` or `run test*`
(`~/.config/opencode/plugins/_lib/gates/evidence.ts:54-95`), so `pnpm exec vitest run` is not
recognised; and only the last test-like shell command is kept as test evidence
(`~/.config/opencode/plugins/review-gate/index.ts:1500-1507`). Therefore the plain `pnpm test`
baseline run (failing only on the pre-existing semgrep timeout) is run FIRST for the record, and
the green `pnpm test --testTimeout=15000` final gate is the LAST test-like command. The parent
observed that green invocation on `origin/main` before the new test file exists:
`Test Files 51 passed (51)`, `Tests 223 passed | 8 skipped (231)`; the new `src/docs-site.test.ts`
adds to those counts. The standalone semgrep diagnostic is only baseline evidence and must not be
the final test-like command.

**Manual check outside the gate.** At a 360px viewport the page stacks to one column with no
horizontal scroll; the CSS breakpoint is asserted by `V7-css`, and visual confirmation can be done
in a browser without being part of the required gate.

## Verification commands

| # | command | expected |
|---|---|---|
| 1 | `pnpm exec vitest run src/docs-site.test.ts` | all validator tests pass (real site valid + fixtures rejected) |
| 2 | `pnpm exec vitest run src/docs-site.test.ts -t "rejects the known-bad fixtures"` | negative control passes with a non-zero matched/passed count (one per fixture): every mutated fixture produces its rule code |
| 3 | `node scripts/check-docs-site.mjs` | prints `docs-site smoke: ok`, exit 0 |
| 4 | `pnpm test --testTimeout=15000` | full root vitest suite green, 0 failed / 8 skipped; parent-observed on `origin/main` before the new test file: `Test Files 51 passed (51)`, `Tests 223 passed | 8 skipped (231)`; the new `src/docs-site.test.ts` adds to those counts. Run the plain `pnpm test` baseline FIRST for the record (fails only on the pre-existing semgrep 5 s timeout, baseline-observed-on-`origin/main`) and keep this green run as the LAST test-like command so the review gate's observed evidence is the green run |
| 5 | `pnpm typecheck` | `tsc --noEmit` clean |
| 6 | `pnpm --filter owasp-lab test` | 21 lab tests pass |
| 7 | `node src/cli.ts plugins validate templates/plugin` | template manifest valid |
| 8 | `node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json` | exit 0, report written |
| 9 | `pnpm test:e2e` | offline release end-to-end check passes |
| 10 | `pnpm run check:pack` | `pack-check: ok (...)` — new `docs/` files present, no forbidden content |
| 11 | `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | run at **T6**, after row 7.5 is marked `done` with the verdict recorded: exit 0 (all rows 7.1–7.5 done; at T5 row 7.5 is still open, so this step is not part of T5) |
| 12 | `python3 ~/.config/opencode/bin/review-packet.py --base origin/main --file docs/index.html --file docs/assets/site.css --file src/docs-site.ts --file src/docs-site.test.ts --file scripts/check-docs-site.mjs --file docs/plan-github-pages.md` | packet path printed; the reviewer brief names `docs/plan-github-pages.md`; reviewer then ends with `REVIEW-VERDICT: ship` (`TASKS.md` and the deleted `docs/index.md` are not in the packet file set) |

**Final gate — T5 command (ends at the smoke check; uses the green `pnpm test --testTimeout=15000` invocation from row 4 as the LAST test-like command):**

Run the plain `pnpm test` baseline FIRST for the record (pre-existing semgrep 5 s timeout only), then:

```bash
pnpm test --testTimeout=15000 && pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs
```

**T6 completion step (after the reviewer verdict is recorded and row 7.5 is marked `done`):**

```bash
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| GitHub Pages build does not serve the static `index.html` as expected, or the page renders broken after merge | Jekyll static-file behaviour sourced from Jekyll docs; HTTP smoke emulates the `/openscan/` base path; post-merge `curl` check in Open question 1 | restore the old landing page and remove the new page/assets: `git checkout origin/main -- docs/index.md` then `git rm docs/index.html docs/assets/site.css`; the seven other doc pages were never touched and stay live |
| Deleting `docs/index.md` loses content or an outbound link | every old section and link is enumerated in the Decision and asserted by `V4-links` / `V5-content` | revert the commit or restore `docs/index.md` as above |
| New files bloat the npm tarball or break `check:pack` | V8 combined budget ≤ 32 KiB; no binary assets; `pnpm run check:pack` in the final gate | delete the new `docs/` files (or revert the commit) and re-run `pnpm run check:pack` |
| Accidental external request, tracker or JS breaks the offline/no-JS promise (including protocol-relative `//` URLs and multi-token `rel` values) | `V2-no-external` forbids `<script>` and external/protocol-relative assets, scanning every whitespace-separated `rel` token; `V3-relative-refs` rejects `/` and `//`; the smoke script does not skip `//` refs and enforces separator-aware path containment; CSS forbids `http`/`@import`/`url(` | revert the offending HTML/CSS lines; validator goes green again |
| Contrast or focus regressions | `V6-contrast` computes WCAG ratios from the dark semantic `--ap-*` tokens; `V7-css` asserts `:focus-visible`; badges carry text labels | revert the CSS token/rule change |
| Aborted paper-brief `docs/assets/site.css` draft, legacy tokens or off-token raw hexes survive into the page | T1 overwrites the file completely; `V7-css` rejects legacy token names "--paper"/"--ink"/"--serif", raw hexes outside `:root` and missing provenance; `V6-contrast` checks the dark token values | overwrite `docs/assets/site.css` again from the token source and re-run the validator |
| Light `:root` token values are copied instead of the dark block and still pass contrast ratios | `V6-contrast` snapshot-asserts the nine colour tokens equal the generated `:root[data-theme="dark"]` values (`~/git/ascent-shared/packages/shared/tokens/tokens.css:130-161`), and fixture (k) proves the light block fails | replace the token block with the dark values and re-run the validator |
| Relative URLs break if the site is not at one fixed path | no root-absolute URLs anywhere; smoke mounts the page at `/openscan/` | change links back to relative paths; these are relative by design (`assets/site.css`, `tools.html`) |
| Review gate: editing after review voids the ship verdict | run the reviewer last; if findings require edits, re-run the final gate and re-review the new bytes | apply findings, regenerate the packet, re-review until `REVIEW-VERDICT: ship` |
| `docs/plan-github-pages.md` becomes another rendered public page (like the three existing plan pages in the sitemap) | accepted, consistent with existing plans; not a link target required by the page | none needed; if undesired later, exclude plans from Jekyll in a separate change |
| Review packet accidentally includes `TASKS.md` or the deleted markdown and changes the tree hash, refusing dispatch | packet command names only the dirty code files and `docs/plan-github-pages.md`; recording the verdict in `TASKS.md` after review is safe because `TASKS.md` is neither a code extension nor a plan artefact in the review file set | drop the extra review-packet "--file" argument and regenerate the packet |

## Tasks

1. **T1 — Replace the landing markdown with the static page and stylesheet.**
   Files: delete `docs/index.md`; create `docs/index.html`; overwrite `docs/assets/site.css`
   (replacing the aborted paper-brief first draft on disk).
   Acceptance: the Design brief is implemented exactly (dark, minimalist, marketing-driven page
   using the semantic-tier `--ap-*` declarations copied from the generated dark block
   `:root[data-theme="dark"]` at `~/git/ascent-shared/packages/shared/tokens/tokens.css:130-161`
   (not the light default `:root` block), with a provenance comment — `--ap-color-surface-page`,
   `--ap-color-surface-raised`, `--ap-color-text`, `--ap-color-text-body`,
   `--ap-color-text-accent`, `--ap-color-focus`, `--ap-color-teal-button`, `--ap-color-white`,
   `--ap-color-border-subtle`, `--ap-font-heading`, `--ap-font-body`, `--ap-font-accent` — plus
   the commented local bypass `--ap-font-mono` for commands and ledger data; no legacy
   legacy token names "--paper"/"--ink"/"--serif", no raw hex outside `:root`, no webfonts/`@font-face`;
   `<aside class="ledger">` — exact attribute `class="ledger"` — with eight checkpoints and
   `.stamp`, sections `#what`/`#tools`/`#owasp`/`#quickstart`/`#reports`/`#docs`, 15 tools,
   11 OWASP ids, three report formats, `--fail-on` with its `0`/`2`/`1` exit codes, `--allow-active`
   for the DAST guard, links from old `docs/index.md` preserved, `not certified`, lab warning,
   MIT); single `<h1>`, landmarks, skip link to `#main`, `:focus-visible` using
   `--ap-color-focus`, `prefers-reduced-motion` guard, 360px media query; no `<script>`, no
   external or protocol-relative (`//`) assets (including multi-token `rel` values), no
   root-absolute or protocol-relative URLs; each file ≤ 16 KiB.
   verify: `node -e 'const fs=require("fs");const h=fs.readFileSync("docs/index.html","utf8");const c=fs.readFileSync("docs/assets/site.css","utf8");const ids=["semgrep","gitleaks","trivy","osv-scanner","pnpm-audit","nuclei","bandit","gosec","njsscan","trufflehog","grype","checkov","hadolint","zap-baseline","lab"];const owasp=["A01","A02","A03","A04","A05","A06","A07","A08","A09","A10","LLM01"];const ok=!fs.existsSync("docs/index.md")&&(h.match(/<h1[ >]/g)||[]).length===1&&!h.includes("<script")&&!/(?:href|src)="\//.test(h)&&["id=\"main\"","class=\"skip-link\"","class=\"ledger\"","assets/site.css","id=\"what\"","id=\"tools\"","id=\"owasp\"","id=\"quickstart\"","id=\"reports\"","id=\"docs\"","not certified","never be deployed","MIT"].every(s=>h.includes(s))&&ids.every(s=>h.includes(s))&&owasp.every(s=>h.includes(s))&&c.includes(":focus-visible")&&c.includes("prefers-reduced-motion")&&(c.match(/--ap-[a-z0-9-]+:/g)||[]).length>=8&&c.includes("ascent-shared")&&c.includes("tokens.css")&&!c.includes("--paper")&&!c.includes("--ink")&&!c.includes("--serif")&&Buffer.byteLength(h)<=16384&&Buffer.byteLength(c)<=16384;process.exit(ok?0:1)'`

2. **T2 — Add the validator module and its tests.**
   Files: create `src/docs-site.ts` and `src/docs-site.test.ts`.
   Acceptance: `validateDocsSite` implements `V1-structure` through `V8-budget` (with
   `V2-no-external` matching `(?:https?:)?//` on script/img/source/iframe and asset-bearing
   `<link>` tags while scanning every whitespace-separated `rel` token, `link[rel=canonical]`
   exempt, and `V3-relative-refs` rejecting leading `/` and `//`) and `contrastRatio`; the test file asserts the real
   page and CSS produce zero issues, asserts `docs/index.md` is absent, wraps the fixture tests in
   `describe("rejects the known-bad fixtures", …)` (or titles containing that exact phrase), tests
   each known-bad fixture listed in the Test plan, and checks the contrast and byte budgets.
   TypeScript follows the repo settings (`strict`, `verbatimModuleSyntax` type-only imports,
   erasable syntax).
   verify: `pnpm exec vitest run src/docs-site.test.ts` (then the negative control:
   `pnpm exec vitest run src/docs-site.test.ts -t "rejects the known-bad fixtures"`, whose recorded
   output must show a non-zero matched/passed test count)

3. **T3 — Add the static-serve smoke script.**
   File: create `scripts/check-docs-site.mjs`.
   Acceptance: no third-party imports; server on `127.0.0.1` ephemeral port; `/` redirects to
   `/openscan/`; serves `docs/index.html` at `/openscan/` and `docs/assets/*` under
   `/openscan/assets/`; path containment requires the directory separator (`assetsDir + sep` and
   `docsDir + sep`), not a bare string prefix; does not skip protocol-relative `//` local refs;
   asserts 200 and content types for the page, CSS and every local static
   reference; maps the seven doc `.html` links to existing `.md` files; prints
   `docs-site smoke: ok` and exits 0, exits 1 with a named message otherwise.
   verify: `node scripts/check-docs-site.mjs`

4. **T4 — Record the work package in `TASKS.md`.**
   File: modify `TASKS.md`.
   Acceptance: new section `## Work package 2026-12-15 · GitHub Pages landing page` with rows
   7.1–7.5 in the legend format of `TASKS.md:5`; rows 7.1–7.3 record the T1–T3 gate outputs as
   they pass; rows 7.4–7.5 become `done` only with their recorded gate output at T5/T6; no `ready`
   row remains at ship.
   verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
   (exits 0 once rows 7.1–7.5 are done; intermediate failure is the expected signal while rows
   are still open)

5. **T5 — Run the full verification gate and record outputs.**
   Files: modify `TASKS.md` (rows 7.1–7.4 gate outputs).
   Acceptance: every command in the Verification commands table (1–10) passes; the plain `pnpm
   test` baseline run (failing only on the pre-existing semgrep 5 s timeout) is run FIRST for the
   record, and the green `pnpm test --testTimeout=15000` final-gate command is the LAST
   test-like command and exits 0 ending at `node scripts/check-docs-site.mjs` (row 11 is the T6
   completion step and is deliberately not part of T5, because row 7.5 cannot be `done` before
   T6); the parent-observed green output on `origin/main` before the new test file is `Test Files
   51 passed (51)`, `Tests 223 passed | 8 skipped (231)` and the new test adds to those counts;
   output is pasted into row 7.4 (and the smoke/test output into rows 7.2–7.3).
   verify: `pnpm test --testTimeout=15000 && pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs`

6. **T6 — Pass the review gate, record its verdict, and close the task gate.**
   Files: modify `TASKS.md` (row 7.5); apply any review findings to the changed files, then re-run
   T5 if bytes change.
   Acceptance: packet generated over the dirty code files and `docs/plan-github-pages.md` only
   (`TASKS.md` is not passed as a review-packet "--file" argument); the reviewer brief names `docs/plan-github-pages.md`;
   `reviewer` subagent returns `REVIEW-VERDICT: ship` over the final bytes; the verdict and packet
   path are recorded in row 7.5, which is then marked `done`; editing `TASKS.md` after the
   reviewer verdict is safe because `TASKS.md` is neither a code extension nor a plan artefact in
   the review file set; after row 7.5 is `done`, run the T6 completion step and confirm
   `plan-state --require-complete` exits 0; no code-style edits after the ship verdict (any
   further edit requires re-review).
   verify: `python3 ~/.config/opencode/bin/review-packet.py --base origin/main --file docs/index.html --file docs/assets/site.css --file src/docs-site.ts --file src/docs-site.test.ts --file scripts/check-docs-site.mjs --file docs/plan-github-pages.md && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
