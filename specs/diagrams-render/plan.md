# Plan — render the Mermaid diagrams on the GitHub Pages docs site (self-hosted, token-themed)

**Depth: one area** (the GitHub Pages docs diagrams under `docs/`).
**Branch:** `docs/render-diagrams`, base `origin/main` at `f78e9c8`.

## Decision

Self-host a pinned Mermaid browser bundle plus a small local init script under `docs/assets/`,
load them only on the four docs pages that contain a mermaid fence, and theme Mermaid from the
page's existing `--ap-*` custom properties. No CDN, no off-origin request, no markdown body edits.

Why this and not the alternatives:

1. **The defect is the missing renderer.** 28 fenced mermaid blocks currently render as raw
   `<pre><code class="language-mermaid">` text because the layout loads no scripts:
   `docs/tools.md` 17 blocks (first fence at `docs/tools.md:30`), `docs/architecture.md` 7
   (`docs/architecture.md:9`), `docs/plugins.md` 3 (`docs/plugins.md:29`), and
   `docs/openscan-design.md` 1 (`docs/openscan-design.md:68`) — 28 blocks on 4 pages. `docs/*.md`
   is now 13 pages (`EXPECTED_DOC_PAGES` lists 13 stems at `src/docs-pages.ts:3-17`); the other
   9 pages (`container`, `openscan-container-plan`, `openscan-release-plan`,
   `openscan-v2-addendum`, `owasp-asvs`, `plan-docs-pages`, `plan-github-pages`, `release`,
   `threat-model`) have none. The layout `docs/_layouts/default.html:9-10` links
   `assets/site.css` + `assets/docs.css`, wraps the Liquid content placeholder at
   `docs/_layouts/default.html:33`, and has no `<script>` today; the validator currently forbids
   any script at `src/docs-pages.ts:131`.
2. **Chosen approach — vendored pinned Mermaid (MIT) + local init.** Copy one pinned file from
   the npm registry tarball to `docs/assets/mermaid.min.js`: Mermaid **11.17.2**, tarball package
   dist member named mermaid.min.js, measured **3 572 661 bytes**, sha256
   `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8`, MIT. Add a small local
   `docs/assets/diagrams.js` that reads the `--ap-*` tokens from
   `getComputedStyle(document.documentElement)` and renders `pre > code.language-mermaid` blocks
   with Mermaid's `theme: "base"`, `themeVariables`, `startOnLoad: false`,
   `securityLevel: "strict"`, then `mermaid.run({ nodes: [...] })` (Mermaid 11.17.2 API per
   <https://github.com/mermaid-js/mermaid/blob/mermaid@11.17.2/docs/config/usage.md>). Both
   scripts are local relative assets; no runtime request leaves the origin.
3. **Alternatives rejected.** (a) CDN (jsDelivr/unpkg): adds an external origin request, breaks
   the offline/no-external guarantee and is a supply-chain and availability risk. (b) Server-side
   pre-rendered SVG with `mmdc`/`@mermaid-js/mermaid-cli`: no `mmdc` is installed, it adds a heavy
   dev dependency and Chromium, a build step the site does not have (no CI; GitHub Pages runs
   legacy Jekyll only), and would require rewriting markdown bodies or committing generated SVG
   duplicates. (c) Leaving raw code blocks: does not satisfy the operator. Vendor-and-init is the
   smallest change that renders the diagrams while keeping markdown fences as the single source
   of truth.
4. **Progressive enhancement.** With JavaScript disabled or Mermaid failing, the original
   `<pre><code class="language-mermaid">` stays readable. `docs/assets/diagrams.js` wraps
   initialisation and each render in `try`/`catch`: on failure it removes the generated container
   and reveals the original `<pre>` unchanged. The landing page `docs/index.html` (static, no
   front matter, links only `assets/site.css` at `docs/index.html:10`) and `docs/assets/site.css`
   stay untouched and zero-JS.
5. **Load only where needed.** In the `<head>` of `docs/_layouts/default.html`, after the two
   stylesheets, wrap both script tags in a Liquid conditional on the rendered content containing a
   mermaid block: a Liquid if tag testing `content contains '<pre><code class="language-mermaid">'` containing
   `<script src="assets/mermaid.min.js" defer></script>` and
   `<script src="assets/diagrams.js" defer></script>`, closed by the matching Liquid endif tag. Kramdown emits
   `class="language-mermaid"` for each fence, so the 4 diagram pages load exactly two scripts and
   the 9 non-diagram pages load zero. Both tags are relative, same-origin and `defer`.
6. **Ascent token theming, no palette literals.** `docs/assets/site.css:12-31` declares the dark
   `--ap-*` tokens. `docs/assets/diagrams.js` contains no raw hex and no hard-coded palette: it
   reads at least `--ap-color-surface-page`, `--ap-color-surface-raised`, `--ap-color-text`,
   `--ap-color-text-body`, `--ap-color-text-light`, `--ap-color-text-accent`,
   `--ap-color-focus`, `--ap-color-border-subtle`, `--ap-color-teal-button`,
   `--ap-color-white`, `--ap-color-gold`, `--ap-font-body`, `--ap-font-heading` and
   `--ap-font-mono` via `getComputedStyle(document.documentElement).getPropertyValue(...)` and maps
   them to Mermaid `themeVariables` (`background` ← surface-page,
   `mainBkg`/`primaryColor`/`secondaryColor`/`tertiaryColor`/`clusterBkg` ← surface-raised,
   `primaryTextColor`/`titleColor` ← text, `textColor`/`lineColor` ← text-body/text-light,
   `primaryBorderColor`/`nodeBorder`/`clusterBorder` ← border-subtle, `edgeLabelBackground` ←
   surface-page, `fontFamily` ← font-body, actor/note/pie section colours drawn from the remaining
   tokens), with `theme: "base"`, `startOnLoad: false`, `securityLevel: "strict"`,
   `useMaxWidth: true`. Diagrams therefore match the dark docs pages and focus/accent styling.
7. **Docs CSS for rendered diagrams.** `docs/assets/docs.css` already styles `.language-mermaid`
   as preformatted text and keeps `pre` scrollable (`overflow-x: auto`). Add
   `.docs-body .mermaid` container styling on the same tokens (surface-raised panel, subtle border,
   accent left rule, `overflow-x: auto`) and `.docs-body .mermaid svg { display: block;
   max-width: 100%; height: auto; }`; keep existing rules and the 12 288-byte budget (current file
   is well inside it). The rendered container scrolls horizontally at 360 px like `pre`/tables.
8. **Supply chain pin and notice.** Vendor `docs/assets/mermaid.min.js` only from the npm registry
   tarball for `mermaid@11.17.2` (MIT); never hand-edit it and never fetch it at page runtime.
   `THIRD-PARTY-NOTICES.md:3-8` currently says the npm package redistributes nothing from the
   wrapped tools; amend that wording with the Mermaid docs-site bundle exception (the bundle is
   redistributed in the npm package under MIT). Add a Mermaid notice to `THIRD-PARTY-NOTICES.md`
   with project URL (<https://mermaid.js.org/> / <https://github.com/mermaid-js/mermaid>), version
   `11.17.2`, licence `MIT`, local path `docs/assets/mermaid.min.js`, byte size as the contiguous
   digits `3572661` (a human-readable "3 572 661" may also appear) and sha256
   `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8`. The validator
   computes the sha256 of the vendored file and asserts it equals both the pinned constant and the
   notice's recorded value; the test also asserts the notice contains version, URL, MIT, local
   path and size. Because `docs/` ships in the npm tarball (`package.json:25`) and
   `src/release/pack-check.ts:82` lists every file under `docs/`, the tarball grows by the bundle
   (3 572 661 bytes raw for the pinned Mermaid 11 dist bundle); this is accepted in Risks and
   measured by `pnpm run check:pack` during T1/T5.
9. **Proof.** Extend `src/docs-pages.ts` (D4 script allowlist + conditional gate, D6 mermaid
   container CSS, new `D9-mermaid-assets`), extend `src/docs-pages.test.ts` with real-file inputs
   and known-bad fixtures (a)–(r), extend `scripts/check-docs-site.mjs` to serve and fetch `.js`
   assets, keep `src/docs-site.test.ts` green, and verify the live render after merge with curl
   checks over all 13 pages plus a real browser check (SVG counts 17/7/3/1, same-origin scripts
   only, no console errors, zero scripts/SVGs on the 9 non-diagram pages).
10. **No markdown body rewrites; the plan stays out of `docs/`.** This plan lives at
    `specs/diagrams-render/plan.md`, so `docs/*.md` remains the 13-page `EXPECTED_DOC_PAGES` set
    (`src/docs-pages.ts:3-17`) and is not rendered by Jekyll.

## Open questions

1. **What are the exact sha256 and byte size of the pinned Mermaid 11.17.2 browser bundle?**
   Answered by the parent's measurement: the package dist member is 3 572 661 bytes with sha256
   `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8`, MIT (Mermaid 12.4.1 is
   latest; 11.17.2 is the pinned version; npm page
   <https://www.npmjs.com/package/mermaid/v/11.17.2>). T1 records these pinned values in
   `THIRD-PARTY-NOTICES.md`; the T1 verify command and D9 compute the vendored file's sha256 and
   size and compare both to the pinned constants/notice.
2. **Does Jekyll's Liquid render `content contains '<pre><code class="language-mermaid">'` inside the layout `<head>`
   as intended?** Evidence for the gating predicate: the live tools page rendered the fence as
   `<pre><code class="language-mermaid">` (observed 2026-12-15 at
   <https://simonmak-ascent.github.io/openscan/tools.html>), and the layout already renders the
   Liquid content placeholder (`docs/_layouts/default.html:33`). The post-merge GitHub Pages build
   and the Liquid conditional behaviour are **unverified** locally (no local Jekyll); settle with
   Verification commands 15 and 16 (scripts present on the 4 diagram pages, absent on the 9
   non-diagram pages, `.mermaid svg` counts 17/7/3/1).
3. **Does the Mermaid 11.17.2 browser bundle expose the expected global API and render all four
   diagram kinds (flowchart, sequenceDiagram, stateDiagram, pie)?** Answered for the API by the
   Mermaid 11.17.2 usage docs: `mermaid.initialize({ startOnLoad: false, theme: "base",
   themeVariables, securityLevel: "strict" })`, `mermaid.run({ nodes: [...] })` and
   `securityLevel: 'strict'`
   (<https://github.com/mermaid-js/mermaid/blob/mermaid@11.17.2/docs/config/usage.md>). Exact
   rendered output of the 4 diagram kinds with the token theme is **unverified** until the
   vendored bundle is exercised in a browser; settle with the post-merge browser check in
   Verification command 16 (SVG counts 17/7/3/1, no console errors).
4. **How much does the npm tarball grow?** Answered by structure: `package.json:25` ships
   `"docs"` and `src/release/pack-check.ts:82` requires every file under `docs/`, so the pinned
   bundle (3 572 661 bytes raw for the pinned Mermaid 11 dist bundle) is included. Exact
   packed/compressed growth is **unverified** until `pnpm pack` runs; settle with
   `pnpm run check:pack` in T5 and record the tarball size in TASKS row 11.1/T5. The size is
   accepted (see Risks) because the zero-CDN/offline requirement takes priority.
5. **Is the full test suite green on this machine?** Observed in this worktree on `origin/main`
   (`f78e9c8`): plain `pnpm test` fails the pre-existing semgrep integration test at
   `plugins/semgrep/index.test.ts:43` (5 s vitest default timeout; ~6.5 s here), while
   `pnpm test --testTimeout=15000` is green — baseline **56 files, 273 passed | 8 skipped before
   this change**; the added tests raise the counts. The review gate recognises
   `pnpm test --testTimeout=15000` (first non-flag argument to `pnpm` is `test`) and keeps only
   the last test-like shell command; run plain `pnpm test` FIRST for the record and keep the green
   `pnpm test --testTimeout=15000` LAST.
6. **Is a real browser/Playwright check available in this environment?** **Unverified** in this
   planning role: the repo has no Playwright dependency (`package.json:53-57`) and the estate
   browser tooling lives outside the repo (headed Chrome over CDP `http://172.22.0.1:9223`,
   started from `~/.local/bin/win-chrome-cdp.sh`, per the estate browser skill). Settle after
   merge by running the browser check with that tooling against
   <https://simonmak-ascent.github.io/openscan/tools.html> and the rest of the live pages; the
   `gh api`/curl portion of the production check is runnable without it.
7. **Do `docs/*.md` bodies change or the 13-page set change?** Answered: no markdown bodies are
   edited; fence counts remain 17/7/3/1 = 28 on 4 pages and 0 on the 9 other pages (fences at
   `docs/tools.md:30`, `docs/architecture.md:9`, `docs/plugins.md:29`,
   `docs/openscan-design.md:68` and the rest); `specs/diagrams-render/plan.md` is outside `docs/`,
   so `EXPECTED_DOC_PAGES` stays the 13 pages declared at `src/docs-pages.ts:3-17`. Settle by the
   D1 page-set assertion and the new fence-count test (13 = 4 diagram + 9 non-diagram).
8. **Are inline scripts and external scripts still rejected once two local scripts are allowed?**
   Answered by design: D4 parses every `<script>` tag and allows only
   `src="assets/mermaid.min.js"` and `src="assets/diagrams.js"` with `defer`, each at most once
   and only inside the Liquid conditional; inline bodies, other local paths, root-absolute,
   protocol-relative and `http(s)://` sources remain rejected, covered by fixtures (d), (m), (n)
   and (o). The current rule is at `src/docs-pages.ts:131` and the existing external-script
   fixture is at `src/docs-pages.test.ts:93-97`.

## File-by-file change list

| path | action | change (identifiers, not bodies) | why |
|---|---|---|---|
| `docs/assets/mermaid.min.js` | new | vendored pinned Mermaid 11.17.2 browser bundle copied from the npm registry tarball's package dist member (file name mermaid.min.js), unmodified; 3 572 661 bytes, sha256 `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8`; recorded in `THIRD-PARTY-NOTICES.md`; not hand-edited | self-hosted renderer, no CDN |
| `docs/assets/diagrams.js` | new | ≤ 8 192 bytes, strict IIFE, no raw hex (`#[0-9a-f]{3,8}`), no `http`/`https`/`url(`, reads `--ap-*` tokens via `getComputedStyle(document.documentElement).getPropertyValue(...)`, builds Mermaid `themeVariables`, initialises with `mermaid.initialize({ startOnLoad: false, theme: "base", securityLevel: "strict", themeVariables, fontFamily, useMaxWidth: true })`, selects `pre > code.language-mermaid`, creates `.mermaid` render containers while hiding the original `<pre>`, calls `mermaid.run({ nodes: [...] })`, wraps init and each render in `try`/`catch` and restores the original `<pre>` on failure; no page-breaking uncaught error | token-themed progressive enhancement |
| `docs/_layouts/default.html` | modify | insert after the `assets/docs.css` link in `<head>`: a Liquid if block testing `content contains '<pre><code class="language-mermaid">'` containing `<script src="assets/mermaid.min.js" defer></script>` and `<script src="assets/diagrams.js" defer></script>`, closed by the matching Liquid endif tag; no other script, no inline script, no other layout changes | load scripts only on the 4 diagram pages |
| `docs/assets/docs.css` | modify | add `.docs-body .mermaid` panel rule (surface-raised background, subtle border, accent left rule, padding/margin, `overflow-x: auto`) and `.docs-body .mermaid svg` (`display: block; max-width: 100%; height: auto;`), using `var(--ap-...)` only; keep all existing rules and budget ≤ 12 288 bytes | rendered diagram container and 360 px overflow |
| `THIRD-PARTY-NOTICES.md` | modify | amend the npm-package `redistributes nothing` wording (`THIRD-PARTY-NOTICES.md:3-8`) with the Mermaid docs-bundle exception; add a Mermaid notice under Notes: project URL, version `11.17.2`, licence `MIT`, local path `docs/assets/mermaid.min.js`, byte size as contiguous digits `3572661` (human-readable form optional), sha256 `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8` | supply-chain attribution and pin |
| `src/docs-pages.ts` | modify | extend `DocsPagesInput` with `mermaidJs`, `diagramsJs`, `thirdPartyNotices`; add pinned constants `MERMAID_VERSION = "11.17.2"`, `MERMAID_BYTES = 3_572_661`, `MERMAID_SHA256`; add sha256 helper (`node:crypto`); `D4-no-external` (currently `src/docs-pages.ts:131`) now parses every `<script>` tag: only the two relative deferred assets, at most once each, inside the `content contains '<pre><code class="language-mermaid">'` Liquid conditional; only `src` and `defer` attributes allowed, inline scripts, other local scripts, root-absolute/protocol-relative/external srcs rejected; layout script refs stay subject to relative-ref checks; `D6-css-prose` adds `.mermaid` container + `.mermaid svg` max-width/overflow rules; new `D9-mermaid-assets`: extracts the `- **Mermaid**` notice bullet section (`mermaidNoticeSection`) and checks the notice fields there only (missing section fails D9); `docs/assets/mermaid.min.js` exists, byte length equals 3 572 661, sha256 equals the pinned constant and the notice section's recorded sha256, and the notice section names version `11.17.2`, MIT, project URL, local path and size; `docs/assets/diagrams.js` exists, ≤ 8 192 bytes, no raw hex, no `http`, contains `getComputedStyle`, `--ap-`, `language-mermaid`, `mermaid.initialize`, `mermaid.run`, `try` and `catch`; keep D1–D8 codes and D8 layout/docs.css budgets | validator contract |
| `src/docs-pages.test.ts` | modify | read `docs/assets/mermaid.min.js`, `docs/assets/diagrams.js` and `THIRD-PARTY-NOTICES.md` into the input; real-page test (over the 13 real `docs/*.md` pages) stays zero issues; new test asserts fence counts per page (`tools` 17, `architecture` 7, `plugins` 3, `openscan-design` 1, total 28 on 4 pages; other 9 pages 0); new fixtures (m)–(r) with the same `describe("rejects the known-bad fixtures", …)` wrapper and one test per fixture label | failing proof + fixture coverage |
| `scripts/check-docs-site.mjs` | modify | add `".js": "application/javascript; charset=utf-8"` to `CONTENT_TYPES` (lines 15-19); the existing layout-ref loop fetches `assets/mermaid.min.js` and `assets/diagrams.js` under `/openscan/` and must assert 200 + `application/javascript` for `.js`; add explicit fetches of both script assets (200, JS content type, non-empty); keep landing, docs.css and all 13 doc page checks and `docs-site smoke: ok` | local static-serve smoke covers the new assets |
| `TASKS.md` | modify | append a new work package with rows **11.1–11.5** using the legend at `TASKS.md:5` (rows 9.x container and 10.x ASVS are already done), gate outputs recorded, no `ready` row at ship | state tracking |
| `specs/diagrams-render/plan.md` | new | this plan | artefact |

Explicitly not changed: `docs/*.md` (bodies and fences), `docs/index.html`,
`docs/assets/site.css`, `docs/_config.yml`, application/CLI/library code, `targets/`,
`package.json`, `compliance.json`, `vitest.config.ts`, `tsconfig.json`.

## Test plan

**Validator (`src/docs-pages.ts`, exercised by `src/docs-pages.test.ts`).**

- Keep `D1-frontmatter`, `D2-config`, `D3-layout-structure`, `D5-css-tokens`, `D7-layout-links`,
  `D8-budget` behaviour and codes; the 13-page set is still `EXPECTED_DOC_PAGES`
  (`src/docs-pages.ts:3-17`) and the pages map is built from the real `docs/*.md` listing.
- `D4-no-external` (extended script rule): parse every `<script ...>...</script>` in the layout.
  Reject any inline script (missing `src` or non-empty body), any `src` not exactly
  `assets/mermaid.min.js` or `assets/diagrams.js`, any root-absolute `/...` or protocol-relative
  `//...` or `http(s)://...` source, any query/fragment on the source, duplicate copies, or any
  allowed script located outside the Liquid conditional that checks
  `content contains '<pre><code class="language-mermaid">'`. Reject any unexpected attribute on an allowed script tag
  (only `src` and `defer` are allowed; an `onload` or any other attribute fails D4). Require both
  allowed script tags to be present exactly
  once, each with `defer`, and inside the conditional. Keep the existing no-external checks for
  images/iframes/links and docs.css (`http`, `@import`, `url(`, `@font-face`) and relative-ref
  resolution.
- `D6-css-prose` (extended): keep every current selector/rule check; additionally require
  `.docs-body .mermaid` / `.mermaid` selector with `overflow-x: auto`, and a `.mermaid ... svg`
  rule with `max-width: 100%`; keep `pre code`/`.language-mermaid` `white-space: pre`, no
  `pre-wrap`, focus-visible, reduced-motion and narrow media checks.
- `D9-mermaid-assets`: the validator extracts the `- **Mermaid**` notice bullet section from
  `THIRD-PARTY-NOTICES.md` (not the whole file, since other entries also say `MIT`) and runs all
  notice assertions against that section only; a missing Mermaid notice bullet is itself a
  `D9-mermaid-assets` issue. Within that section it requires version `11.17.2`, `MIT`, a Mermaid
  project URL (`mermaid.js.org` or `github.com/mermaid-js/mermaid`), the local path
  `docs/assets/mermaid.min.js`, the byte size as contiguous digits `3572661` (human-readable form
  optional) and the 64-hex `sha256` `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8`.
  `docs/assets/mermaid.min.js` exists in `docsFiles`, its byte length is 3 572 661 and its
  computed sha256 equals the pinned constant (and the notice section's recorded sha256);
  `docs/assets/diagrams.js` exists, is non-empty and ≤ 8 192 bytes; its content has no raw hex
  colour, no `http`/`https` URL, and contains `getComputedStyle`, `--ap-`, `language-mermaid`,
  `mermaid.initialize`, `mermaid.run`, `try` and `catch`.
- `D8-budget`: layout ≤ 8 192 and docs.css ≤ 12 288 remain; diagrams.js budget is enforced in D9.

**Known-bad fixture proof (append labels m–r to the existing a–l; the existing
`describe("rejects the known-bad fixtures", …)` wrapper and negative control remain, one test per
fixture label (a)–(r)):**

- (m) inject an inline `<script>alert(1)</script>` into the layout → `D4-no-external`.
- (n) point an allowed script at another local path (for example assets/other.js), make a script
  src root-absolute (/openscan/assets/mermaid.min.js) or protocol-relative (//cdn.example/x.js),
  duplicate a script tag, add a query string, or add an unexpected attribute such as `onload` to
  an allowed script tag → `D4-no-external`.
- (o) remove the Liquid conditional around the two allowed scripts (scripts present ungated) →
  `D4-no-external`.
- (p) omit `docs/assets/mermaid.min.js` or make it empty, change one byte so its sha256 no longer
  matches the pinned/notice value, remove MIT, the project URL or the local path from the Mermaid
  notice, remove version/size/sha256 from the Mermaid notice, or remove the Mermaid notice bullet
  entirely → `D9-mermaid-assets`.
- (q) omit `docs/assets/diagrams.js`, pad it beyond 8 192 bytes, put a raw hex colour or an
  `https://` URL in it, or remove `getComputedStyle`, `--ap-`, `language-mermaid`,
  `mermaid.initialize`, `mermaid.run`, `try` or `catch` → `D9-mermaid-assets`.
- (r) remove the `.mermaid` selector or its `overflow-x: auto` / `svg` `max-width: 100%` rule
  from `docs/assets/docs.css` → `D6-css-prose`.

The negative control is `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` with a non-zero matched/passed count (one test per fixture label). Existing landing
tests (`src/docs-site.test.ts`) must stay green; `docs/index.html` and `docs/assets/site.css` are
untouched and its smoke invocation (`src/docs-site.test.ts:57-60`) runs the extended smoke script.

**Smoke (`scripts/check-docs-site.mjs`).** `CONTENT_TYPES` adds `.js`; every layout local ref
(now including `assets/mermaid.min.js` and `assets/diagrams.js` inside the Liquid conditional)
must resolve under `/openscan/` with 200 and the right content type (`application/javascript` for
`.js`); explicit fetches of both assets must be 200, `application/javascript`, non-empty; the existing
landing, docs.css and 13-page checks stay.

**Real-page and post-merge checks.** The test asserts fence counts per page (17/7/3/1 = 28 on 4
pages; 0 on the other 9; 13 pages total) so the browser expectation is tied to source. After
merge, the production test is: GitHub Pages build status `built`; all 13 doc pages 200 with
exactly one `<h1>` and both stylesheets; script tags present only on the 4 diagram pages (2 each,
`docs/assets/mermaid.min.js` + `docs/assets/diagrams.js`) and zero on the 9 non-diagram pages;
and a real browser render check (Playwright/browser tooling; see Open question 6) opening the 4
diagram pages, waiting for `.mermaid svg`, asserting SVG counts 17/7/3/1, zero console errors,
and every loaded script URL same-origin and one of the two local script assets; then opening all
9 non-diagram pages and asserting zero script elements and zero `.mermaid svg`.

## Verification commands

| # | command | expected |
|---|---|---|
| 1 | `pnpm exec vitest run src/docs-pages.test.ts` | all docs-pages validator tests pass (real 13-page site valid, fence counts 17/7/3/1 + 0 on 9, fixtures a–r) |
| 2 | `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` | negative control passes with a non-zero matched/passed count (one per fixture label (a)–(r)) |
| 3 | `pnpm exec vitest run src/docs-site.test.ts` | landing-page validator, fixtures and smoke invocation stay green |
| 4 | `node scripts/check-docs-site.mjs` | prints `docs-site smoke: ok`, exit 0 (includes JS content types and both script assets) |
| 5 | `pnpm test` | baseline record only: fails the pre-existing semgrep timeout on this machine (`plugins/semgrep/index.test.ts:43`); run FIRST |
| 6 | `pnpm test --testTimeout=15000` | green full suite, 0 failed / 8 skipped (baseline 56 files, 273 passed, 8 skipped before this change; new tests add to the counts); LAST test-like command |
| 7 | `pnpm typecheck` | `tsc --noEmit` clean |
| 8 | `pnpm --filter owasp-lab test` | 21 lab tests pass |
| 9 | `node src/cli.ts plugins validate templates/plugin` and `node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json` | template manifest valid; scan exit 0, report written |
| 10 | `pnpm test:e2e` | offline release end-to-end check passes |
| 11 | `pnpm run check:pack` | `pack-check: ok (...)` — `docs/assets/mermaid.min.js` and `docs/assets/diagrams.js` present in the tarball, no forbidden content |
| 12 | `python3 ~/.config/opencode/bin/plan-gate.py specs/diagrams-render/plan.md` | `PASS` on this plan |
| 13 | `python3 ~/.config/opencode/bin/pre-review.py --base origin/main` | `PASS`, no findings |
| 14 | `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | run at **T6**, after row 11.5 is marked done with the reviewer verdict recorded: exit 0 |
| 15 | `gh api repos/simonmak-ascent/openscan/pages/builds/latest --jq .status` plus the live curl loops below | build `built`; all 13 doc pages 200, exactly one `<h1>`, both stylesheets; 4 diagram pages carry `docs/assets/mermaid.min.js` + `docs/assets/diagrams.js`; 9 non-diagram pages carry neither; both script assets 200 `application/javascript` |
| 16 | browser render check (Playwright/browser tooling, after merge) | 4 diagram pages: `.mermaid svg` counts 17/7/3/1, zero console errors, loaded scripts same-origin only (`docs/assets/mermaid.min.js`, `docs/assets/diagrams.js`); all 9 non-diagram pages: zero script elements and zero `.mermaid svg` |

**Final gate — T5 command (baseline plain `pnpm test` run separately first for the record; green
suite LAST):**

```bash
pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && pnpm test --testTimeout=15000
```

**T6 completion step (after the reviewer verdict is recorded and row 11.5 is marked done):**

```bash
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

**Post-merge live curl check (all 13 pages covered):**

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
  printf '%s' "$body" | grep -q 'assets/mermaid.min.js' && exit 1
  printf '%s' "$body" | grep -q 'assets/diagrams.js' && exit 1
done
curl -fsSI https://simonmak-ascent.github.io/openscan/assets/mermaid.min.js | grep -qi 'content-type: application/javascript'
curl -fsSI https://simonmak-ascent.github.io/openscan/assets/diagrams.js | grep -qi 'content-type: application/javascript'
```

**Browser render check (after merge, estate Playwright/browser tooling).** Open
`https://simonmak-ascent.github.io/openscan/tools.html`, `architecture.html`, `plugins.html` and
`openscan-design.html`; wait for `.mermaid svg` in each; assert counts 17, 7, 3, 1; collect
console errors and assert none; assert every script resource URL is same-origin and ends in
`/assets/mermaid.min.js` or `/assets/diagrams.js`. Then open all 9 non-diagram pages
(`container.html`, `openscan-container-plan.html`, `openscan-release-plan.html`,
`openscan-v2-addendum.html`, `owasp-asvs.html`, `plan-docs-pages.html`, `plan-github-pages.html`,
`release.html`, `threat-model.html`) and assert zero script elements and zero `.mermaid svg`.

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| Mermaid bundle pulls an external font, script or image at runtime (breaks offline/no-external promise) | Mermaid `theme: "base"` with token `themeVariables` and local `--ap-font-*` families; no CDN fetch; post-merge browser check asserts every script is same-origin; D4 forbids external scripts in the layout | revert the commit; the raw `<pre><code class="language-mermaid">` fallback returns |
| Vendored bundle is tampered with or the wrong version ships | pin Mermaid 11.17.2 from the npm registry tarball (3 572 661 bytes, sha256 `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8`); record the same in `THIRD-PARTY-NOTICES.md`; D9 computes the file's size/sha256 and compares to the pinned constants and notice; fixture (p) proves mismatch fails | restore the file from the pinned tarball and re-run `pnpm exec vitest run src/docs-pages.test.ts` |
| Mermaid JS errors or an unsupported diagram kind breaks the page | `docs/assets/diagrams.js` uses `startOnLoad: false`, `securityLevel: "strict"`, wraps initialisation and each render in `try`/`catch`, and restores the original `<pre>` on failure; progressive enhancement keeps the source readable without JS | remove the per-diagram try/catch issue or revert the commit; the original fenced text is still the source of truth |
| Token drift: diagrams look light or off-palette when `docs/assets/site.css` changes | `docs/assets/diagrams.js` reads `--ap-*` at runtime via `getComputedStyle` (no palette literals, no raw hex); D9 asserts token use; D5 keeps `docs/assets/site.css` as the sole token source | update the mapping in `docs/assets/diagrams.js` or revert |
| Scripts load on pages without diagrams, or fail to load on the 4 diagram pages | layout gates both script tags with Liquid `content contains '<pre><code class="language-mermaid">'`; D4 requires the conditional; post-merge curl loops check 2 scripts on the 4 diagram pages and 0 on the 9 non-diagram pages; browser check counts SVGs and checks all 13 pages | fix the conditional or script paths; revert the commit if the build breaks |
| Big vendored file bloats the npm tarball (3 572 661 bytes) or breaks `check:pack` | accepted trade-off for self-hosted/offline diagrams; `docs/` ships in the tarball (`package.json:25`), `pack-check` lists docs dynamically (`src/release/pack-check.ts:82`); T1 records measured size and T5 runs `pnpm run check:pack`; scripts load only on 4 pages | if the size is unacceptable, revert the commit (restores raw blocks); do not switch to a CDN |
| Liquid conditional fails to render or Jekyll build breaks | local smoke fetches layout refs and both assets; the post-merge `gh api` build status + curl loops over all 13 pages + browser check are the production test | revert the commit; `docs/_layouts/default.html` returns to the no-script layout and all pages render as before |
| Review gate ordering / baseline semgrep timeout | run plain `pnpm test` FIRST for the record; keep `pnpm test --testTimeout=15000` LAST in the final gate; `TASKS.md` is not in the review packet file set (the packet carries the plan path `specs/diagrams-render/plan.md`) | rerun the final gate ending in `pnpm test --testTimeout=15000`; omit `TASKS.md` from packet arguments |

## Tasks

1. **T1 — Vendor Mermaid 11.17.2, add the local init script, gate the layout, style and notice.**
   Files: create `docs/assets/mermaid.min.js` and `docs/assets/diagrams.js`; modify
   `docs/_layouts/default.html`, `docs/assets/docs.css`, `THIRD-PARTY-NOTICES.md`.
   Acceptance: `docs/assets/mermaid.min.js` copied from the npm `mermaid@11.17.2` tarball
   (package dist member, file name mermaid.min.js), unmodified, 3 572 661 bytes, sha256
   `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8`, recorded in
   `THIRD-PARTY-NOTICES.md` with project URL, version `11.17.2`, MIT, local path and the byte
   size written as the contiguous digits `3572661` (human-readable form optional);
   `docs/assets/diagrams.js` ≤ 8 192 bytes, no raw hex/http, reads `--ap-*` via
   `getComputedStyle`, selects `pre > code.language-mermaid`, converts to `.mermaid`, calls
   `mermaid.initialize` with `startOnLoad: false`, `theme: "base"`, `securityLevel: "strict"`,
   token `themeVariables` and calls `mermaid.run`, with try/catch fallback to the original `<pre>`;
   layout has only the two local `defer` script tags, both inside the Liquid
   `content contains '<pre><code class="language-mermaid">'` conditional; docs.css has the `.mermaid` panel/overflow
   and `.mermaid svg` max-width rules on tokens; existing `docs/index.html`,
   `docs/assets/site.css` and all 13 `docs/*.md` unchanged.
   verify: `node -e 'const fs=require("fs");const crypto=require("crypto");const lay=fs.readFileSync("docs/_layouts/default.html","utf8");const css=fs.readFileSync("docs/assets/docs.css","utf8");const js=fs.readFileSync("docs/assets/diagrams.js","utf8");const m=fs.readFileSync("docs/assets/mermaid.min.js");const n=fs.readFileSync("THIRD-PARTY-NOTICES.md","utf8");const sha=crypto.createHash("sha256").update(m).digest("hex");const noticeHash=(/sha256[^0-9a-f]{0,12}([0-9a-f]{64})/i.exec(n)||[])[1];const ok=m.length===3572661&&sha==="581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8"&&noticeHash===sha&&n.includes("11.17.2")&&n.includes("MIT")&&n.includes("docs/assets/mermaid.min.js")&&n.includes("3572661")&&(n.includes("mermaid.js.org")||n.includes("github.com/mermaid-js/mermaid"))&&Buffer.byteLength(js)<=8192&&!/(#[0-9a-fA-F]{3,8}\b)/.test(js.replace(/\/\*[\s\S]*?\*\//g,""))&&!js.includes("http")&&["getComputedStyle","--ap-","language-mermaid","mermaid.initialize","mermaid.run","try","catch"].every(s=>js.includes(s))&&lay.includes("assets/mermaid.min.js")&&lay.includes("assets/diagrams.js")&&lay.includes("content contains \u0027<pre><code class=\"language-mermaid\">\u0027")&&(lay.match(/<script\b/gi)||[]).length===2&&!/<script(?![^>]*\bsrc=)[^>]*>/i.test(lay)&&css.includes(".mermaid")&&/\.mermaid[^{]*\{[^}]*overflow-x\s*:\s*auto/i.test(css)&&/\.mermaid[^{]*svg[^{]*\{[^}]*max-width\s*:\s*100%/i.test(css);process.exit(ok?0:1)'`

2. **T2 — Extend the docs-pages validator and tests for the two scripts and assets.**
   Files: modify `src/docs-pages.ts`, `src/docs-pages.test.ts`.
   Acceptance: `DocsPagesInput` gains `mermaidJs`, `diagramsJs`, `thirdPartyNotices`; D4 allows
   only the two relative deferred scripts inside the Liquid conditional and still rejects inline,
   external, protocol-relative, root-absolute, arbitrary local, duplicated or ungated scripts;
   D6 requires the `.mermaid` overflow and `.mermaid svg` max-width rules; D9 enforces asset
   existence, pinned size/sha256, notice match, version/URL/MIT/path/size notice, diagrams.js
   budget and token/API content; real input validates with zero issues over the 13 pages; fence
   counts 17/7/3/1 (28) on 4 pages and zero on the other 9 asserted; fixtures (m)–(r) added with
   `describe("rejects the known-bad fixtures", …)` and one test per fixture label; TypeScript
   follows `strict`, `verbatimModuleSyntax`, erasable syntax (`AGENTS.md:27-29`).
   verify: `pnpm exec vitest run src/docs-pages.test.ts` (negative control:
   `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"`, non-zero
   matched/passed count, one per fixture label)

3. **T3 — Extend the static-serve smoke for JS assets.**
   File: modify `scripts/check-docs-site.mjs`.
   Acceptance: `CONTENT_TYPES[".js"]` is `application/javascript; charset=utf-8`; layout refs include
   `assets/mermaid.min.js` and `assets/diagrams.js`, fetched under `/openscan/` with 200 and
   `application/javascript`; explicit fetches of both assets are 200, JS content type, non-empty; existing
   landing, docs.css and 13 doc page checks and the `docs-site smoke: ok` output remain.
   verify: `node scripts/check-docs-site.mjs`

4. **T4 — Record the work package in `TASKS.md`.**
   File: modify `TASKS.md`.
   Acceptance: new section for the diagrams work package with rows **11.1–11.5** in the legend
   format of `TASKS.md:5` (next free rows after 9.x and 10.x); row gates record the measured
   Mermaid size/sha256, test counts, smoke and package results; each row becomes `done` only with
   recorded gate output; no `ready` row remains at ship.
   verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
   (exits 0 once rows 11.1–11.5 are done; intermediate failure is expected while rows are open)

5. **T5 — Run the full verification gate and record outputs.**
   Files: modify `TASKS.md` (rows 11.1–11.4 gate outputs).
   Acceptance: Verification commands 1–4 and 6–13 pass (command 5 plain `pnpm test` is recorded as
   the expected baseline semgrep-timeout failure); the final-gate command ends with the green
   `pnpm test --testTimeout=15000` as the LAST test-like command; outputs (including tarball size)
   are pasted into rows 11.2–11.4.
   verify: `pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && pnpm test --testTimeout=15000`

6. **T6 — Pass the review gate, record its verdict, and close the task gate.**
   Files: modify `TASKS.md` (row 11.5); apply any review findings to the changed files, then
   re-run T5 if bytes change.
   Acceptance: the parent builds the review packet over the plan artefact
   `specs/diagrams-render/plan.md` and the changed files (`TASKS.md` is not included); reviewer
   ends with `REVIEW-VERDICT: ship`; verdict and packet path are recorded in row 11.5, which is
   then marked `done`; editing `TASKS.md` after the verdict is safe because it is neither a code
   extension nor a plan artefact in the review file set; then run the T6 completion step and
   confirm `plan-state --require-complete` exits 0; after merge, run Verification commands 15 and
   16 against <https://simonmak-ascent.github.io/openscan/> as the production test over all 13
   pages (4 diagram + 9 non-diagram).
   verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
