---
layout: default
title: Docs pages aligned to the landing page tokens
description: "Plan for aligning the OpenScan docs pages with the landing page tokens: layout, stylesheet, validator and smoke checks."
sitemap: false
---
# Plan — align the GitHub Pages docs sub-pages with the landing page design tokens

**Depth: one area** (the GitHub Pages docs pages under `docs/`).
**Branch:** `docs/align-docs-pages`, base `origin/main` at `69c7eb4`.

## Decision

Replace the Cayman theme with a local Jekyll layout (`docs/_layouts/default.html`) and one small
stylesheet (`docs/assets/docs.css`) that consumes the same dark Ascent Partners `--ap-*` tokens as
`docs/index.html` / `docs/assets/site.css`. Add YAML front matter (`layout: default`, `title`) to
the nine rendered `docs/*.md` pages (including this plan page, `docs/plan-docs-pages.md`);
leave their bodies unchanged except for escaping this plan page's literal Liquid snippets so
Jekyll renders them verbatim. Remove `theme:` from
`docs/_config.yml` and keep `baseurl: /openscan`, `url`, `title`, `description`, `lang` and
`plugins: [jekyll-sitemap]`.

Why this is the smallest coherent change:

1. **The defect is the theme, not the markdown.** The live `tools.html` page (observed 2026-12-15 at
   <https://simonmak-ascent.github.io/openscan/tools.html>) is rendered by Jekyll v3.10.0 with
   Cayman: a Google Fonts preload, `<meta name="theme-color" content="#157878">`,
   `/openscan/assets/css/style.css`, and two `<h1>` elements (Cayman's `project-name` plus the
   markdown heading). The markdown bodies are already well structured (every one of the 9
   `docs/*.md` files starts with a `# Heading`, e.g. `docs/tools.md` heading, and none has front
   matter); rewriting them is unnecessary. The live sitemap
   <https://simonmak-ascent.github.io/openscan/sitemap.xml> lists 9 URLs: the root plus 8 rendered
   doc pages (`architecture`, `openscan-design`, `openscan-release-plan`, `openscan-v2-addendum`,
   `plan-github-pages`, `plugins`, `release`, `tools`); this change adds the ninth rendered
   markdown page `docs/plan-docs-pages.md`, so the post-merge sitemap has 10 URLs (the root plus 9
   doc pages).
2. **Local layout, theme removed.** Cayman cannot be constrained to the dark tokens, a single `h1`,
   relative asset URLs and zero external requests without overriding its own output. A standard
   Jekyll layout in `docs/_layouts/default.html` selected by `layout: default` front matter, with
   `theme:` removed from `docs/_config.yml`, keeps the same `<name>.html` URLs, the same
   `jekyll-sitemap` plugin, and zero external assets. `docs/index.html` has no front matter (starts
   with `<!doctype html>` at `docs/index.html:1`) and stays a verbatim static page — it is not
   modified.
3. **Tokens are consumed, never duplicated.** `docs/assets/site.css:12-48` already declares the
   dark `:root` `--ap-*` tokens (snapshot-asserted by `src/docs-site.ts:91-114`). The layout links
   `assets/site.css` first and `assets/docs.css` second; `docs/assets/docs.css` contains no raw hex,
   no `:root` token declarations, no `http`, no `@import`, no `url(` and no `@font-face` — only
   `var(--ap-...)` references to tokens that exist in `docs/assets/site.css` (V7 rules in `src/docs-site.ts:302-337`
   keep `docs/assets/site.css` honest).
4. **Zero JavaScript, no external requests, relative URLs only.** No `<script>`, no protocol-relative
   or absolute asset references (including any whitespace-separated `rel` token on a `<link>`), and
   every local `href`/`src` relative (no leading `/`, no `//`). The raw `mermaid` fences in
   `docs/architecture.md`, `docs/plugins.md` and `docs/tools.md` stay raw `<pre><code
   class="language-mermaid">` blocks (observed live on `tools.html`); Mermaid JS and external CDNs
   are out of scope. `docs/assets/docs.css` gives `pre` and `table` horizontal scrolling and sets
   `white-space: pre` for `pre code` / `.language-mermaid` so long diagram lines scroll instead of
   wrapping (overriding the landing sheet's `pre-wrap` for those blocks).
5. **Consistent chrome.** The layout reuses the landing page's classes and markup structure:
   `.skip-link` → `#main`, `<header class="site-header">` with `.wrap .header-inner`, the wordmark
   linked to the landing page via `href="index.html"`, `<nav aria-label="Primary">` with
   `href="index.html"`, `href="index.html#what"`, `href="index.html#tools"`,
   `href="index.html#owasp"`, `href="index.html#quickstart"`, `href="index.html#reports"`,
   `href="index.html#docs"` and the GitHub link, `<main id="main" class="wrap docs-main">` wrapping
   `<article class="docs-body">` around the Liquid page-content placeholder, and
   `<footer class="site-footer wrap">` with the MIT / not-certified / lab-warning text. The layout
   contains no `<h1>` — the markdown heading is the only `h1` per page. This plan page
   (`docs/plan-docs-pages.md`) has no literal Liquid delimiters left in its text (snippets are
   described in words), so Jekyll renders its examples verbatim.
6. **Design brief (dark, minimalist, Ascent tokens).** The sub-pages are reading pages, so the
   design is restrained: same dark `--ap-color-surface-page` canvas, `--ap-color-text-body` body
   copy, `--ap-font-heading` for headings, `--ap-font-body` for prose, `--ap-font-accent` for
   small labels/table headers if used, `--ap-font-mono` for code, `--ap-color-text-accent` links,
   `--ap-color-border-subtle` rules and table borders, `--ap-color-focus` focus outline, and
   `--ap-color-surface-raised` code/blockquote surfaces. `docs/assets/docs.css` styles `h1`–`h3`, paragraphs,
   links, lists, tables (the 6-column `docs/tools.md` table scrolls horizontally inside its container,
   never the page), inline `code`, fenced `pre`/`code` (including mermaid), `blockquote`, `hr` and
   `img`; includes `:focus-visible`, a `prefers-reduced-motion` guard and a `@media (max-width:
   40rem)` narrow breakpoint for 360 px; and inherits the token contrast ratios (including
   `--ap-color-text-body` on `--ap-color-surface-page` and accent links) already asserted for the
   landing page.
7. **Byte budgets.** Everything under `docs/` ships in the npm tarball (`package.json:24` ships
   `"docs"`; `src/release/pack-check.ts:77` lists every file under `docs/` dynamically):
   `docs/_layouts/default.html` ≤ 8 192 bytes, `docs/assets/docs.css` ≤ 12 288 bytes, measured by
   the new validator (D8). `docs/index.html` and `docs/assets/site.css` remain inside their
   existing 16 KiB/16 KiB/32 KiB budgets (`src/docs-site.ts:16-18`).

Out of scope and explicitly unchanged: markdown bodies of the 9 pages, Mermaid rendering/JS,
`docs/index.html`, `docs/assets/site.css`, application/CLI/library code, `targets/`, npm publishing,
GitHub repository metadata.

## Open questions

1. **Will GitHub Pages' legacy Jekyll use `docs/_layouts/default.html` once `theme:` is removed?**
   Answered for the layout contract: the live pages are built by Jekyll v3.10.0 (observed 2026-12-15
   at <https://simonmak-ascent.github.io/openscan/tools.html>), `docs/_config.yml` keeps the
   `baseurl: /openscan` and `plugins: [jekyll-sitemap]` settings, and `_layouts` is Jekyll's default
   layout directory. The **actual post-merge GitHub Pages build is unverified** here; settle it with
   the live curl checks in Verification command 15.
2. **Will the URLs stay `<name>.html`?** Answered by the current sitemap
   <https://simonmak-ascent.github.io/openscan/sitemap.xml> (observed 2026-12-15): 8 doc `.html`
   URLs plus the root (9 URLs); after this change the 9 rendered markdown pages give 9 doc `.html`
   URLs plus the root (10 URLs). Adding front matter and a layout does not change Jekyll page
   permalinks. Confirm post-merge with the same sitemap and curl loop.
3. **Will adding front matter leave the markdown bodies and heading anchors unchanged?** Answered by
   construction: only a YAML front matter block is prepended; the existing `# Heading` line remains
   the first markdown line (all 9 `docs/*.md` files currently start with `# `). The new test asserts
   the front matter block is followed immediately by the `# ` heading;
   https://simonmak-ascent.github.io/openscan/tools.html#per-tool-wrapper-diagrams (observed
   2026-12-15) keeps the same heading anchors because kramdown generates the same ids from the
   same headings. Confirm live with the `tools.html` fetch in Verification command 15.
4. **Does `pnpm run check:pack` accept the new files and the edited front matter?** Answered:
   pack-check requires every file in the working tree under `docs/` (`src/release/pack-check.ts:77`),
   and `package.json:24` ships `"docs"`; `_layouts/default.html`, `assets/docs.css` and the updated
   markdown files are included automatically. Settle with `pnpm run check:pack` in T5.
5. **Are Jekyll Liquid placeholders (the page-content and page-title/site-title expressions)
   compatible with the zero-JS/validator rules?** Answered for validation: the layout is validated
   as a template file (it must contain the Liquid content placeholder and a `<title>` using the
   page-title expression), not as rendered HTML; the rendered result is checked post-merge by curl
   (the live Jekyll v3.10.0 page <https://simonmak-ascent.github.io/openscan/tools.html> is the
   observed baseline). A Liquid syntax error is **unverified** until the GitHub Pages build runs;
   settle with Verification command 15 (every page returns 200 with the expected stylesheet link
   and a single `<h1>`).
6. **Is the full test suite green on this machine?** Observed on `origin/main` in this worktree:
   plain `pnpm test` fails one pre-existing test in `plugins/semgrep/index.test.ts:43` — `pins the
   installed binary's version command` exceeds vitest's 5 s default timeout (~6.5 s here;
   `TestTimeoutError` at 5000 ms) — while `pnpm test --testTimeout=15000` passes. The recognised
   green invocation for the review gate is
   `pnpm test --testTimeout=15000` (first non-flag argument to `pnpm` is `test`, so the gate keeps
   it as test evidence; `pnpm exec vitest run` is not recognised, and only the last test-like shell
   command is kept). Record the plain `pnpm test` baseline FIRST and keep
   `pnpm test --testTimeout=15000` as the LAST test-like command.
7. **What about the previous plan page `docs/plan-github-pages.md` and this plan page?** Answered:
   both are rendered markdown pages under `docs/` (the sitemap
   <https://simonmak-ascent.github.io/openscan/sitemap.xml>, observed 2026-12-15, lists the
   previous one; this one is added as the ninth) and both gain the same `layout: default` + `title`
   front matter so the whole site is aligned. Neither body is rewritten; this plan page only
   escapes its literal Liquid snippets so they render verbatim, and the previous plan's body is
   untouched.
8. **Is the review-gate packet path an operator tool?** The review-packet script lives at
   `~/.config/opencode/bin/review-packet.py`; per the operator brief the parent builds the packet
   with the plan path `./docs/plan-docs-pages.md` for this change, and TASKS.md is not a packet
   input. Settle at T6 when the parent dispatches the reviewer.

## File-by-file change list

| path | action | change (identifiers, not bodies) | why |
|---|---|---|---|
| `docs/_config.yml` | modify | remove the `theme: jekyll-theme-cayman` line; keep `title`, `description`, `url: https://simonmak-ascent.github.io`, `baseurl: /openscan`, `lang: en`, `plugins:` with `jekyll-sitemap` | stop Cayman rendering while keeping Jekyll + sitemap + baseurl |
| `docs/_layouts/default.html` | new | Jekyll layout (no front matter needed), ≤ 8 192 bytes: `<!doctype html>`, `<html lang="en">`, meta charset/viewport/color-scheme dark/description, `<title>` built from the Liquid page-title and site-title expressions with `\| escape`, `<link rel="stylesheet" href="assets/site.css">` then `assets/docs.css`, `.skip-link` → `#main`, `<header class="site-header">` with `.wrap .header-inner`, wordmark link `href="index.html"`, `<nav aria-label="Primary">` linking `href="index.html"`, `href="index.html#what"`, `href="index.html#tools"`, `href="index.html#owasp"`, `href="index.html#quickstart"`, `href="index.html#reports"`, `href="index.html#docs"`, GitHub; `<main id="main" class="wrap docs-main">` containing `<article class="docs-body">` around the Liquid page-content placeholder; `<footer class="site-footer wrap">` with MIT / not-certified / lab-warning text; no `<h1>`, no `<script>`, no external assets, relative URLs only | consistent dark chrome and single-h1 pages |
| `docs/architecture.md` | modify | prepend front matter `layout: default`, `title: OpenScan architecture`; body unchanged | select layout |
| `docs/plugins.md` | modify | prepend front matter `layout: default`, `title: Writing an OpenScan plugin`; body unchanged | select layout |
| `docs/tools.md` | modify | prepend front matter `layout: default`, `title: OpenScan tool catalogue`; body unchanged | select layout |
| `docs/release.md` | modify | prepend front matter `layout: default`, `title: Releasing OpenScan`; body unchanged | select layout |
| `docs/openscan-design.md` | modify | prepend front matter `layout: default`, `title: OpenScan design plan`; body unchanged | select layout |
| `docs/openscan-v2-addendum.md` | modify | prepend front matter `layout: default`, `title: OpenScan v2 addendum`; body unchanged | select layout |
| `docs/openscan-release-plan.md` | modify | prepend front matter `layout: default`, `title: OpenScan 1.0.0 all-inclusive release plan`; body unchanged | select layout |
| `docs/plan-github-pages.md` | modify | prepend front matter `layout: default`, `title: GitHub Pages landing page plan`; body unchanged | select layout for the rendered plan page |
| `docs/assets/docs.css` | new | no front matter, ≤ 12 288 bytes; consumes `var(--ap-...)` only (no `:root` declarations, no raw hex, no `http`, no `@import`, no `url(`, no `@font-face`); `.docs-main`, `.docs-body`, prose selectors `h1`, `h2`, `h3`, `p`, `a`, `ul`/`ol`, `table`/`th`/`td` (horizontal scroll via `overflow-x: auto` or contained scrolling), `pre` (`overflow-x: auto`), `code`, `pre code`/`.language-mermaid` (`white-space: pre; overflow-wrap: normal`), `blockquote`, `hr`, `img`; `:focus-visible` using `var(--ap-color-focus)`; `@media (prefers-reduced-motion: reduce)` guard; `@media (max-width: 40rem)` narrow layout | dark prose styling on the shared tokens |
| `src/docs-pages.ts` | new | pure validator: `validateDocsPages(input: DocsPagesInput): string[]` with rule codes `D1-frontmatter`, `D2-config`, `D3-layout-structure`, `D4-no-external`, `D5-css-tokens`, `D6-css-prose`, `D7-layout-links`, `D8-budget`; exports `DocsPagesInput` and `EXPECTED_DOC_PAGES` (the 9 markdown names, including `plan-docs-pages`); erasable TypeScript, strict, no `any` (`AGENTS.md:25-27`) | testable contract for the rendered docs site |
| `src/docs-pages.test.ts` | new | vitest: reads real `docs/_layouts/default.html`, `docs/assets/docs.css`, `docs/_config.yml`, `docs/assets/site.css` and all 9 `docs/*.md`; asserts zero issues; `describe("rejects the known-bad fixtures", …)` with the fixtures listed in Test plan; verifies front matter is followed by the intact `# ` heading and the plan page has no unwrapped Liquid delimiters | the proof that can fail |
| `scripts/check-docs-site.mjs` | modify | keep existing landing checks and `docs-site smoke: ok`; serve `/openscan/index.html` as the landing page; parse `docs/_layouts/default.html` local `href`/`src`, reject leading `/` or `//`, strip fragments/queries, fetch each under `/openscan/` and assert 200 with the right content type; fetch `/openscan/assets/docs.css` (200, `text/css`, non-empty); enumerate `docs/*.md`, fetch each `<stem>.html` (200, `text/html`) | local smoke now exercises the doc layout, asset and pages |
| `TASKS.md` | modify | add `## Work package 2026-12-15 · Docs pages aligned to the index design tokens` with rows 8.1–8.5 using the legend at `TASKS.md:5`, gate outputs recorded when done, no `ready` row left at ship | state tracking |
| `docs/plan-docs-pages.md` | new | this plan; rendered page: includes front matter `layout: default`, `title: Docs pages aligned to the landing page tokens`, and every literal Liquid snippet in its body is escaped so Jekyll renders it verbatim (no unwrapped Liquid delimiters; snippets described in words) | artefact and ninth rendered doc page |

Explicitly not changed: `docs/index.html`, `docs/assets/site.css`, `src/docs-site.ts`,
`src/docs-site.test.ts`, markdown bodies, `package.json`, `compliance.json`, `vitest.config.ts`,
`tsconfig.json`.

## Test plan

**Validator (`src/docs-pages.ts`, exercised by `src/docs-pages.test.ts`).**

- `D1-frontmatter`: the test builds its pages map from the real `docs/*.md` directory listing,
  **not** from `EXPECTED_DOC_PAGES`, and compares the resulting stem set against the expected
  9-page set (`architecture`, `plugins`, `tools`, `release`, `openscan-design`,
  `openscan-v2-addendum`, `openscan-release-plan`, `plan-github-pages`, `plan-docs-pages`);
  `EXPECTED_DOC_PAGES` is only the expected-set membership list, so an unexpected extra
  `docs/*.md` page (or a missing expected page) fails `D1-frontmatter` rather than passing
  tautologically; each file's leading YAML front matter block at byte 0
  (`---\n…\n---\n`) contains `layout: default` and a non-empty `title:`; the line immediately after
  the closing delimiter is the existing `# ` heading (body unchanged, heading remains the page's
  only markdown h1 source). The parser reads only that leading block at byte 0 and tolerates later
  body `---` horizontal rules (e.g. `docs/openscan-design.md:692`), so a later rule is not
  mistaken for front matter. For `docs/plan-docs-pages.md` specifically: no unwrapped Liquid
  output/tag delimiter (double-open-brace or open-brace-percent forms) may appear; any such
  delimiter must sit inside balanced Liquid raw guard blocks (the shipped page is expected to
  contain none because snippets are described in words).
- `D2-config`: `docs/_config.yml` contains `baseurl: /openscan`, `url:
  https://simonmak-ascent.github.io`, `lang: en`, `title:`, `description:`, and `jekyll-sitemap`
  under `plugins:`; it has no `theme:` line and no `remote_theme:` line.
- `D3-layout-structure`: `docs/_layouts/default.html` has `<html lang="en">`, meta charset and
  viewport, `<header>`, `<nav aria-label="Primary">`, `<main id="main">`, `<footer>`, a skip link
  with `class="skip-link"` and `href="#main"`, the Liquid content placeholder, a `<title>` using
  the Liquid page-title expression, and **no `<h1`** (so each rendered page has exactly one `h1`,
  from markdown).
- `D4-no-external`: layout has no `<script`, no `href`/`src` matching `(?:https?:)?//` on
  `script`/`img`/`source`/`iframe` or on any `<link>` whose whitespace-separated `rel` tokens
  include `stylesheet`, `preload`, `icon`, `manifest` or `prefetch` (so `rel="alternate
  stylesheet"` is caught); every local `href`/`src` rejects a leading `/` and protocol-relative
  `//` (reported as root-absolute), fragment-only refs target an existing `id`, and every other
  local ref resolves to an existing file under `docs/` (`docs/index.html` and `assets/*` exist; doc
  `.html` refs map to their `.md` source); `docs/assets/docs.css` has no `http`, `@import`, `url(` or
  `@font-face`.
- `D5-css-tokens`: `docs/assets/docs.css` has no raw hex colour (`#[0-9a-f]{3,8}` outside comments), no `:root`
  block and no `--ap-*` declarations (it must consume, not redefine, the shared tokens); every
  `var(--ap-...)` it references exists in the `--ap-*` declarations parsed from
  `docs/assets/site.css`'s `:root` block.
- `D6-css-prose`: `docs/assets/docs.css` contains `:focus-visible`, `prefers-reduced-motion`, a narrow
  `@media` breakpoint (`max-width`), selectors for `h1`/`h2`/`h3`, `p`, `a`, `ul`/`ol`, `table`,
  `th`/`td`, `pre`, `code`, `blockquote`, `hr`, `img`; includes `overflow-x: auto` for wide content
  and `white-space: pre` for `pre code`/`.language-mermaid` (and no `white-space: pre-wrap` on
  those mermaid/pre-code rules).
- `D7-layout-links`: layout links `assets/site.css` and `assets/docs.css` by relative URL,
  links the landing page via `href="index.html"` and the six section anchors `href="index.html#what"`,
  `href="index.html#tools"`, `href="index.html#owasp"`, `href="index.html#quickstart"`,
  `href="index.html#reports"`, `href="index.html#docs"`, links the
  GitHub repository, and footer text includes MIT, not certified, and the lab warning that it must
  never be deployed.
- `D8-budget`: byte length of `docs/_layouts/default.html` ≤ 8 192 and `docs/assets/docs.css`
  ≤ 12 288.

**Known-bad fixture proof.** The test builds in-memory mutations of the real files and asserts the
matching rule code, wrapped in `describe("rejects the known-bad fixtures", …)` so the negative
control is `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` with a
non-zero matched/passed count (one test per fixture label (a)–(l)): (a) strip the front matter from one page or set `layout: other` /
empty `title:` → `D1-frontmatter`; (b) put `theme: jekyll-theme-cayman` or `remote_theme:` back in
`docs/_config.yml`, or drop `baseurl: /openscan` → `D2-config`; (c) add a second `<h1>` to the layout or
remove the Liquid content placeholder → `D3-layout-structure`; (d) inject `<script src="https://cdn.example/x.js">`,
a protocol-relative stylesheet, or `<link rel="alternate stylesheet" href="https://cdn.example/x.css">`
into the layout → `D4-no-external`; (e) change a layout link to `/openscan/tools.html` or
`//example.test/tools.html` → `D4-no-external`; (f) add a raw hex colour or `:root` declaration to
`docs/assets/docs.css` → `D5-css-tokens`; (g) reference an undeclared `var()` token in `docs/assets/docs.css` → `D5-css-tokens`;
(h) strip the `prefers-reduced-motion` guard or the `white-space: pre` mermaid rule from `docs/assets/docs.css`
→ `D6-css-prose`; (i) remove the `assets/docs.css` link or the lab warning from the layout →
`D7-layout-links`; (j) pad `docs/assets/docs.css` beyond 12 288 bytes → `D8-budget`; (k) inject an unwrapped Liquid
page-title placeholder (double-open-brace delimiter) into the `docs/plan-docs-pages.md` body →
`D1-frontmatter`; (l) insert an unexpected page stem into the pages map (an extra `docs/*.md`
entry beyond the expected 9) → `D1-frontmatter`.

**Existing landing invariants.** `src/docs-site.test.ts` must stay green (the landing page validator
and its fixture tests, including the smoke script invocation at `src/docs-site.test.ts:57-60`).
`docs/index.html` and `docs/assets/site.css` are untouched; their validator reads the live
`docsFiles` set, so the new `_layouts/default.html`, `assets/docs.css` and front-matter edits must
not break V3 relative-ref resolution (`src/docs-site.ts:228-253`).

**Smoke (`scripts/check-docs-site.mjs`).** In addition to the existing landing checks, the script
must fail if: `/openscan/index.html` is not the landing page; a local reference in
`docs/_layouts/default.html` is root-absolute or protocol-relative; any layout local ref (including
`href="index.html"`, the `index.html#...` anchors after stripping the fragment, `assets/site.css`,
`assets/docs.css`) does not return 200 with the expected content type; `/openscan/assets/docs.css`
is missing or not `text/css`; or any of the 9 `<stem>.html` doc URLs does not return 200 HTML. It
keeps printing `docs-site smoke: ok` on success.

**Regression and baseline.** Full-suite green command is `pnpm test --testTimeout=15000` (plain
`pnpm test` has the pre-existing semgrep 5 s timeout baseline on this machine; see Open question 6).
Run the plain `pnpm test` baseline FIRST for the record, then the green final gate; keep
`pnpm test --testTimeout=15000` as the LAST test-like command so the review gate's retained test
evidence is the green run. `pnpm typecheck`, `pnpm --filter owasp-lab test`,
`pnpm test:e2e` and `pnpm run check:pack` prove no collateral breakage.

**Production test.** GitHub Pages' Jekyll build is the deploy step; its result is verified after
merge by fetching every doc page (Verification command 15), checking 200, the `assets/site.css` and
`assets/docs.css` links, one `<h1>`, and the absence of `fonts.googleapis` and Cayman markers.

## Verification commands

| # | command | expected |
|---|---|---|
| 1 | `pnpm exec vitest run src/docs-pages.test.ts` | all docs-pages validator tests pass (real site valid + fixtures rejected) |
| 2 | `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` | negative control passes with a non-zero matched/passed count (one per fixture label (a)–(l)) |
| 3 | `pnpm exec vitest run src/docs-site.test.ts` | existing landing-page validator, fixtures and smoke invocation stay green |
| 4 | `node scripts/check-docs-site.mjs` | prints `docs-site smoke: ok`, exit 0 |
| 5 | `pnpm test` | baseline record only: fails the pre-existing semgrep 5 s timeout on this machine; run FIRST |
| 6 | `pnpm test --testTimeout=15000` | green full suite, 0 failed / 8 skipped (baseline before this change: 52 files, 240 passed, 8 skipped; new docs-pages tests add to the counts); LAST test-like command |
| 7 | `pnpm typecheck` | `tsc --noEmit` clean |
| 8 | `pnpm --filter owasp-lab test` | 21 lab tests pass |
| 9 | `node src/cli.ts plugins validate templates/plugin` and `node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json` | template manifest valid; scan exit 0, report written |
| 10 | `pnpm test:e2e` | offline release end-to-end check passes |
| 11 | `pnpm run check:pack` | `pack-check: ok (...)` — new `docs/` files present, no forbidden content |
| 12 | `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | run at **T6**, after row 8.5 is marked done with the reviewer verdict recorded: exit 0 |
| 13 | `python3 ~/.config/opencode/bin/plan-gate.py docs/plan-docs-pages.md` | `PASS` on this plan |
| 14 | `python3 ~/.config/opencode/bin/pre-review.py --base origin/main` | `PASS`, no findings |
| 15 | post-merge live check (below) | all 9 doc pages 200, exactly one `<h1>` each, both stylesheet links, no `fonts.googleapis`/Cayman markers; `docs/assets/docs.css` 200 `text/css` |

**Final gate — T5 command (green suite LAST; baseline plain `pnpm test` run separately first for
the record):**

```bash
pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && pnpm test --testTimeout=15000
```

**T6 completion step (after the reviewer verdict is recorded and row 8.5 is marked done):**

```bash
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

**Post-merge production check:**

```bash
for p in architecture plugins tools release openscan-design openscan-v2-addendum openscan-release-plan plan-github-pages plan-docs-pages; do
  body=$(curl -fsS "https://simonmak-ascent.github.io/openscan/$p.html") || exit 1
  n=$(printf '%s' "$body" | grep -o '<h1[ >]' | wc -l)
  [ "$n" -eq 1 ] || { echo "$p has $n h1 elements"; exit 1; }
  printf '%s' "$body" | grep -q 'assets/site.css' || exit 1
  printf '%s' "$body" | grep -q 'assets/docs.css' || exit 1
  printf '%s' "$body" | grep -qi 'fonts.googleapis' && exit 1
  printf '%s' "$body" | grep -q 'project-name' && exit 1
done
curl -fsSI https://simonmak-ascent.github.io/openscan/assets/docs.css | grep -qi 'content-type: text/css'
```

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| GitHub Pages Jekyll build fails or ignores `docs/_layouts/default.html` after `theme:` removal, or a Liquid expression errors | local layout uses only the Liquid content placeholder and the page-title/site-title title expressions; no external plugins added; `jekyll-sitemap` kept; post-merge live curl loop in Verification command 15 is the production test | revert the change commit; it restores `theme: jekyll-theme-cayman`, removes the layout/docs.css and front matter, and the previous Cayman pages return; verify one live page with `curl -fsS https://simonmak-ascent.github.io/openscan/tools.html` |
| This plan page renders its own Liquid snippets, or unwrapped Liquid delimiters break the rendered page | T1 gives `docs/plan-docs-pages.md` `layout: default` + `title` front matter and keeps its Liquid snippets escaped/described in words so none remain unwrapped; D1 asserts no unwrapped Liquid output/tag delimiter on that page and fixture (k) proves an injected delimiter fails | wrap any stray delimiter in balanced Liquid raw guard tags (or reword it), re-run the validator |
| A doc page loses its single `h1` or gains a duplicate | layout has no `<h1>`; markdown `# Heading` remains; `D3-layout-structure` and `D1-frontmatter` assert this; live curl counts `<h1` | fix the layout/front matter and re-run the live check; or revert the commit |
| External request or JS slips in (Google Fonts, Cayman assets, script) | Cayman theme removed; `D4-no-external` rejects script, absolute/protocol-relative and multi-token `rel` assets; smoke checks layout refs | revert the offending template/CSS lines; validator and smoke go green again |
| Raw mermaid diagrams wrap or overflow the viewport on 360 px | `docs/assets/docs.css` gives `pre`/`table` horizontal scrolling and `white-space: pre` on `pre code`/`.language-mermaid`; `D6-css-prose` asserts both; `@media (max-width: 40rem)` narrows padding | adjust `docs/assets/docs.css` rules; smoke/validator re-run |
| Off-token colours or duplicated tokens in `docs/assets/docs.css` drift from the landing page | `D5-css-tokens` forbids raw hex/`:root`/unknown vars and cross-checks every `var(--ap-...)` against `docs/assets/site.css`'s `:root` tokens | replace with `var(--ap-...)` references from `docs/assets/site.css` |
| Front matter edits alter a markdown body or heading anchor | only a YAML block is prepended; `D1-frontmatter` asserts the `# ` heading follows it; review diff confirms body unchanged | restore the body line(s) and re-run `pnpm exec vitest run src/docs-pages.test.ts` |
| New docs files bloat the npm tarball or break `check:pack` | D8 budgets (layout ≤ 8 KiB, docs.css ≤ 12 KiB); `pnpm run check:pack` in the final gate | trim/remove the new files or revert the commit; re-run `pnpm run check:pack` |
| Plain `pnpm test` fails the pre-existing semgrep timeout and a later test-like command is recorded instead of the green run | run plain `pnpm test` FIRST for the record; keep `pnpm test --testTimeout=15000` LAST in the final gate command | rerun the final gate ending in `pnpm test --testTimeout=15000` so the retained evidence is green |
| Editing `TASKS.md` after the reviewer verdict voids nothing here but including it in the review packet would change the tree hash | the packet is built from the plan artefact path `docs/plan-docs-pages.md`; `TASKS.md` is neither a code extension nor a plan artefact in the review file set | omit TASKS.md from any packet arguments; regenerate the packet |

## Tasks

1. **T1 — Add the local layout, remove the theme, align the stylesheet and front-matter the 9 pages.**
   Files: modify `docs/_config.yml`; create `docs/_layouts/default.html` and `docs/assets/docs.css`;
   prepend front matter to `docs/architecture.md`, `docs/plugins.md`, `docs/tools.md`,
   `docs/release.md`, `docs/openscan-design.md`, `docs/openscan-v2-addendum.md`,
   `docs/openscan-release-plan.md`, `docs/plan-github-pages.md`, `docs/plan-docs-pages.md`; in
   `docs/plan-docs-pages.md` keep every literal Liquid snippet escaped or described in words so no
   unwrapped Liquid delimiter remains in the rendered plan page.
   Acceptance: `docs/_config.yml` keeps `baseurl: /openscan` and `plugins: [jekyll-sitemap]` with no
   `theme:`/`remote_theme:`; layout has `lang="en"`, header/nav/main/footer, skip link, the Liquid
   content placeholder, a `<title>` using the Liquid page-title expression, relative
   `assets/site.css` + `assets/docs.css` links, section nav back to
   the landing page (`href="index.html"` and its six anchors), GitHub link, footer MIT/not-certified/lab warning, no `<h1>`,
   no `<script>`, no external/protocol-relative assets; all 9 markdown pages start with front matter
   `layout: default` + non-empty `title:` followed by their existing `# ` heading with unchanged
   bodies; `docs/assets/docs.css` uses only `var(--ap-...)` tokens that exist in `docs/assets/site.css`, no raw hex, no
   `:root`, no `http`/`@import`/`url(`/`@font-face`, has `:focus-visible`, `prefers-reduced-motion`,
   narrow `@media`, prose selectors for headings/paragraphs/links/lists/tables/pre/code/blockquote/hr/img,
   table/pre `overflow-x: auto`, `white-space: pre` for pre code/mermaid; layout ≤ 8 192 bytes,
   docs.css ≤ 12 288 bytes.
   verify: `node -e 'const fs=require("fs");const path=require("path");const cfg=fs.readFileSync("docs/_config.yml","utf8");const lay=fs.readFileSync("docs/_layouts/default.html","utf8");const css=fs.readFileSync("docs/assets/docs.css","utf8");const plan=fs.readFileSync("docs/plan-docs-pages.md","utf8");const pages=["architecture","plugins","tools","release","openscan-design","openscan-v2-addendum","openscan-release-plan","plan-github-pages","plan-docs-pages"];const fm=pages.every(p=>{const s=fs.readFileSync("docs/"+p+".md","utf8");const m=/^---\nlayout: default\ntitle: .+\n---\n# /.test(s);return m});const noTheme=!/^\s*theme\s*:/m.test(cfg)&&!/^\s*remote_theme\s*:/m.test(cfg);const ok=noTheme&&cfg.includes("baseurl: /openscan")&&cfg.includes("jekyll-sitemap")&&lay.includes("lang=\"en\"")&&lay.includes("{"+"{ content }}")&&lay.includes("{"+"{ page.title")&&lay.includes("assets/site.css")&&lay.includes("assets/docs.css")&&lay.includes("href=\"#main\"")&&!lay.includes("<h1")&&!lay.includes("<script")&&!/\b(?:href|src)="\//.test(lay)&&["index.html#what","index.html#tools","index.html#owasp","index.html#quickstart","index.html#reports","index.html#docs"].every(a=>lay.includes(a))&&lay.includes("never be deployed")&&lay.includes("MIT")&&lay.includes("not certified")&&!/(#[0-9a-fA-F]{3,8}\b)/.test(css.replace(/\/\*[\s\S]*?\*\//g,""))&&!css.includes(":root")&&css.includes("var(--ap-")&&!/(?:https?:|\/\/|@import|url\(|@font-face)/i.test(css)&&css.includes(":focus-visible")&&css.includes("prefers-reduced-motion")&&css.includes("overflow-x: auto")&&css.includes("white-space: pre")&&["h1","h2","h3","table","pre","code","blockquote","hr","img"].every(s=>css.includes(s))&&!plan.includes("{"+"{")&&!plan.includes("{"+"%")&&fm&&Buffer.byteLength(lay)<=8192&&Buffer.byteLength(css)<=12288;process.exit(ok?0:1)'`

2. **T2 — Add the docs-pages validator and its tests.**
   Files: create `src/docs-pages.ts` and `src/docs-pages.test.ts`.
   Acceptance: `validateDocsPages` implements `D1-frontmatter` through `D8-budget` with the rules in
   the Test plan; the test file reads the real layout, docs.css, `docs/_config.yml`, site.css and all 9
   markdown pages, asserts zero issues, wraps the known-bad fixtures in
   `describe("rejects the known-bad fixtures", …)`, and checks the fixtures produce the matching
   rule codes. TypeScript follows `strict`, `verbatimModuleSyntax` type-only imports and erasable
   syntax (`AGENTS.md:25-27`).
   verify: `pnpm exec vitest run src/docs-pages.test.ts` (negative control:
   `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` with a non-zero
   matched/passed count)

3. **T3 — Extend the static-serve smoke script for layout, docs.css and all doc pages.**
   File: modify `scripts/check-docs-site.mjs`.
   Acceptance: serves `/openscan/index.html` and `/openscan/`; parses local `href`/`src` from
   `docs/_layouts/default.html`, rejects leading `/` and `//`, strips fragments/queries, fetches
   each with the expected content type; fetches `/openscan/assets/docs.css` (200, `text/css`,
   non-empty); fetches the 9 `<stem>.html` doc URLs (200, `text/html`); keeps the existing landing
   checks, separator-aware containment, and the `docs-site smoke: ok` output on success.
   verify: `node scripts/check-docs-site.mjs`

4. **T4 — Record the work package in `TASKS.md`.**
   File: modify `TASKS.md`.
   Acceptance: new section `## Work package 2026-12-15 · Docs pages aligned to the index design
   tokens` with rows 8.1–8.5 in the legend format of `TASKS.md:5`; each row becomes `done` only when
   its gate output is recorded; no `ready` row remains at ship.
   verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
   (exits 0 once rows 8.1–8.5 are done; intermediate failure is expected while rows are open)

5. **T5 — Run the full verification gate and record outputs.**
   Files: modify `TASKS.md` (rows 8.1–8.4 gate outputs).
   Acceptance: Verification commands 1–4 and 6–11, 13–14 pass; command 5 (plain `pnpm test`) is
   recorded as the expected baseline semgrep-timeout failure (observed on `origin/main`, not caused
   by this change); the final-gate command ends with the green `pnpm test --testTimeout=15000`
   (0 failed, 8 skipped) as the LAST test-like command; outputs are pasted into rows 8.2–8.4.
   verify: `pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && pnpm test --testTimeout=15000`

6. **T6 — Pass the review gate, record its verdict, and close the task gate.**
   Files: modify `TASKS.md` (row 8.5); apply any review findings to the changed files, then re-run
   T5 if bytes change.
   Acceptance: parent builds the review packet over the plan artefact `docs/plan-docs-pages.md`
   (and the dirty code files; `TASKS.md` is not included); reviewer ends with `REVIEW-VERDICT:
   ship`; verdict and packet path are recorded in row 8.5, which is then marked `done`; editing
   `TASKS.md` after the reviewer verdict is safe because it is neither a code extension nor a
   plan artefact in the review file set; then run the T6 completion step and confirm
   `plan-state --require-complete` exits 0; post-merge live checks (Verification command 15) are
   run against https://simonmak-ascent.github.io/openscan/ as the production test.
   verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
