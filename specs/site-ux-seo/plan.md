# Plan — site UX, accessibility, technical SEO and AI-SEO alignment for the GitHub Pages site

**Depth: cross-cutting, one area** (the GitHub Pages website under `docs/` plus its validators, tests and smoke script).
**Branch:** `docs/ux-seo-improvements`, base `origin/main` at `72da4e7`.

## Decision

Deliver one coherent GitHub Pages PR that (1) makes the three Ascent Partners guides first-class,
correctly styled and linked pages, (2) adds complete per-page SEO/AI-SEO metadata, favicon, a
static `docs/404.html` and `docs/llms.txt`, (3) closes the two accessibility gaps (diagram names and
skip-link focus), and (4) keeps the existing dark Ascent-token design, zero-CDN/zero-external-asset
model and every validator/smoke invariant green by extending them rather than weakening them.

Scope decisions:

1. **Guides become rendered pages with a guide layout.** The three files
   `docs/guides/Ascent_Partners_AI_Security_Guide.md`, `docs/guides/Ascent_Partners_API_Security_Guide.md`
   and `docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md` have front matter with
   `title/subtitle/author/date` but no `layout:` (`docs/guides/Ascent_Partners_AI_Security_Guide.md:1-6`),
   so Jekyll renders them through `docs/_layouts/default.html`, whose relative asset and home
   links resolve under `/openscan/guides/...` (404 live) — see
   `docs/_layouts/default.html:9-10`. Add `docs/_layouts/guide.html`: standalone dark layout on
   `../assets/site.css` + `../assets/docs.css` + `../assets/favicon.svg`, header/nav/footer with
   `../index.html` and `../index.html#...` links, skip link to `#main`, `<main id="main"
   class="wrap docs-main" tabindex="-1">`, a guide header with the page `title` as the single
   `<h1>`, subtitle/author/date meta, a PDF download link driven by front-matter `pdf`, the Liquid
   content placeholder, a guides-series nav to the three sibling guide pages, and the same
   exact-fence-marker gated `../assets/mermaid.min.js` + `../assets/diagrams.js` deferred scripts.
   Add `layout: guide`, `pdf: <filename>` and `description:` to the three guides' front matter;
   bodies stay unchanged except the one stale appendix fix in item 8 and wrapping the two mermaid
   fences that contain the hexagon label GOVERN (written with double-brace delimiters in the
   source) in Liquid raw guard tags — Liquid strips the tags and leaves the fence intact —
   otherwise Jekyll's Liquid pass would blank the label before Markdown. Keep `docs/guides/assets/guide.css`
   as the pandoc/PDF print stylesheet (do not link it from HTML); raise its print running-header
   colour from `#7a8796` (`docs/guides/assets/guide.css:14`, `:22`, `:28`; 3.66:1 on white) to
   `#44505f` (same ink already used at `docs/guides/assets/guide.css:141`; contrast ≥ 4.5:1).
   Add guide-only prose/meta/series styles to `docs/assets/docs.css` using `var(--ap-...)` tokens
   only.
2. **Landing-page discovery.** No new guides index page is needed: add the three guides, their
   three PDFs, and the three top-level docs pages missing from the current landing list
   (`docs/container.md`, `docs/owasp-asvs.md`, `docs/threat-model.md`, linked as
   `href="container.html"`, `href="owasp-asvs.html"`, `href="threat-model.html"`) to the landing
   `#docs` list in `docs/index.html` (currently 7 doc links at `docs/index.html:163-180`, now 10
   doc links), plus new guide/PDF link expectations in `DOC_PAGE_LINKS` / `src/docs-site.ts:40-48`.
   The other three top-level pages (`docs/openscan-container-plan.md`,
   `docs/plan-github-pages.md`, `docs/plan-docs-pages.md`) are internal process documents and
   deliberately stay unlinked from the landing page. Every guide links the other two via the
   guide layout; the 404 page links home, docs and guides.
3. **SEO/AI-SEO metadata everywhere.** Add non-empty `description:` front matter to all 13
   top-level `docs/*.md` pages (the set at `src/docs-pages.ts:5-19`) and the 3 guides. Add to
   both layouts: canonical via the Liquid `absolute_url` filter on `page.url`; OpenGraph
   (`og:title`, `og:description`, `og:url`, `og:type`, `og:site_name`) and Twitter
   (`twitter:card`, `twitter:title`, `twitter:description`) meta; favicon
   `<link rel="icon" type="image/svg+xml" ...>`; and one inline JSON-LD block (`WebSite` +
   `TechArticle`) using Liquid `jsonify` for string values. Add to `docs/index.html`: favicon,
   OpenGraph/Twitter tags, and one inline JSON-LD block (`SoftwareApplication` +
   `SoftwareSourceCode`, no `softwareVersion` — no version claim is added). Add a small
   `docs/assets/favicon.svg`, a curated `docs/llms.txt` (plain text, no front matter, served
   verbatim), and a static dark `docs/404.html` with `<meta name="robots" content="noindex">`,
   a single `h1`, no script, and links home, docs and guides (relative `/openscan/` paths are the
   one deliberate exception because GitHub Pages serves the custom 404 at arbitrary URL depths;
   smoke and live checks confirm it).
4. **Validator extensions, not weakening.** In `src/docs-pages.ts`:
   - `D1-frontmatter`: require non-empty `description:` on all 13 top-level pages, and reject an
     unquoted front-matter value containing a colon-space sequence (YAML plain-scalar rule; a
     quoted description is required) (and update the
     front-matter test regex at `src/docs-pages.test.ts:65` to tolerate the added line).
   - `D4-no-external`: allow exactly one inline `<script type="application/ld+json">` block in
     each layout whose body parses as JSON after Liquid output expressions are replaced with a
     JSON string placeholder; still reject any other inline script, external/protocol-relative/
     root-absolute sources, unexpected attributes, duplicates and ungated allowed scripts. Its
     local-ref loop skips `href`/`src` values containing Liquid delimiter characters (so the
     Liquid-valued canonical href is accepted), while non-Liquid missing local refs fail. Keep
     the exact rendered-fence conditional at `src/docs-pages.ts:171` and the default-layout script
     allowlist unchanged. The local-ref loops (`src/docs-pages.ts:232-252`) skip `href`/`src`
     values containing Liquid delimiter characters (the canonical absolute_url href), while any
     non-Liquid local ref still resolves to an existing file under `docs/`.
   - `D9-mermaid-assets`: require the accessibility tokens in `docs/assets/diagrams.js`
     (`role`, `aria-label`, `namespaceURI`, `createElementNS`, in addition to the existing
     token/API list at `src/docs-pages.ts:49-57`), still no `http`, raw hex or `url(`, and keep
     the 8 192-byte budget (currently 3 707 bytes).
   - New `D10-guides`: exactly the 3 guide stems; each guide front matter has `layout: guide`,
     non-empty `title`, `subtitle`, `author`, `date`, `description`, `pdf` and rejects an
     unquoted front-matter value containing a colon-space sequence (YAML plain-scalar rule);
     body after an optional blank line starts with `## `
     (no markdown `h1`); `pdf` names an existing non-empty `docs/guides/<pdf>` starting with
     `%PDF-`; fence counts are 4 (AI), 3 (API), 4 (Open Source) = 11; the guide layout has
     `lang="en"`, skip link, header/nav/main with `tabindex="-1"`/footer, exactly one `<h1>`
     driven by page title, subtitle/author/date meta, PDF link driven by the `pdf` front-matter
     field, content placeholder, sibling-series nav, canonical/OG/Twitter/favicon, one valid
     inline JSON-LD block, relative `../assets/site.css`, `../assets/docs.css`,
     `../assets/favicon.svg`, `../assets/mermaid.min.js`, `../assets/diagrams.js` and
     `../index.html`/`../index.html#<anchor>` links resolving to real `docs/` files (the D4 and
     D10 local-ref loops skip values containing Liquid delimiter characters, as
     `scripts/check-docs-site.mjs:124` already does for layout refs), no
     root-absolute/protocol-relative/external refs (including the external `<img|source|iframe>`
     and asset-bearing `<link>` rel checks applied to the guide layout too), and the two local
     scripts gated by the exact rendered-fence marker; guide bodies have no unwrapped Liquid
     delimiters (the same raw-guard-aware check as D1, applied to the 3 guides); guide layout
     budget ≤ 12 288 bytes.
   - New `D11-static-assets`: `docs/404.html` (dark `color-scheme`, `noindex`, one `h1`,
     `main id="main" tabindex="-1"`, no script, stylesheet `/openscan/assets/site.css`, links to
     home, docs (`href="/openscan/index.html#docs"`) and guides, budget ≤ 8 192 bytes);
     `docs/llms.txt` (no front matter, non-empty, lists the docs/guides/PDF
     URLs, budget ≤ 8 192 bytes); `docs/assets/favicon.svg` (`<svg` with `viewBox`, no script,
     budget ≤ 2 048 bytes); `docs/guides/assets/guide.css` print-header colour `#44505f` with
     WCAG contrast ≥ 4.5:1 against `#ffffff` (reuse `contrastRatio` from `src/docs-site.ts`).
   In `src/docs-site.ts`: `V1` requires `tabindex="-1"` on `main id="main"`; `V2` allows exactly
   one inline valid `application/ld+json` script in `docs/index.html` and still rejects every
   other script/ref; `V4` requires the 10 docs links plus 3 guide page links and 3 guide PDF
   links, canonical, OG/Twitter tags and the favicon link; `V8` budget is explicitly raised for
   the bigger landing HTML from 16 384 to 20 480 bytes and the combined HTML+CSS budget from
   32 768 to 36 864 bytes (CSS budget stays 16 384), with `src/docs-site.test.ts:52-55` updated
   to match.
5. **Accessibility.** `docs/assets/diagrams.js` (currently 111 lines; `mermaid.run` at line 97)
   gains a post-render loop that sets `role="img"` and a non-empty `aria-label` plus an SVG
   `<title>` (created with `svg.namespaceURI` and `document.createElementNS`) on each rendered
   SVG, using the nearest preceding `h1`–`h6` text in the document or the fallback
   `OpenScan diagram`. After a partial failure the original `<pre>` is still restored. `main
   id="main"` gets `tabindex="-1"` in `docs/_layouts/default.html:35`, `docs/_layouts/guide.html`,
   `docs/index.html:32` and `docs/404.html` so the skip link moves focus to main.
6. **Smoke coverage.** Extend `scripts/check-docs-site.mjs` (`CONTENT_TYPES` at lines 15-20):
   add text (`text/plain; charset=utf-8`), SVG (`image/svg+xml`) and PDF
   (`application/pdf`); serve real static files under `/openscan/` for `docs/llms.txt`, `docs/404.html` and
   `guides/*.pdf`; serve `/openscan/guides/<stem>.html` by mapping to `docs/guides/<stem>.md`; serve
   `docs/404.html` with status 404 and `text/html` for unknown `/openscan/` paths; resolve guide
   layout local refs relative to `/openscan/guides/` (so `../assets/...` → `/openscan/assets/...`
   and `../index.html` → `/openscan/index.html`) and fetch them with the right content types;
   fetch `docs/llms.txt`, `docs/assets/favicon.svg`, `docs/404.html`, the 3 guide pages and 3 guide PDFs; keep
   every existing landing, layout, docs.css, 13 top-level page and script-asset check and the
   `docs-site smoke: ok` output.
7. **Test/fixture discipline.** Extend `src/docs-pages.ts` input with `guideLayoutHtml`,
   `guides`, `guideCss`, `guidePdfs`, `notFoundHtml`, `llmsTxt`, `faviconSvg`; `src/docs-pages.test.ts`
   reads them from the real tree and adds known-bad fixtures for every new rule inside the same
   `describe("rejects the known-bad fixtures", …)` block, one test per fixture label, keeping
   fixtures (a)–(r) green. Append fixtures to `src/docs-site.test.ts` for the V1/V2/V4/V8 changes.
8. **Content trust.** Do not add any version claim (the worktree still has `package.json:3`
   `"1.0.0"` while AGENTS.md states 1.0.1). The guide PDFs are verified artefacts with no build
   script in the repo; do not regenerate them. Make one minimal factual fix to the stale appendix
   of `docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md`: replace the
   mid-migration/no-CLI paragraph and quick-start block at lines 563-575 with current OpenScan
   facts (`node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json`,
   `node src/cli.ts serve`, the current test/lab contract, and the corrected tool count "13 command
   adapters plus the `zap-baseline` and `lab` code plugins" matching `AGENTS.md:87`); use the same
   corrected count in `docs/llms.txt`; no other guide prose changes.
9. **Out of scope (explicit).** Kramdown table `scope`/captions (would require markdown table
   rewrites or a kramdown extension; recorded as a limitation), Mermaid `accTitle` edits in every
   fence (solved generically in JS), lazy-loading or pre-rendering Mermaid, PDF retagging/rebuild,
   renaming guide URLs, site search JS, analytics/Search Console, version claims, and other stale
   guide prose. Budgets are only changed where explicitly stated (landing HTML/combined in V8),
   together in validator and test.

## Open questions

1. **Why are the guide assets 404 live?** Evidence: the guide front matter lacks `layout:`
   (`docs/guides/Ascent_Partners_AI_Security_Guide.md:1-6`) and the default layout's relative
   `assets/site.css` / `assets/docs.css` links (`docs/_layouts/default.html:9-10`) resolve under
   `/openscan/guides/...`; live pages at
   <https://simonmak-ascent.github.io/openscan/guides/Ascent_Partners_AI_Security_Guide.html>
   returned 404 for those assets. Settle after merge with the guide page/asset curl checks
   (Verification command 16).
2. **How many mermaid fences do the guides have?** Answered by grep: 4 in
   `docs/guides/Ascent_Partners_AI_Security_Guide.md` (first at line 78), 3 in
   `docs/guides/Ascent_Partners_API_Security_Guide.md` (first at line 60) and 4 in
   `docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md` (first at line 41) = 11;
   top-level pages stay 17/7/3/1 = 28 on 4 pages and 0 on 9 (`src/docs-pages.test.ts:89-110`).
   The new D10 test asserts the 4/3/4 counts; post-merge browser check asserts 4/3/4 SVGs.
3. **Are the guide PDFs real, current artefacts?** Answered: `docs/guides/Ascent_Partners_AI_Security_Guide.pdf`,
   `docs/guides/Ascent_Partners_API_Security_Guide.pdf` and
   `docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.pdf` exist in the tree and the
   live site serves them with `application/pdf`; there is no PDF build script in the repository.
   Regeneration/retagging is out of scope; D10 checks each PDF is non-empty and starts with
   `%PDF-`, smoke checks 200 + `application/pdf`, and the live URL
   <https://simonmak-ascent.github.io/openscan/guides/Ascent_Partners_AI_Security_Guide.pdf>
   is the production check for the PDF content type.
4. **Which version should the site claim?** Not answered by this change: `package.json:3` says
   `"1.0.0"` while `AGENTS.md:3` says `OpenScan 1.0.1`. No version claim is added; the operator
   settles the version mismatch separately.
5. **Can kramdown tables get `scope`/captions?** Not without rewriting markdown tables (e.g.
   `docs/tools.md:8-24`) or adding a kramdown extension; descoped and recorded in Risks.
6. **What about the stale appendix prose in the Open Source guide?** `docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md:563-575`
   says the tree is mid-migration with no scanner CLI and lists old `pnpm start`/43-test
   commands. Decision: one minimal factual fix in T1 (see Decision item 8), covered by a grep
   verify; no other guide prose is edited.
7. **Is a real browser/Playwright check available?** **Unverified** in this planning role: no
   Playwright dependency in `package.json:53-57`; the estate browser tooling is external (headed
   Chrome over CDP `http://172.22.0.1:9223` via `~/.local/bin/win-chrome-cdp.sh`). Settle after
   merge with Verification command 17 against
   <https://simonmak-ascent.github.io/openscan/guides/Ascent_Partners_AI_Security_Guide.html> and
   the other pages.
8. **Is the full suite green on this machine?** Observed on `origin/main` here: plain `pnpm test`
   fails the pre-existing semgrep integration test at `plugins/semgrep/index.test.ts:43` (5 s
   vitest default timeout; ~6.5 s here); the green invocation is `pnpm test --testTimeout=15000`
   (baseline `TASKS.md:163`: 57 files, 285 passed / 8 skipped before this change; new tests raise
   the counts). Run plain `pnpm test` FIRST for the record and keep the green
   `pnpm test --testTimeout=15000` LAST so the review gate retains the green run as evidence.
9. **Do we need a guides index page?** Decision: no new index. Each guide has a series nav and
   the landing `#docs` list links all 3 guides and their PDFs; the live
   <https://simonmak-ascent.github.io/openscan/guides/> directory currently returns 404, and the
   landing links plus `docs/404.html` home/docs links provide discovery. Settle with the
   landing/smoke checks; adding an index later is cheap.
10. **Which TASKS rows are free?** `TASKS.md:5` is the legend; rows 12.1–12.4 and 13.1 already exist
    (last row at `TASKS.md:163`), so this work package uses the next free rows **14.1–14.6**
    (not 13.x).
11. **Can Liquid-interpolated JSON-LD be validated statically?** Yes by plan: D4/D10 replace
    each Liquid output expression with a JSON string placeholder before `JSON.parse`; landing
    JSON-LD is static and parsed directly. Fixtures (y) for layouts and (n) for the landing page
    prove invalid JSON/extra scripts fail (existing fixture block at
    `src/docs-site.test.ts:63-151`; new fixtures appended there and at
    `src/docs-pages.test.ts:113-244`). Settle in T4 tests.

## File-by-file change list

| path | action | change (identifiers, not bodies) | why |
|---|---|---|---|
| `docs/_layouts/guide.html` | new | standalone dark guide layout ≤ 12 288 B: meta charset/viewport/color-scheme/description; `<title>`; canonical via `absolute_url`; OG/Twitter meta; favicon `../assets/favicon.svg`; stylesheets `../assets/site.css` + `../assets/docs.css`; one inline JSON-LD (`WebSite` + `TechArticle`, Liquid `jsonify` strings); skip link `#main`; header `.site-header`/`.wrap .header-inner` with wordmark `../index.html` and nav to `../index.html` + six anchors + GitHub; `<main id="main" class="wrap docs-main" tabindex="-1">`; `<article class="docs-body guide-body">` with `<h1>` from `page.title`, subtitle, author/date meta, PDF link from the `pdf` front-matter field, Liquid content placeholder, and series nav to the 3 sibling guide pages; script tags `../assets/mermaid.min.js` + `../assets/diagrams.js` deferred inside the exact rendered-fence-marker conditional; footer with MIT/not-certified/lab warning; no other script/external refs | fixes broken guide assets and adds guide chrome/metadata |
| `docs/guides/Ascent_Partners_AI_Security_Guide.md` | modify | front matter adds `layout: guide`, `pdf: Ascent_Partners_AI_Security_Guide.pdf`, `description:`; wrap the mermaid fence containing the double-brace GOVERN hexagon label in Liquid raw guard tags; rest of body unchanged | render through guide layout, link PDF, preserve GOVERN label |
| `docs/guides/Ascent_Partners_API_Security_Guide.md` | modify | front matter adds `layout: guide`, `pdf: Ascent_Partners_API_Security_Guide.pdf`, `description:`; body unchanged | same |
| `docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md` | modify | front matter adds `layout: guide`, `pdf: Ascent_Partners_Open_Source_Cyber_Security_Guide.pdf`, `description:`; wrap the mermaid fence containing the double-brace GOVERN hexagon label in Liquid raw guard tags; replace stale appendix paragraph/quick-start at lines 563-575 with current OpenScan commands and the factual count "13 command adapters plus the `zap-baseline` and `lab` code plugins"; rest of body unchanged | same + content-trust fix + preserve GOVERN label |
| `docs/guides/assets/guide.css` | modify | print running-header/bottom colour `#7a8796` at lines 14, 22, 28 → `#44505f` (contrast ≥ 4.5:1 on white); no other print rules changed | WCAG AA print contrast |
| `docs/_layouts/default.html` | modify | head adds canonical (`absolute_url`), OG/Twitter meta, favicon `href="assets/favicon.svg"`, one inline JSON-LD (`WebSite` + `TechArticle`); `main` gains `tabindex="-1"`; existing script gate/allowlist unchanged | per-page metadata + skip-link focus |
| `docs/index.html` | modify | head adds favicon `href="assets/favicon.svg"`, OG/Twitter meta, one inline JSON-LD (`SoftwareApplication` + `SoftwareSourceCode`, no version); `main` gains `tabindex="-1"`; `#docs` list adds `href="container.html"`, `href="owasp-asvs.html"`, `href="threat-model.html"` (10 doc links), the 3 guide pages and the 3 guide PDF links, while `docs/openscan-container-plan.md`, `docs/plan-github-pages.md` and `docs/plan-docs-pages.md` stay unlinked (internal process docs); budget raised in V8 | discovery + SEO/AI-SEO |
| 13 top-level `docs/*.md` pages (`architecture`, `plugins`, `tools`, `release`, `openscan-design`, `openscan-v2-addendum`, `openscan-release-plan`, `openscan-container-plan`, `owasp-asvs`, `container`, `threat-model`, `plan-github-pages`, `plan-docs-pages`) | modify | front matter adds non-empty `description:` on each; bodies unchanged | per-page meta description |
| `docs/assets/favicon.svg` | new | small SVG mark (`viewBox`, `<svg`, no script, ≤ 2 048 B) matching the dark/accent palette | favicon |
| `docs/404.html` | new | static dark page ≤ 8 192 B: `noindex`, `color-scheme dark`, stylesheet `/openscan/assets/site.css`, favicon `/openscan/assets/favicon.svg`, skip link, header, `main id="main" tabindex="-1"`, single `h1` "Page not found", links to home, docs (`href="/openscan/index.html#docs"`) and guides, no script | custom 404 |
| `docs/llms.txt` | new | curated plain-text index ≤ 8 192 B, no front matter: site summary and Tool catalogue entry both use the corrected count "13 command adapters plus the `zap-baseline` and `lab` code plugins", docs absolute URLs, guide page and PDF URLs, repo links | AI-SEO |
| `docs/assets/docs.css` | modify | add `.guide-header`, `.guide-subtitle`, `.guide-meta`, `.guide-pdf`, `.guides-series` styles using `var(--ap-...)` only; keep existing rules and ≤ 12 288 B budget | guide chrome/prose styling |
| `docs/assets/diagrams.js` | modify | post-render loop over SVGs: `role="img"`, non-empty `aria-label` and `<title>` from nearest preceding `h1`–`h6` (fallback `OpenScan diagram`) via `svg.namespaceURI`/`createElementNS`; keep token read, mermaid init/run, try/catch restore, no raw hex/http, ≤ 8 192 B | diagram accessibility |
| `src/docs-pages.ts` | modify | `DocsPagesInput` gains `guideLayoutHtml`, `guides`, `guideCss`, `guidePdfs`, `notFoundHtml`, `llmsTxt`, `faviconSvg`; D1 requires `description:`; D4 allows one inline valid `application/ld+json` plus existing script rules; D9 adds `role`/`aria-label`/`namespaceURI`/`createElementNS`; new `D10-guides` and `D11-static-assets`; new budgets; reuse `contrastRatio` from `src/docs-site.ts` | validator contract |
| `src/docs-pages.test.ts` | modify | read guide layout/guides/guide.css/guide PDFs/404/llms/favicon; update front-matter regex; add fence counts 4/3/4 (11) and fixtures (s)–(aa) for D1/D4/D9/D10/D11; keep fixtures (a)–(r) and `describe("rejects the known-bad fixtures", …)` | fail-before/pass-after proof |
| `src/docs-site.ts` | modify | V1 requires `tabindex="-1"` on `main id="main"`; V2 allows exactly one inline valid `application/ld+json` script and rejects all other scripts; V4 adds 3 docs pages + 3 guide pages + 3 guide PDFs + canonical/OG/Twitter/favicon; V8 HTML budget 20 480 / combined 36 864 (CSS 16 384 unchanged) | landing validator contract |
| `src/docs-site.test.ts` | modify | budget test updated to 20 480/16 384; new fixtures for V1 tabindex, V2 invalid/extra/external scripts and valid JSON-LD, V4 missing guide/PDF/meta links, V8 landing HTML budget; keep existing fixtures | proof |
| `scripts/check-docs-site.mjs` | modify | `CONTENT_TYPES` adds text, SVG and PDF MIME entries; serve `guides/*.md` as `<stem>.html`, `guides/*.pdf`, `docs/llms.txt`, `docs/404.html`, `docs/assets/favicon.svg`; unknown `/openscan/` paths return `docs/404.html` with status 404; fetch guide layout refs resolved from `/openscan/guides/`, 3 guide pages, 3 PDFs, `docs/llms.txt`, `docs/assets/favicon.svg`, `docs/404.html`; keep all existing checks/output | local smoke covers new surface |
| `TASKS.md` | modify | append work package rows **14.1–14.6** (next free after 12.x/13.1 at `TASKS.md:163`) using the legend at `TASKS.md:5`, gate outputs recorded, no `ready` row at ship | state tracking |
| `specs/site-ux-seo/plan.md` | new | this plan | artefact |

Explicitly unchanged: `docs/_config.yml` (baseurl `/openscan`, `jekyll-sitemap`, no theme),
`docs/assets/mermaid.min.js`, `docs/assets/site.css`, `THIRD-PARTY-NOTICES.md`, the three guide
PDFs, `package.json`, `compliance.json`, application/CLI code, `targets/`.

## Test plan

**`src/docs-pages.ts` / `src/docs-pages.test.ts` (existing 24 tests stay; append fixtures):**

- `D1-frontmatter`: 13 top-level pages still match `EXPECTED_DOC_PAGES`; each front matter has
  `layout: default`, non-empty `title:` and non-empty `description:`, and an unquoted
  front-matter value containing a colon-space sequence is rejected (YAML plain-scalar rule, so
  descriptions must be quoted); update the regex at `src/docs-pages.test.ts:65` to accept the
  added description line; `# ` heading follows front matter; existing Liquid-delimiter checks
  remain.
- `D4-no-external`: default layout allows the two relative deferred scripts gated by the exact
  rendered-fence-marker conditional and now also exactly one inline
  `<script type="application/ld+json">` whose body is valid JSON after Liquid output expressions
  are replaced with a JSON string placeholder; inline non-`ld+json`, external/root-absolute/
  protocol-relative srcs, extra attributes, duplicates and ungated scripts still fail. Its
  local-ref loop skips `href`/`src` values containing Liquid delimiter characters (so the
  Liquid-valued canonical href is accepted); a missing non-Liquid local ref still fails.
- `D9-mermaid-assets`: diagrams.js still ≤ 8 192 B, no raw hex, no `http`/`url(`, contains the
  existing tokens plus `role`, `aria-label`, `namespaceURI`, `createElementNS`; fixtures cover
  removing an accessibility token.
- `D10-guides`: exact 3-guide stem set; each guide front matter has `layout: guide`, non-empty
  `title`, `subtitle`, `author`, `date`, `description`, `pdf`, with unquoted values containing a
  colon-space sequence rejected (YAML plain-scalar rule); body after an optional blank line
  starts `## `; `pdf` exists in `docs/guides` and PDF bytes are non-empty with `%PDF-`; fence
  counts 4/3/4 = 11; guide layout structure/meta/PDF link/series nav/`../` refs/favicon/one valid
  inline JSON-LD/exact-marker script gate; exactly one `<h1>` in the guide layout; layout
  budget ≤ 12 288 B; rejects root-absolute/protocol-relative/external refs (including external
  `<img|source|iframe>` and external asset-bearing `<link>` rels), wrong script paths and a second
  `<h1>`; D10's local-ref loop skips Liquid-delimited values (the Liquid-valued canonical href is
  accepted; a missing non-Liquid local ref still fails) and its raw-guard-aware Liquid check
  rejects unwrapped delimiters in the 3 guides (the real guides with raw-wrapped GOVERN fences
  pass).
- `D11-static-assets`: 404 page (`noindex`, dark, one h1, main tabindex, no script, `/openscan/`
  stylesheet, home and guides links and the docs link `href="/openscan/index.html#docs"`,
  ≤ 8 192 B); llms.txt (no front matter, uses "13 command adapters plus the `zap-baseline` and
  `lab` code plugins" in both its summary and Tool catalogue entry, lists docs/guides/PDF URLs,
  ≤ 8 192 B); favicon.svg (`<svg`, `viewBox`, no script, ≤ 2 048 B); guide.css print header
  `#44505f` with contrast ≥ 4.5:1 and no `#7a8796`.
- New known-bad fixtures appended to the same `describe("rejects the known-bad fixtures", …)`
  (one test per label, existing (a)–(r) unchanged): (s) missing `description:` or an unquoted
  description containing a colon-space sequence on a docs page and on a guide page → D1/D10;
  (t) guide layout with an injected external stylesheet/markup alongside the locals, a second
  `<h1>`, missing `<h1>`/PDF link/series nav, or root-absolute/external refs → D10;
  (u) guide missing `layout: guide`/`pdf`/description, wrong fence count, or
  missing/non-PDF file → D10; (v) guide script gate broad/ungated or wrong `../assets/` path →
  D10; (w) missing/bad 404 (including removing its guides link or its docs link
  `href="/openscan/index.html#docs"`), llms.txt or favicon → D11;
  (x) guide.css contrast regression to
  `#7a8796` → D11; (y) invalid/extra inline JSON-LD in the default layout → D4; (z) diagrams.js
  missing an accessibility token → D9; (aa) inject an unwrapped Liquid delimiter into a guide copy
  → D10 (the real guides with raw-wrapped GOVERN fences pass). Positive note: the real layouts'
  Liquid-valued canonical href is accepted by the D4/D10 local-ref loops; replacing a relative
  asset ref with a missing non-Liquid local path still fails. Fence-count test adds guides 4/3/4
  (total 11) alongside top-level 17/7/3/1 (28) and 0 on 9 pages.
- Negative control: `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"`
  with a non-zero matched/passed count (one per fixture label).

**`src/docs-site.ts` / `src/docs-site.test.ts`:** V1 tabindex; V2 valid single inline JSON-LD and
rejection of invalid JSON, second ld+json, inline non-ld+json and external scripts; V4 requires
container/owasp-asvs/threat-model doc links, 3 guide page links, 3 PDF links,
canonical, OG/Twitter meta and favicon link; V8 updated budget test (`src/docs-site.test.ts:52-55`)
and HTML-over-budget fixture. Existing fixtures and canonical/external-stylesheet test
(`src/docs-site.test.ts:148-151`) stay green.

**Smoke (`scripts/check-docs-site.mjs`):** `docs-site smoke: ok` only if the guide layout's
`../` refs resolve under `/openscan/` with correct types; 3 guide pages and 3 PDFs 200; `docs/llms.txt`
200 `text/plain`; `docs/assets/favicon.svg` 200 `image/svg+xml`; `docs/404.html` 200 HTML; unknown
`/openscan/definitely-not-a-page` returns 404 HTML containing `noindex`; existing 13 pages,
landing, layout assets and scripts unchanged.

**Post-merge production test (Verification commands 16/17):** Pages build `built`; all 13 docs +
3 guides return 200 with one `h1`, canonical + OG + Twitter + valid JSON-LD, landing lists
container/owasp-asvs/threat-model + 3 guides + 3 PDFs; guide pages styled (`../assets/site.css`
resolves to `/openscan/assets/site.css` 200) and link their PDFs; `/openscan/llms.txt` 200
text/plain, `/openscan/assets/favicon.svg` 200 image/svg+xml, 404 served for a bogus path; browser
check: guide SVGs 4/3/4, top-level 17/7/3/1, all diagram SVGs non-empty `aria-label`/`title`,
guide pages zero console errors and same-origin scripts only, 9 non-diagram top-level pages zero
scripts, skip link focuses `main`, guide PDFs downloadable.

## Verification commands

| # | command | expected |
|---|---|---|
| 1 | `pnpm exec vitest run src/docs-pages.test.ts` | docs-pages tests pass (real 13+3 guides + 404/llms/favicon valid; new fixtures (s)–(aa)) |
| 2 | `pnpm exec vitest run src/docs-pages.test.ts -t "rejects the known-bad fixtures"` | negative control passes with non-zero matched/passed count (one per fixture label) |
| 3 | `pnpm exec vitest run src/docs-site.test.ts` | landing validator tests and fixtures pass |
| 4 | `pnpm exec vitest run src/docs-site.test.ts -t "rejects the known-bad fixtures"` | landing negative control passes |
| 5 | `node scripts/check-docs-site.mjs` | prints `docs-site smoke: ok`, exit 0 |
| 6 | `pnpm typecheck` | `tsc --noEmit` clean |
| 7 | `pnpm test` | baseline record only: fails pre-existing semgrep timeout at `plugins/semgrep/index.test.ts:43`; run FIRST |
| 8 | `pnpm test --testTimeout=15000` | green full suite, 0 failed / 8 skipped (baseline `TASKS.md:163`: 57 files, 285 passed / 8 skipped; new tests add to counts); LAST test-like command |
| 9 | `pnpm --filter owasp-lab test` | 21 lab tests pass |
| 10 | `node src/cli.ts plugins validate templates/plugin` and `node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json` | template valid; scan exit 0 |
| 11 | `pnpm test:e2e` | offline release end-to-end check passes |
| 12 | `pnpm run check:pack` | `pack-check: ok (...)` — new `docs/` files including guides/404/llms/favicon present |
| 13 | `python3 ~/.config/opencode/bin/plan-gate.py specs/site-ux-seo/plan.md` | `PASS` |
| 14 | `python3 ~/.config/opencode/bin/pre-review.py --base origin/main` | `PASS`, no findings |
| 15 | `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | run at **T6**, after row 14.6 is marked done with the reviewer verdict recorded: exit 0 |
| 16 | `gh api repos/simonmak-ascent/openscan/pages/builds/latest --jq .status` plus the live curl loop below | build `built`; 13 docs + 3 guides 200, one `h1`, canonical/OG/Twitter/valid JSON-LD; landing lists new pages/guides/PDFs; guide pages styled and linked to PDFs; `docs/llms.txt` 200 text/plain; `docs/assets/favicon.svg` 200 image/svg+xml; PDFs 200 application/pdf; bogus path returns the custom 404 |
| 17 | browser render check (estate Playwright/browser tooling, after merge) | guides `.mermaid svg` 4/3/4, top-level 17/7/3/1; every diagram SVG has non-empty `aria-label` or `<title>`; guide pages zero console errors and same-origin scripts; 9 non-diagram top-level pages zero scripts; skip link focuses `main`; guide PDFs downloadable; 404 page for bogus path |

**Final gate — T5 command (baseline plain `pnpm test` run separately first for the record; green
suite LAST):**

```bash
pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && pnpm test --testTimeout=15000
```

**T6 completion step (after the reviewer verdict is recorded and row 14.6 is marked done):**

```bash
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

**Post-merge live curl check (13 docs + 3 guides + 404/llms/favicon/PDFs):**

```bash
for p in architecture container openscan-container-plan openscan-design openscan-release-plan openscan-v2-addendum owasp-asvs plan-docs-pages plan-github-pages plugins release threat-model tools; do
  body=$(curl -fsS "https://simonmak-ascent.github.io/openscan/$p.html") || exit 1
  n=$(printf '%s' "$body" | grep -o '<h1[ >]' | wc -l); [ "$n" -eq 1 ] || exit 1
  printf '%s' "$body" | grep -q 'assets/site.css' || exit 1
  printf '%s' "$body" | grep -q 'assets/docs.css' || exit 1
done
for p in Ascent_Partners_AI_Security_Guide Ascent_Partners_API_Security_Guide Ascent_Partners_Open_Source_Cyber_Security_Guide; do
  body=$(curl -fsS "https://simonmak-ascent.github.io/openscan/guides/$p.html") || exit 1
  n=$(printf '%s' "$body" | grep -o '<h1[ >]' | wc -l); [ "$n" -eq 1 ] || exit 1
  printf '%s' "$body" | grep -q 'assets/site.css' || exit 1
  printf '%s' "$body" | grep -q "guides/$p.pdf" || exit 1
  curl -fsSI "https://simonmak-ascent.github.io/openscan/guides/$p.pdf" | grep -qi 'content-type: application/pdf' || exit 1
done
curl -fsS https://simonmak-ascent.github.io/openscan/ | grep -q 'guides/Ascent_Partners_AI_Security_Guide.html'
curl -fsS https://simonmak-ascent.github.io/openscan/ | grep -q 'container.html'
curl -fsS https://simonmak-ascent.github.io/openscan/ | grep -q 'owasp-asvs.html'
curl -fsS https://simonmak-ascent.github.io/openscan/ | grep -q 'threat-model.html'
curl -fsSI https://simonmak-ascent.github.io/openscan/llms.txt | grep -qi 'content-type: text/plain'
curl -fsSI https://simonmak-ascent.github.io/openscan/assets/favicon.svg | grep -qi 'content-type: image/svg+xml'
code=$(curl -s -o /tmp/openscan-404.html -w '%{http_code}' https://simonmak-ascent.github.io/openscan/definitely-not-a-page)
[ "$code" = "404" ] && grep -q 'noindex' /tmp/openscan-404.html
```

**Browser render check (after merge, estate Playwright/browser tooling).** Open the 3 guide URLs
and the 4 diagram pages (`tools`, `architecture`, `plugins`, `openscan-design`);
wait for `.mermaid svg`; assert guides 4/3/4 and top-level 17/7/3/1; assert every diagram SVG has a
non-empty `aria-label` or `<title>`; assert guide pages have zero console errors and only
same-origin scripts (`/openscan/assets/mermaid.min.js`, `/openscan/assets/diagrams.js`); assert
the 9 non-diagram top-level pages have zero script elements; activate the skip link on a guide and
assert focus lands on `main`; confirm each guide PDF download link returns 200 `application/pdf`.

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| Guide layout adds a second `h1` or loses the single `h1` (markdown body after an optional blank line begins with `##`) | guide layout renders `<h1>` from `page.title`; D10 requires `<h1>` in guide layout and bodies (after an optional blank line) starting `## `; post-merge curl/browser counts one `<h1>` | revert the commit; guides fall back to the previous (broken-asset) default rendering, or fix the guide layout |
| Guide relative refs (`../assets/...`, `../index.html`) still 404 because Jekyll resolves differently | D10 resolves `../` refs against `docs/guides` to existing `docs/` files; smoke resolves guide layout refs from `/openscan/guides/`; post-merge curl checks every guide page and asset 200 | fix the ref paths or revert the commit |
| Landing HTML exceeds its budget after new links/meta/JSON-LD | V8 budget explicitly raised to 20 480 B HTML / 36 864 B combined in `src/docs-site.ts` and `src/docs-site.test.ts`; current HTML 12 805 B has room; test asserts real size and >budget fixture fails | trim optional markup or raise the budget deliberately in validator + test together, never one alone |
| Invalid JSON-LD or an extra script slips into layouts/landing | D4/D10/V2 parse JSON after placeholder substitution and allow exactly one inline `application/ld+json`; fixtures cover invalid JSON, second block, external/inline non-ld+json and other attributes | revert the offending block; validator and smoke go green again |
| Diagram accessibility labels are poor or missing after render | `docs/assets/diagrams.js` derives labels from the nearest preceding heading with a fixed fallback; D9 requires the tokens; browser check asserts every SVG has non-empty `aria-label`/`<title>` | refine the heading selection in `docs/assets/diagrams.js` or revert the commit |
| Guide print CSS contrast fix touches PDF styling unexpectedly | only the three `#7a8796` print header/bottom colours change to `#44505f` (already used elsewhere in the file); PDFs are not regenerated | revert `docs/guides/assets/guide.css` |
| Guide content fix introduces a factual error | minimal appendix edit limited to current OpenScan commands/facts already in README/CLI; grep verify checks old stale text is gone; reviewer checks the diff | revert the guide body edit only |
| Smoke script's new 404/static-file routing weakens existing checks or path containment | keep separator-aware containment (`assetsDir + sep`, `docsDir + sep`), still fetch all 13 top-level pages/layout/assets, and add guide/static checks; existing tests invoke it | revert `scripts/check-docs-site.mjs` |
| Review gate ordering / baseline semgrep timeout | run plain `pnpm test` FIRST for the record; keep `pnpm test --testTimeout=15000` LAST; `TASKS.md` is not in the review packet file set (packet carries the plan path `specs/site-ux-seo/plan.md`) | rerun the final gate ending in `pnpm test --testTimeout=15000`; omit `TASKS.md` from packet arguments |
| Descoped accessibility issue (kramdown table `scope`/captions) remains | recorded as a limitation in this plan and Decision item 9; not claimed fixed | n/a — follow-up markdown/extension work |

## Tasks

1. **T1 — Guide layout, guide front matter, print contrast, minimal appendix fix and guide styles.**
   Files: create `docs/_layouts/guide.html`; modify the 3 `docs/guides/Ascent_Partners_*.md`,
   `docs/guides/assets/guide.css`, `docs/assets/docs.css`.
   Acceptance: guide layout has the structure in Decision item 1 (dark chrome, `../assets/site.css`,
   `../assets/docs.css`, `../assets/favicon.svg`, `../index.html` nav, skip link, `main id="main"
   tabindex="-1"`, one `<h1>` from `page.title`, subtitle/author/date/PDF link from the `pdf` front-matter field,
   content placeholder, series nav, canonical/OG/Twitter/JSON-LD, exact-marker-gated
   `../assets/mermaid.min.js` + `../assets/diagrams.js` deferred scripts, footer MIT/not-certified/
   lab warning, no other script/external refs); guide front matter has `layout: guide`, `pdf`,
   `description`; bodies after an optional blank line begin `## `; the two guides' GOVERN fences
   are wrapped in Liquid raw guard tags; guide.css header colour is `#44505f` not `#7a8796`; Open
   Source guide appendix no longer says mid-migration/no scanner CLI; docs.css guide rules use
   tokens only and stays ≤ 12 288 B.
   verify: `node -e 'const fs=require("fs");const layout=fs.readFileSync("docs/_layouts/guide.html","utf8");const guides=["Ascent_Partners_AI_Security_Guide","Ascent_Partners_API_Security_Guide","Ascent_Partners_Open_Source_Cyber_Security_Guide"];const fms=guides.every(g=>{const s=fs.readFileSync("docs/guides/"+g+".md","utf8");return /^---\n/.test(s)&&s.includes("layout: guide")&&s.includes("pdf: "+g+".pdf")&&s.includes("description:")&&/^---\n[\s\S]*?\n---\n\n?## /.test(s)});const rawOk=["Ascent_Partners_AI_Security_Guide","Ascent_Partners_Open_Source_Cyber_Security_Guide"].every(g=>{const s=fs.readFileSync("docs/guides/"+g+".md","utf8");return s.includes("GOVERN")&&s.includes("raw")&&s.includes("endraw")});const css=fs.readFileSync("docs/guides/assets/guide.css","utf8");const os=fs.readFileSync("docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md","utf8");const ok=fms&&rawOk&&layout.includes("lang=\"en\"")&&layout.includes("tabindex=\"-1\"")&&layout.includes("assets/site.css")&&layout.includes("assets/docs.css")&&layout.includes("assets/favicon.svg")&&layout.includes("assets/mermaid.min.js")&&layout.includes("assets/diagrams.js")&&layout.includes("content contains")&&layout.includes("application/ld+json")&&layout.includes("page.title")&&layout.includes("page.pdf")&&layout.includes("index.html")&&!layout.includes("<script src=\"http")&&!css.includes("#7a8796")&&css.includes("#44505f")&&!os.includes("no scanner CLI yet")&&os.includes("node src/cli.ts scan");process.exit(ok?0:1)'`

2. **T2 — Landing and default-layout metadata, descriptions, favicon, llms.txt and 404.**
   Files: create `docs/assets/favicon.svg`, `docs/llms.txt`, `docs/404.html`; modify
   `docs/_layouts/default.html`, `docs/index.html`, and prepend `description:` to the 13
   top-level `docs/*.md` front matters.
   Acceptance: all 13 docs front matters carry non-empty `description:`; both layouts and landing
   carry canonical/OG/Twitter/favicon and exactly one inline JSON-LD block (no version claim);
   landing `main` has `tabindex="-1"`, lists 10 doc links (7 existing + container/owasp-asvs/
   threat-model), the 3 guides and the 3 PDFs, and keeps the three internal process docs
   (`docs/openscan-container-plan.md`, `docs/plan-github-pages.md`, `docs/plan-docs-pages.md`)
   unlinked; no `http(s)` asset URLs in the favicon/og/JSON-LD beyond the site URL/`absolute_url`;
   `docs/assets/favicon.svg` ≤ 2 048 B; `docs/llms.txt` no front matter and lists docs/guides/PDF
   URLs; `docs/404.html` noindex, dark, one h1, main tabindex, no script, links home; landing HTML
   ≤ 20 480 B.
   verify: `node -e 'const fs=require("fs");const idx=fs.readFileSync("docs/index.html","utf8");const lay=fs.readFileSync("docs/_layouts/default.html","utf8");const docs=["architecture","container","openscan-container-plan","openscan-design","openscan-release-plan","openscan-v2-addendum","owasp-asvs","plan-docs-pages","plan-github-pages","plugins","release","threat-model","tools"];const desc=docs.every(d=>{const s=fs.readFileSync("docs/"+d+".md","utf8");return /^---\n[\s\S]*?\ndescription:\s*\S/m.test(s)});const fav=fs.readFileSync("docs/assets/favicon.svg","utf8");const llms=fs.readFileSync("docs/llms.txt","utf8");const nf=fs.readFileSync("docs/404.html","utf8");const ok=desc&&idx.includes("rel=\"icon\"")&&idx.includes("og:title")&&idx.includes("twitter:card")&&idx.includes("application/ld+json")&&idx.includes("tabindex=\"-1\"")&&idx.includes("guides/Ascent_Partners_AI_Security_Guide.html")&&idx.includes("guides/Ascent_Partners_AI_Security_Guide.pdf")&&idx.includes("container.html")&&idx.includes("owasp-asvs.html")&&idx.includes("threat-model.html")&&lay.includes("rel=\"canonical\"")&&lay.includes("absolute_url")&&lay.includes("og:title")&&lay.includes("twitter:card")&&lay.includes("application/ld+json")&&lay.includes("favicon.svg")&&lay.includes("tabindex=\"-1\"")&&fav.startsWith("<svg")&&fav.includes("viewBox")&&!fav.includes("<script")&&Buffer.byteLength(fav)<=2048&&!llms.startsWith("---")&&llms.includes("Ascent_Partners_AI_Security_Guide.pdf")&&Buffer.byteLength(llms)<=8192&&nf.includes("noindex")&&nf.includes("color-scheme")&&nf.includes("tabindex=\"-1\"")&&!nf.includes("<script")&&Buffer.byteLength(idx)<=20480;process.exit(ok?0:1)'`

3. **T3 — Add accessible names to rendered Mermaid SVGs.**
   File: modify `docs/assets/diagrams.js`.
   Acceptance: after `mermaid.run`, every SVG gets `role="img"`, a non-empty `aria-label` and a
   `<title>` element created via `svg.namespaceURI`/`document.createElementNS`, using the nearest
   preceding `h1`–`h6` text or fallback `OpenScan diagram`; init/render errors still restore the
   original `<pre>`; no raw hex, no `http`, no `url(`, file ≤ 8 192 B and still contains the
   existing tokens plus `role`, `aria-label`, `namespaceURI`, `createElementNS`.
   verify: `node -e 'const fs=require("fs");const js=fs.readFileSync("docs/assets/diagrams.js","utf8");const ok=Buffer.byteLength(js)<=8192&&!/(#[0-9a-fA-F]{3,8}\b)/.test(js.replace(/\/\*[\s\S]*?\*\//g,""))&&!js.includes("http")&&["getComputedStyle","--ap-","language-mermaid","mermaid.initialize","mermaid.run","try","catch","role","aria-label","namespaceURI","createElementNS"].every(t=>js.includes(t));process.exit(ok?0:1)'`

4. **T4 — Extend validators, tests and smoke for guides, SEO metadata, 404/llms/favicon and a11y.**
   Files: modify `src/docs-pages.ts`, `src/docs-pages.test.ts`, `src/docs-site.ts`,
   `src/docs-site.test.ts`, `scripts/check-docs-site.mjs`.
   Acceptance: all rules/fixtures in Test plan pass; `DocsPagesInput` reads guide layout/guides/
   guide.css/PDFs/404/llms/favicon; D1/D4/D9 extended; D10-guides and D11-static-assets added;
   docs-site V1/V2/V4/V8 updated with budget 20 480/36 864; smoke serves/fetches guides, PDFs,
   llms.txt, favicon, 404 and bogus-path 404 with the content types; all existing fixtures
   (a)–(r) docs-pages and existing docs-site fixtures stay green;
   `describe("rejects the known-bad fixtures", …)` negative controls have non-zero counts.
   verify: `pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && node scripts/check-docs-site.mjs`

5. **T5 — Record the work package in `TASKS.md` and run the full verification gate.**
   Files: modify `TASKS.md` (rows 14.1–14.6 using the legend at `TASKS.md:5`, next free rows after
   `TASKS.md:163`).
   Acceptance: Verification commands 1–6 and 8–14 pass (command 7 plain `pnpm test` recorded as the
   expected baseline semgrep-timeout failure); final-gate command ends with green
   `pnpm test --testTimeout=15000` as the LAST test-like command; outputs are pasted into rows
   14.1–14.5.
   verify: `pnpm typecheck && pnpm --filter owasp-lab test && node src/cli.ts plugins validate templates/plugin && node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-compliance.json && pnpm test:e2e && pnpm run check:pack && node scripts/check-docs-site.mjs && pnpm exec vitest run src/docs-pages.test.ts && pnpm exec vitest run src/docs-site.test.ts && pnpm test --testTimeout=15000`

6. **T6 — Pass the review gate, record its verdict, and close the task gate.**
   Files: modify `TASKS.md` (row 14.6); apply any review findings to changed files, then re-run T5
   if bytes change.
   Acceptance: the parent builds the review packet over the plan artefact
   `specs/site-ux-seo/plan.md` and the changed files (`TASKS.md` is not included); reviewer ends
   with `REVIEW-VERDICT: ship`; TASKS row 14.6 will record the actual re-review verdict and
   packet path before being marked `done`; editing `TASKS.md` after the verdict is safe because it is not a code extension or a
   plan artefact in the review file set; run the T6 completion step and confirm
   `plan-state --require-complete` exits 0; after merge, run Verification commands 16 and 17
   against <https://simonmak-ascent.github.io/openscan/> as the production test over all 13 docs,
   3 guides, PDFs, 404, llms.txt, favicon and assets.
   verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
