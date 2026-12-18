/** Content validator for the Jekyll-rendered docs pages under `docs/`. */

import { createHash } from "node:crypto"
import { contrastRatio } from "./docs-site.ts"

export const EXPECTED_DOC_PAGES = [
  "ai-assistance",
  "ai-assistance-research",
  "use-with-llms",
  "architecture",
  "plugins",
  "tools",
  "release",
  "openscan-design",
  "openscan-v2-addendum",
  "openscan-release-plan",
  "openscan-container-plan",
  "openscan-dast-plan",
  "openscan-gap-fix-plan",
  "openscan-pentest-expansion-plan",
  "owasp-asvs",
  "container",
  "threat-model",
  "plan-github-pages",
  "plan-docs-pages",
  "owasp-top10-2025",
  "sarif-report",
  "ci-integration",
  "marketing",
] as const

const INTERNAL_SITEMAP_FALSE_PAGES = new Set([
  "openscan-design",
  "openscan-v2-addendum",
  "openscan-release-plan",
  "openscan-container-plan",
  "openscan-dast-plan",
  "plan-github-pages",
  "plan-docs-pages",
  "marketing",
  "openscan-gap-fix-plan",
  "openscan-pentest-expansion-plan",
])

const OWASP_LANDING_PAGE = "owasp-top10-2025"

function stripMarkdownCode(source: string): string {
  return source
    .replace(/```[\s\S]*?```/g, "")
    .replace(/~~~[\s\S]*?~~~/g, "")
    .replace(/`[^`\n]*`/g, "")
}

export interface DocsPagesInput {
  /** `docs/_layouts/default.html` source. */
  layoutHtml: string
  /** `docs/assets/docs.css` source. */
  docsCss: string
  /** `docs/_config.yml` source. */
  configYml: string
  /** `docs/assets/site.css` source (its `:root` declares the shared `--ap-*` tokens). */
  siteCss: string
  /** Page stem → `docs/<stem>.md` source. */
  pages: ReadonlyMap<string, string>
  /** Repo-relative paths under `docs/` (e.g. `"index.html"`, `"assets/site.css"`). */
  docsFiles: ReadonlySet<string>
  /** `docs/assets/mermaid.min.js` bytes (empty when missing). */
  mermaidJs: Uint8Array
  /** `docs/assets/diagrams.js` source. */
  diagramsJs: string
  /** `THIRD-PARTY-NOTICES.md` source. */
  thirdPartyNotices: string
  /** `docs/_layouts/guide.html` source. */
  guideLayoutHtml: string
  /** Guide stem → `docs/guides/<stem>.md` source. */
  guides: ReadonlyMap<string, string>
  /** `docs/guides/assets/guide.css` source. */
  guideCss: string
  /** Guide PDF filename → bytes. */
  guidePdfs: ReadonlyMap<string, Uint8Array>
  /** `docs/404.html` source. */
  notFoundHtml: string
  /** `docs/llms.txt` source. */
  llmsTxt: string
  /** `docs/assets/favicon.svg` source. */
  faviconSvg: string
}

export const EXPECTED_GUIDES = [
  "Ascent_Partners_AI_Security_Guide",
  "Ascent_Partners_API_Security_Guide",
  "Ascent_Partners_Open_Source_Cyber_Security_Guide",
] as const

const GUIDE_FENCES: Readonly<Record<string, number>> = {
  Ascent_Partners_AI_Security_Guide: 4,
  Ascent_Partners_API_Security_Guide: 3,
  Ascent_Partners_Open_Source_Cyber_Security_Guide: 4,
}

const LAYOUT_BUDGET = 8_192
const GUIDE_LAYOUT_BUDGET = 12_288
const CSS_BUDGET = 12_288
const DIAGRAMS_JS_BUDGET = 8_192
const STATIC_BUDGET = 8_192
const FAVICON_BUDGET = 2_048
const MERMAID_VERSION = "11.17.2"
const MERMAID_BYTES = 3_572_661
const MERMAID_SHA256 = "581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8"
const ALLOWED_SCRIPTS = ["assets/mermaid.min.js", "assets/diagrams.js"] as const
const GUIDE_SCRIPTS = ["../assets/mermaid.min.js", "../assets/diagrams.js"] as const
const DIAGRAMS_JS_TOKENS = [
  "getComputedStyle",
  "--ap-",
  "language-mermaid",
  "mermaid.initialize",
  "mermaid.run",
  "try",
  "catch",
  "role",
  "aria-label",
  "namespaceURI",
  "createElementNS",
] as const
const ASSET_LINK_RELS = new Set(["stylesheet", "preload", "icon", "manifest", "prefetch"])
const SECTION_ANCHORS = ["what", "tools", "owasp", "quickstart", "reports", "docs"] as const

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "")
}

/**
 * `{{ '/path' | relative_url }}` resolves against the site root (`baseurl`) at any page depth,
 * unlike a bare relative reference, so the layout's links are validated after unwrapping it.
 */
function unwrapRelativeUrls(html: string): string {
  return html.replace(/\{\{\s*['"](\/?[^'"]*)['"]\s*\|\s*relative_url\s*\}\}/g, (_match, path: string) =>
    path.replace(/^\//, ""),
  )
}

function parseTokenNames(css: string): Set<string> {
  const block = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? ""
  const tokens = new Set<string>()
  for (const match of block.matchAll(/--([a-z0-9-]+)\s*:/gi)) {
    if (match[1] !== undefined) tokens.add(`--${match[1]}`)
  }
  return tokens
}

function hasUnquotedColon(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) return false
  return trimmed.includes(": ")
}

function hasSelector(css: string, selector: string): boolean {
  return new RegExp(`(?:^|[\\s,>+~])${selector}(?=[\\s,{:.\\[])`, "m").test(css)
}

function scriptIssues(html: string, ruleCode: string, allowedScripts: readonly string[]): string[] {
  const issues: string[] = []
  const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  const openCount = (html.match(/<script\b/gi) ?? []).length
  if (openCount !== scriptTags.length) issues.push(`${ruleCode}: malformed <script> tag`)
  const conditional =
    /\{%-?\s*if\s+content\s+contains\s+'<pre><code class="language-mermaid">'\s*-?%\}([\s\S]*?)\{%-?\s*endif\s*-?%\}/.exec(html)?.[1] ?? ""
  const counts = new Map<string, number>()
  let ldCount = 0
  for (const match of scriptTags) {
    const attrs = match[1] ?? ""
    const body = (match[2] ?? "").trim()
    const src = /\bsrc\s*=\s*"([^"]*)"/i.exec(attrs)?.[1]
    if (src === undefined) {
      if (/\btype\s*=\s*"application\/ld\+json"/i.test(attrs)) {
        ldCount += 1
        const jsonText = body
          .replace(/\{\{[\s\S]*?\}\}/g, '"placeholder"')
          .replace(/\{%[\s\S]*?%\}/g, "")
        try {
          JSON.parse(jsonText)
        } catch {
          issues.push(`${ruleCode}: inline application/ld+json block is not valid JSON`)
        }
        continue
      }
      issues.push(`${ruleCode}: inline <script> is not allowed`)
      continue
    }
    if (body !== "") issues.push(`${ruleCode}: inline script body on ${src} is not allowed`)
    if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("/")) {
      issues.push(`${ruleCode}: external or root-absolute script source ${src}`)
      continue
    }
    if (src.includes("?") || src.includes("#")) {
      issues.push(`${ruleCode}: script source ${src} must not carry a query or fragment`)
      continue
    }
    if (!allowedScripts.includes(src)) {
      issues.push(`${ruleCode}: script source ${src} is not an allowed local script`)
      continue
    }
    if (!/\bdefer\b/i.test(attrs)) issues.push(`${ruleCode}: script ${src} must use defer`)
    const extraAttrs = attrs
      .replace(/\bsrc\s*=\s*"[^"]*"/i, "")
      .replace(/\bdefer\b/i, "")
      .trim()
    if (extraAttrs !== "") issues.push(`${ruleCode}: script ${src} has unexpected attributes: ${extraAttrs}`)
    counts.set(src, (counts.get(src) ?? 0) + 1)
    if (!conditional.includes(match[0])) {
      issues.push(`${ruleCode}: script ${src} must sit inside the language-mermaid Liquid conditional`)
    }
  }
  for (const allowed of allowedScripts) {
    const count = counts.get(allowed) ?? 0
    if (count !== 1) issues.push(`${ruleCode}: script ${allowed} appears ${count} time(s), expected exactly once`)
  }
  if (ldCount > 1) issues.push(`${ruleCode}: at most one inline application/ld+json block is allowed`)
  return issues
}

function mermaidNoticeSection(notices: string): string {
  const lines = notices.split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith("- **Mermaid**"))
  if (start === -1) return ""
  let end = start + 1
  while (end < lines.length) {
    const line = lines[end] ?? ""
    if (line.startsWith("- ") || line.startsWith("#")) break
    end += 1
  }
  return lines.slice(start, end).join("\n")
}

/** Validate the Jekyll layout, docs stylesheet, config and front matter of the docs pages. */
export function validateDocsPages(input: DocsPagesInput): string[] {
  const issues: string[] = []
  const { layoutHtml: rawLayoutHtml, docsCss, configYml, siteCss } = input
  const layoutHtml = unwrapRelativeUrls(rawLayoutHtml)

  // D1-frontmatter
  const stems = [...input.pages.keys()].sort()
  const expected = [...EXPECTED_DOC_PAGES].sort()
  if (stems.join("\n") !== expected.join("\n")) {
    issues.push(`D1-frontmatter: docs pages are [${stems.join(", ")}], expected [${expected.join(", ")}]`)
  }
  for (const stem of EXPECTED_DOC_PAGES) {
    const source = input.pages.get(stem)
    if (source === undefined) continue
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source)
    if (match === null) {
      issues.push(`D1-frontmatter: docs/${stem}.md has no leading YAML front matter block`)
      continue
    }
    const block = match[1] ?? ""
    const rest = match[2] ?? ""
    if (!/^layout:\s*default\s*$/m.test(block)) {
      issues.push(`D1-frontmatter: docs/${stem}.md front matter lacks layout: default`)
    }
    if (!/^title:[ \t]*\S[^\n]*$/m.test(block)) {
      issues.push(`D1-frontmatter: docs/${stem}.md front matter lacks a non-empty title`)
    }
    if (!/^description:[ \t]*\S[^\n]*$/m.test(block)) {
      issues.push(`D1-frontmatter: docs/${stem}.md front matter lacks a non-empty description`)
    }
    const descValue = /^description:[ \t]*([^\n]*)$/m.exec(block)?.[1] ?? ""
    if (descValue.trim() !== "" && hasUnquotedColon(descValue)) {
      issues.push(`D1-frontmatter: docs/${stem}.md description containing ": " must be YAML-quoted`)
    }
    if (!rest.startsWith("# ")) {
      issues.push(`D1-frontmatter: docs/${stem}.md front matter is not followed by its # heading`)
    }
  }
  // Every rendered page, not just the one that first hit this: Jekyll runs Liquid over the whole
  // body before Markdown, so `{{`/`{%` in a code span is evaluated too unless wrapped in raw.
  for (const stem of expected) {
    const page = input.pages.get(stem)
    if (page === undefined) continue
    const withoutRaw = page.replace(/\{%\s*raw\s*%\}([\s\S]*?)\{%\s*endraw\s*%\}/g, "")
    if (withoutRaw.includes("{{") || withoutRaw.includes("{%")) {
      issues.push(`D1-frontmatter: docs/${stem}.md contains an unwrapped Liquid delimiter`)
    }
  }

  // D2-config
  if (/^\s*theme\s*:/m.test(configYml)) issues.push("D2-config: docs/_config.yml must not set theme:")
  if (/^\s*remote_theme\s*:/m.test(configYml)) issues.push("D2-config: docs/_config.yml must not set remote_theme:")
  for (const [needle, label] of [
    ["baseurl: /openscan", "baseurl: /openscan"],
    ["url: https://simonmak-ascent.github.io", "url"],
    ["lang: en", "lang: en"],
    ["jekyll-sitemap", "jekyll-sitemap plugin"],
  ] as const) {
    if (!configYml.includes(needle)) issues.push(`D2-config: docs/_config.yml is missing ${label}`)
  }
  if (!/^title:/m.test(configYml)) issues.push("D2-config: docs/_config.yml is missing title")
  if (!/^description:/m.test(configYml)) issues.push("D2-config: docs/_config.yml is missing description")

  // D3-layout-structure
  if (!/<html\b[^>]*\blang="en"/i.test(layoutHtml)) issues.push('D3-layout-structure: <html lang="en"> is missing')
  if (!/<meta\b[^>]*\bcharset=/i.test(layoutHtml)) issues.push("D3-layout-structure: meta charset is missing")
  if (!/<meta\b[^>]*\bname="viewport"/i.test(layoutHtml)) issues.push("D3-layout-structure: meta viewport is missing")
  if (!/<header\b/i.test(layoutHtml)) issues.push("D3-layout-structure: <header> is missing")
  if (!/<nav\b[^>]*\baria-label="Primary"/i.test(layoutHtml)) issues.push("D3-layout-structure: primary <nav> is missing")
  if (!/<main\b[^>]*\bid="main"/i.test(layoutHtml)) issues.push('D3-layout-structure: <main id="main"> is missing')
  if (!/<footer\b/i.test(layoutHtml)) issues.push("D3-layout-structure: <footer> is missing")
  const anchors = layoutHtml.match(/<a\b[^>]*>/gi) ?? []
  if (!anchors.some((tag) => /class="skip-link"/.test(tag) && /href="#main"/.test(tag))) {
    issues.push('D3-layout-structure: skip link class="skip-link" to #main is missing')
  }
  if (!layoutHtml.includes("{{ content }}")) issues.push("D3-layout-structure: content placeholder is missing")
  if (!/<title\b[^>]*>[\s\S]*?\{\{\s*page\.title/.test(layoutHtml)) {
    issues.push("D3-layout-structure: <title> does not use the page.title expression")
  }
  if (/<h1\b/i.test(layoutHtml)) issues.push("D3-layout-structure: layout must not contain an <h1>")

  // D4-no-external
  issues.push(...scriptIssues(layoutHtml, "D4-no-external", ALLOWED_SCRIPTS))
  for (const tag of layoutHtml.match(/<(?:img|source|iframe)\b[^>]*>/gi) ?? []) {
    if (/(?:href|src)\s*=\s*"(?:https?:)?\/\//i.test(tag)) {
      issues.push("D4-no-external: external image/embedded asset reference in the layout")
    }
  }
  for (const tag of layoutHtml.match(/<link\b[^>]*>/gi) ?? []) {
    const relTokens = (/\brel="([^"]*)"/i.exec(tag)?.[1] ?? "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
    const assetRel = relTokens.find((token) => ASSET_LINK_RELS.has(token))
    if (assetRel !== undefined && /(?:href|src)\s*=\s*"(?:https?:)?\/\//i.test(tag)) {
      issues.push(`D4-no-external: external <link rel="${assetRel}"> asset reference in the layout`)
    }
  }
  const ids = new Set<string>()
  for (const match of layoutHtml.matchAll(/\bid="([^"]+)"/g)) {
    if (match[1] !== undefined) ids.add(match[1])
  }
  for (const match of layoutHtml.matchAll(/(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const raw = match[1] ?? match[2] ?? ""
    if (raw.includes("{{") || raw.includes("{%")) continue
    if (raw.startsWith("#")) {
      if (!ids.has(raw.slice(1))) issues.push(`D4-no-external: fragment ${raw} has no matching id in the layout`)
      continue
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) continue
    if (raw.startsWith("/")) {
      issues.push(`D4-no-external: root-absolute reference ${raw} in the layout`)
      continue
    }
    const target = raw.split("#")[0]?.split("?")[0] ?? ""
    if (target === "") continue
    if (target.endsWith(".html")) {
      if (!input.docsFiles.has(target) && !input.docsFiles.has(target.replace(/\.html$/, ".md"))) {
        issues.push(`D4-no-external: ${raw} resolves to no file under docs/`)
      }
    } else if (!input.docsFiles.has(target)) {
      issues.push(`D4-no-external: ${raw} resolves to no file under docs/`)
    }
  }
  // A bare relative reference resolves against the page's own directory, which breaks every page
  // published below the site root (e.g. the /guides/ permalink). Every local reference must be a
  // relative_url expression; the loop above then validates its unwrapped path.
  const depthIndependentRef = /^\{\{[^}]*\|\s*(?:relative_url|absolute_url)\s*\}\}(?:#[^"']*)?$/
  for (const match of rawLayoutHtml.matchAll(/(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const raw = match[1] ?? match[2] ?? ""
    if (raw === "" || raw.startsWith("#") || raw.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue
    if (!depthIndependentRef.test(raw)) {
      issues.push(`D4-no-external: local reference ${raw} must use the relative_url filter`)
    }
  }
  if (/https?:\/\//i.test(docsCss)) issues.push("D4-no-external: docs.css contains an http(s) URL")
  if (/@import/i.test(docsCss)) issues.push("D4-no-external: docs.css contains @import")
  if (/url\(/i.test(docsCss)) issues.push("D4-no-external: docs.css contains url()")
  if (/@font-face/i.test(docsCss)) issues.push("D4-no-external: docs.css contains @font-face")

  // D5-css-tokens
  const cssNoComments = stripComments(docsCss)
  if (/#[0-9a-f]{3,8}\b/i.test(cssNoComments)) issues.push("D5-css-tokens: docs.css contains a raw hex colour")
  if (/:root\b/i.test(cssNoComments)) issues.push("D5-css-tokens: docs.css must not declare a :root block")
  if (/--ap-[a-z0-9-]+\s*:/i.test(cssNoComments)) {
    issues.push("D5-css-tokens: docs.css must not declare --ap-* tokens")
  }
  const declared = parseTokenNames(siteCss)
  for (const match of docsCss.matchAll(/var\(\s*(--[a-z0-9-]+)\s*\)/gi)) {
    const name = match[1]
    if (name !== undefined && !declared.has(name)) {
      issues.push(`D5-css-tokens: docs.css references undeclared token ${name}`)
    }
  }

  // D6-css-prose
  if (!docsCss.includes(":focus-visible")) issues.push("D6-css-prose: :focus-visible is missing")
  if (!docsCss.includes("prefers-reduced-motion")) issues.push("D6-css-prose: prefers-reduced-motion guard is missing")
  if (!/@media[^{]*max-width/i.test(docsCss)) issues.push("D6-css-prose: narrow @media breakpoint is missing")
  for (const selector of ["h1", "h2", "h3", "p", "a", "ul", "ol", "table", "th", "td", "pre", "code", "blockquote", "hr", "img"]) {
    if (!hasSelector(cssNoComments, selector)) issues.push(`D6-css-prose: docs.css has no ${selector} selector`)
  }
  if (!/overflow-x\s*:\s*auto/i.test(docsCss)) issues.push("D6-css-prose: overflow-x: auto is missing")
  if (!/pre\s+code[^{]*\{[^}]*white-space\s*:\s*pre\b/.test(docsCss)) {
    issues.push("D6-css-prose: pre code must use white-space: pre")
  }
  if (!/\.language-mermaid[^{]*\{[^}]*white-space\s*:\s*pre\b/.test(docsCss)) {
    issues.push("D6-css-prose: .language-mermaid must use white-space: pre")
  }
  if (/white-space\s*:\s*pre-wrap/i.test(docsCss)) issues.push("D6-css-prose: docs.css must not use white-space: pre-wrap")
  if (!/\.mermaid[^{]*\{[^}]*overflow-x\s*:\s*auto/i.test(docsCss)) {
    issues.push("D6-css-prose: .mermaid selector with overflow-x: auto is missing")
  }
  if (!/\.mermaid[^{]*svg[^{]*\{[^}]*max-width\s*:\s*100%/i.test(docsCss)) {
    issues.push("D6-css-prose: .mermaid svg max-width: 100% rule is missing")
  }

  // D7-layout-links
  if (!layoutHtml.includes('href="assets/site.css"')) issues.push("D7-layout-links: assets/site.css link is missing")
  if (!layoutHtml.includes('href="assets/docs.css"')) issues.push("D7-layout-links: assets/docs.css link is missing")
  if (!layoutHtml.includes('href="index.html"')) issues.push("D7-layout-links: index.html link is missing")
  for (const anchor of SECTION_ANCHORS) {
    if (!layoutHtml.includes(`href="index.html#${anchor}"`)) {
      issues.push(`D7-layout-links: index.html#${anchor} link is missing`)
    }
  }
  if (!layoutHtml.includes("https://github.com/simonmak-ascent/openscan")) {
    issues.push("D7-layout-links: GitHub repository link is missing")
  }
  for (const phrase of ["MIT", "not certified", "never be deployed"]) {
    if (!layoutHtml.includes(phrase)) issues.push(`D7-layout-links: footer text "${phrase}" is missing`)
  }

  // D9-mermaid-assets
  if (!input.docsFiles.has("assets/mermaid.min.js") || input.mermaidJs.length === 0) {
    issues.push("D9-mermaid-assets: docs/assets/mermaid.min.js is missing or empty")
  } else {
    if (input.mermaidJs.length !== MERMAID_BYTES) {
      issues.push(`D9-mermaid-assets: docs/assets/mermaid.min.js is ${input.mermaidJs.length} bytes, expected ${MERMAID_BYTES}`)
    }
    const sha = createHash("sha256").update(input.mermaidJs).digest("hex")
    if (sha !== MERMAID_SHA256) {
      issues.push("D9-mermaid-assets: docs/assets/mermaid.min.js sha256 does not match the pinned value")
    }
  }
  const notices = input.thirdPartyNotices
  const mermaidNotice = mermaidNoticeSection(notices)
  if (mermaidNotice === "") {
    issues.push("D9-mermaid-assets: THIRD-PARTY-NOTICES.md has no Mermaid notice entry")
  }
  const noticeHash = /sha256[^0-9a-f]{0,12}([0-9a-f]{64})/i.exec(mermaidNotice)?.[1]?.toLowerCase()
  if (noticeHash !== MERMAID_SHA256) {
    issues.push("D9-mermaid-assets: the Mermaid notice does not record the pinned sha256")
  }
  for (const [needle, label] of [
    [MERMAID_VERSION, `Mermaid version ${MERMAID_VERSION}`],
    ["MIT", "Mermaid MIT licence"],
    ["docs/assets/mermaid.min.js", "Mermaid local path"],
    [String(MERMAID_BYTES), "Mermaid byte size"],
  ] as const) {
    if (mermaidNotice !== "" && !mermaidNotice.includes(needle)) {
      issues.push(`D9-mermaid-assets: the Mermaid notice is missing ${label}`)
    }
  }
  if (
    mermaidNotice !== "" &&
    !mermaidNotice.includes("mermaid.js.org") &&
    !mermaidNotice.includes("github.com/mermaid-js/mermaid")
  ) {
    issues.push("D9-mermaid-assets: the Mermaid notice is missing a project URL")
  }
  if (!input.docsFiles.has("assets/diagrams.js") || input.diagramsJs.length === 0) {
    issues.push("D9-mermaid-assets: docs/assets/diagrams.js is missing or empty")
  } else {
    const jsBytes = Buffer.byteLength(input.diagramsJs, "utf8")
    if (jsBytes > DIAGRAMS_JS_BUDGET) {
      issues.push(`D9-mermaid-assets: docs/assets/diagrams.js is ${jsBytes} bytes, budget ${DIAGRAMS_JS_BUDGET}`)
    }
    const jsNoComments = input.diagramsJs.replace(/\/\*[\s\S]*?\*\//g, "")
    if (/#[0-9a-f]{3,8}\b/i.test(jsNoComments)) {
      issues.push("D9-mermaid-assets: docs/assets/diagrams.js contains a raw hex colour")
    }
    if (/https?:/i.test(input.diagramsJs)) issues.push("D9-mermaid-assets: docs/assets/diagrams.js contains an http(s) URL")
    for (const token of DIAGRAMS_JS_TOKENS) {
      if (!input.diagramsJs.includes(token)) {
        issues.push(`D9-mermaid-assets: docs/assets/diagrams.js is missing "${token}"`)
      }
    }
  }

  // D10-guides
  const guideStems = [...input.guides.keys()].sort()
  const expectedGuides = [...EXPECTED_GUIDES].sort()
  if (guideStems.join("\n") !== expectedGuides.join("\n")) {
    issues.push(`D10-guides: guide set is [${guideStems.join(", ")}], expected [${expectedGuides.join(", ")}]`)
  }
  for (const stem of EXPECTED_GUIDES) {
    const source = input.guides.get(stem)
    if (source === undefined) continue
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source)
    if (match === null) {
      issues.push(`D10-guides: docs/guides/${stem}.md has no leading YAML front matter block`)
      continue
    }
    const block = match[1] ?? ""
    const rest = match[2] ?? ""
    if (!/^layout:\s*guide\s*$/m.test(block)) {
      issues.push(`D10-guides: docs/guides/${stem}.md front matter lacks layout: guide`)
    }
    for (const field of ["title", "subtitle", "author", "date", "description", "pdf"]) {
      const value = new RegExp(`^${field}:[ \\t]*([^\\n]*)$`, "m").exec(block)?.[1] ?? ""
      if (value.trim() === "") issues.push(`D10-guides: docs/guides/${stem}.md front matter lacks ${field}`)
      else if (hasUnquotedColon(value)) {
        issues.push(`D10-guides: docs/guides/${stem}.md ${field} containing ": " must be YAML-quoted`)
      }
    }
    if (!rest.replace(/^\r?\n/, "").startsWith("## ")) {
      issues.push(`D10-guides: docs/guides/${stem}.md body must start with ## after an optional blank line`)
    }
    const pdfName = /^pdf:\s*(\S[^\n]*?)\s*$/m.exec(block)?.[1] ?? ""
    if (pdfName !== "") {
      if (!input.docsFiles.has(`guides/${pdfName}`)) {
        issues.push(`D10-guides: docs/guides/${stem}.md pdf ${pdfName} does not exist under docs/guides/`)
      }
      const bytes = input.guidePdfs.get(pdfName)
      if (bytes === undefined || bytes.length === 0) {
        issues.push(`D10-guides: docs/guides/${pdfName} is missing or empty`)
      } else if (Buffer.from(bytes.subarray(0, 5)).toString("utf8") !== "%PDF-") {
        issues.push(`D10-guides: docs/guides/${pdfName} does not start with %PDF-`)
      }
    }
    const fences = (source.match(/^```mermaid$/gm) ?? []).length
    if (fences !== GUIDE_FENCES[stem]) {
      issues.push(`D10-guides: docs/guides/${stem}.md has ${fences} mermaid fences, expected ${GUIDE_FENCES[stem]}`)
    }
    const withoutRaw = source.replace(/\{%\s*raw\s*%\}([\s\S]*?)\{%\s*endraw\s*%\}/g, "")
    if (withoutRaw.includes("{{") || withoutRaw.includes("{%")) {
      issues.push(`D10-guides: docs/guides/${stem}.md contains an unwrapped Liquid delimiter`)
    }
  }
  const guideLayout = input.guideLayoutHtml
  if (!/<html\b[^>]*\blang="en"/i.test(guideLayout)) issues.push('D10-guides: guide layout <html lang="en"> is missing')
  if (!/<meta\b[^>]*\bcharset=/i.test(guideLayout)) issues.push("D10-guides: guide layout meta charset is missing")
  if (!/<meta\b[^>]*\bname="viewport"/i.test(guideLayout)) issues.push("D10-guides: guide layout meta viewport is missing")
  if (!/<header\b/i.test(guideLayout)) issues.push("D10-guides: guide layout <header> is missing")
  if (!/<nav\b[^>]*\baria-label="Primary"/i.test(guideLayout)) issues.push("D10-guides: guide layout primary <nav> is missing")
  const guideMain = /<main\b[^>]*>/i.exec(guideLayout)?.[0] ?? ""
  if (!/id="main"/.test(guideMain) || !/tabindex="-1"/.test(guideMain)) {
    issues.push('D10-guides: guide layout <main id="main" tabindex="-1"> is missing')
  }
  if (!/<footer\b/i.test(guideLayout)) issues.push("D10-guides: guide layout <footer> is missing")
  const guideAnchors = guideLayout.match(/<a\b[^>]*>/gi) ?? []
  if (!guideAnchors.some((tag) => /class="skip-link"/.test(tag) && /href="#main"/.test(tag))) {
    issues.push('D10-guides: guide layout skip link class="skip-link" to #main is missing')
  }
  if (!/<h1\b[^>]*>[\s\S]*?\{\{\s*page\.title/.test(guideLayout)) {
    issues.push("D10-guides: guide layout must render the page title as its <h1>")
  }
  if ((guideLayout.match(/<h1\b/gi) ?? []).length !== 1) {
    issues.push("D10-guides: guide layout must contain exactly one <h1>")
  }
  for (const field of ["page.subtitle", "page.author", "page.date"]) {
    if (!guideLayout.includes(`{{ ${field}`)) issues.push(`D10-guides: guide layout is missing {{ ${field} }}`)
  }
  if (!/href="\{\{\s*page\.pdf/.test(guideLayout)) issues.push("D10-guides: guide layout PDF link from page.pdf is missing")
  if (!guideLayout.includes("{{ content }}")) issues.push("D10-guides: guide layout content placeholder is missing")
  for (const stem of EXPECTED_GUIDES) {
    if (!guideLayout.includes(`${stem}.html`)) issues.push(`D10-guides: guide layout series nav is missing ${stem}.html`)
  }
  if (!guideLayout.includes('rel="canonical"') || !guideLayout.includes("absolute_url")) {
    issues.push("D10-guides: guide layout canonical link is missing")
  }
  if (!guideLayout.includes('property="og:title"')) issues.push("D10-guides: guide layout og:title is missing")
  if (!guideLayout.includes('name="twitter:card"')) issues.push("D10-guides: guide layout twitter:card is missing")
  if (!guideLayout.includes('rel="icon"') || !guideLayout.includes("../assets/favicon.svg")) {
    issues.push("D10-guides: guide layout favicon link is missing")
  }
  if (!guideLayout.includes('href="../assets/site.css"') || !guideLayout.includes('href="../assets/docs.css"')) {
    issues.push("D10-guides: guide layout stylesheet links are missing")
  }
  if (!guideLayout.includes("application/ld+json") || !guideLayout.includes('"TechArticle"') || !guideLayout.includes('"WebSite"')) {
    issues.push("D10-guides: guide layout JSON-LD is missing")
  }
  issues.push(...scriptIssues(guideLayout, "D10-guides", GUIDE_SCRIPTS))
  for (const tag of guideLayout.match(/<(?:img|source|iframe)\b[^>]*>/gi) ?? []) {
    if (/(?:href|src)\s*=\s*"(?:https?:)?\/\//i.test(tag)) {
      issues.push("D10-guides: external image/embedded asset reference in the guide layout")
    }
  }
  for (const tag of guideLayout.match(/<link\b[^>]*>/gi) ?? []) {
    const relTokens = (/\brel="([^"]*)"/i.exec(tag)?.[1] ?? "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
    const assetRel = relTokens.find((token) => ASSET_LINK_RELS.has(token))
    if (assetRel !== undefined && /(?:href|src)\s*=\s*"(?:https?:)?\/\//i.test(tag)) {
      issues.push(`D10-guides: external <link rel="${assetRel}"> asset reference in the guide layout`)
    }
  }
  const guideIds = new Set<string>()
  for (const match of guideLayout.matchAll(/\bid="([^"]+)"/g)) {
    if (match[1] !== undefined) guideIds.add(match[1])
  }
  for (const match of guideLayout.matchAll(/(?:href|src)\s*=\s*"([^"]*)"/gi)) {
    const raw = match[1] ?? ""
    if (raw.includes("{{") || raw.includes("{%")) continue
    if (raw.startsWith("#")) {
      if (!guideIds.has(raw.slice(1))) issues.push(`D10-guides: fragment ${raw} has no matching id in the guide layout`)
      continue
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) continue
    if (raw.startsWith("/")) {
      issues.push(`D10-guides: root-absolute reference ${raw} in the guide layout`)
      continue
    }
    const target = raw.split("#")[0]?.split("?")[0] ?? ""
    if (target === "") continue
    const resolved = target.startsWith("../") ? target.slice(3) : `guides/${target}`
    if (resolved.endsWith(".html")) {
      if (!input.docsFiles.has(resolved) && !input.docsFiles.has(resolved.replace(/\.html$/, ".md"))) {
        issues.push(`D10-guides: ${raw} resolves to no file under docs/`)
      }
    } else if (!input.docsFiles.has(resolved)) {
      issues.push(`D10-guides: ${raw} resolves to no file under docs/`)
    }
  }
  const guideLayoutBytes = Buffer.byteLength(guideLayout, "utf8")
  if (guideLayoutBytes > GUIDE_LAYOUT_BUDGET) {
    issues.push(`D10-guides: docs/_layouts/guide.html is ${guideLayoutBytes} bytes, budget ${GUIDE_LAYOUT_BUDGET}`)
  }

  // D11-static-assets
  const nf = input.notFoundHtml
  if (!input.docsFiles.has("404.html") || nf.length === 0) {
    issues.push("D11-static-assets: docs/404.html is missing")
  } else {
    if (!/name="robots"/i.test(nf) || !/noindex/i.test(nf)) {
      issues.push("D11-static-assets: docs/404.html lacks robots noindex")
    }
    if (!/name="color-scheme"[^>]*content="dark"/i.test(nf)) {
      issues.push("D11-static-assets: docs/404.html lacks a dark color-scheme")
    }
    if ((nf.match(/<h1\b/gi) ?? []).length !== 1) {
      issues.push("D11-static-assets: docs/404.html must have exactly one <h1>")
    }
    const nfMain = /<main\b[^>]*>/i.exec(nf)?.[0] ?? ""
    if (!/id="main"/.test(nfMain) || !/tabindex="-1"/.test(nfMain)) {
      issues.push('D11-static-assets: docs/404.html <main id="main" tabindex="-1"> is missing')
    }
    if (/<script/i.test(nf)) issues.push("D11-static-assets: docs/404.html must not contain <script>")
    if (!nf.includes('href="/openscan/assets/site.css"')) {
      issues.push("D11-static-assets: docs/404.html stylesheet link is missing")
    }
    if (!nf.includes('href="/openscan/"')) issues.push("D11-static-assets: docs/404.html home link is missing")
    if (!nf.includes('href="/openscan/index.html#docs"')) {
      issues.push("D11-static-assets: docs/404.html docs link is missing")
    }
    if (!nf.includes('href="/openscan/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.html"')) {
      issues.push("D11-static-assets: docs/404.html guides link is missing")
    }
    if (Buffer.byteLength(nf, "utf8") > STATIC_BUDGET) {
      issues.push(`D11-static-assets: docs/404.html is ${Buffer.byteLength(nf, "utf8")} bytes, budget ${STATIC_BUDGET}`)
    }
  }
  const llms = input.llmsTxt
  if (!input.docsFiles.has("llms.txt") || llms.trim().length === 0) {
    issues.push("D11-static-assets: docs/llms.txt is missing or empty")
  } else {
    if (llms.startsWith("---")) issues.push("D11-static-assets: docs/llms.txt must not start with front matter")
    for (const needle of [
      "architecture.html",
      "tools.html",
      "guides/Ascent_Partners_AI_Security_Guide.html",
      "guides/Ascent_Partners_AI_Security_Guide.pdf",
    ]) {
      if (!llms.includes(needle)) issues.push(`D11-static-assets: docs/llms.txt is missing ${needle}`)
    }
    if (Buffer.byteLength(llms, "utf8") > STATIC_BUDGET) {
      issues.push(`D11-static-assets: docs/llms.txt is ${Buffer.byteLength(llms, "utf8")} bytes, budget ${STATIC_BUDGET}`)
    }
  }
  const fav = input.faviconSvg
  if (!input.docsFiles.has("assets/favicon.svg") || fav.length === 0) {
    issues.push("D11-static-assets: docs/assets/favicon.svg is missing or empty")
  } else {
    if (!fav.startsWith("<svg")) issues.push("D11-static-assets: docs/assets/favicon.svg must start with <svg")
    if (!fav.includes("viewBox")) issues.push("D11-static-assets: docs/assets/favicon.svg lacks viewBox")
    if (/<script/i.test(fav)) issues.push("D11-static-assets: docs/assets/favicon.svg must not contain <script>")
    if (Buffer.byteLength(fav, "utf8") > FAVICON_BUDGET) {
      issues.push(`D11-static-assets: docs/assets/favicon.svg is ${Buffer.byteLength(fav, "utf8")} bytes, budget ${FAVICON_BUDGET}`)
    }
  }
  const guideCss = input.guideCss
  if (guideCss.length === 0) {
    issues.push("D11-static-assets: docs/guides/assets/guide.css is missing")
  } else {
    const pageBlock = /@page[\s\S]*?\n\}/.exec(guideCss)?.[0] ?? ""
    const headerColours = [...pageBlock.matchAll(/color:\s*(#[0-9a-fA-F]{6})/g)].map((m) => m[1] ?? "")
    if (headerColours.length === 0) issues.push("D11-static-assets: guide.css @page header colours are missing")
    for (const colour of headerColours) {
      if (contrastRatio(colour, "#ffffff") < 4.5) {
        issues.push(`D11-static-assets: guide.css print header colour ${colour} is below 4.5:1 on white`)
      }
    }
    if (!guideCss.includes("#44505f")) issues.push("D11-static-assets: guide.css print header colour #44505f is missing")
  }

  // D12-sitemap
  for (const stem of EXPECTED_DOC_PAGES) {
    const source = input.pages.get(stem)
    if (source === undefined) continue
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source)
    const block = match?.[1] ?? ""
    const internal = INTERNAL_SITEMAP_FALSE_PAGES.has(stem)
    const hasFalse = /^sitemap:\s*false\s*$/m.test(block)
    if (internal && !hasFalse) {
      issues.push(`D12-sitemap: docs/${stem}.md is an internal page and must set sitemap: false`)
    }
    if (!internal && hasFalse) {
      issues.push(`D12-sitemap: docs/${stem}.md is a public page and must not set sitemap: false`)
    }
  }

  // D13-jsonld — page-body scripts: only one FAQPage JSON-LD on the OWASP landing page.
  for (const stem of EXPECTED_DOC_PAGES) {
    const source = input.pages.get(stem)
    if (source === undefined) continue
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source)
    const body = stripMarkdownCode(match?.[2] ?? "")
    const scriptTags = [...body.matchAll(/<\s*script\b([^>]*)>([\s\S]*?)<\s*\/\s*script\s*>/gi)]
    const openCount = (body.match(/<\s*script\b/gi) ?? []).length
    if (openCount !== scriptTags.length) {
      issues.push(`D13-jsonld: docs/${stem}.md has a malformed page-body <script> tag`)
    }
    let count = 0
    for (const tag of scriptTags) {
      const attrs = tag[1] ?? ""
      const json = tag[2] ?? ""
      if (stem !== OWASP_LANDING_PAGE) {
        issues.push(`D13-jsonld: docs/${stem}.md must not contain a page-body <script> element`)
        continue
      }
      if (/\bsrc\s*=/i.test(attrs) || !/\btype\s*=\s*["']application\/ld\+json["']/i.test(attrs)) {
        issues.push(`D13-jsonld: docs/${stem}.md page-body script must be an inline application/ld+json block`)
        continue
      }
      count += 1
      try {
        const parsed = JSON.parse(json) as { "@type"?: unknown }
        if (parsed["@type"] !== "FAQPage") {
          issues.push(`D13-jsonld: docs/${stem}.md JSON-LD must have "@type": "FAQPage"`)
        }
      } catch {
        issues.push(`D13-jsonld: docs/${stem}.md page-body JSON-LD is not valid JSON`)
      }
    }
    if (stem === OWASP_LANDING_PAGE && count !== 1) {
      issues.push(`D13-jsonld: docs/${stem}.md must contain exactly one page-body FAQPage JSON-LD block`)
    }
  }

  // D8-budget
  const layoutBytes = Buffer.byteLength(rawLayoutHtml, "utf8")
  const cssBytes = Buffer.byteLength(docsCss, "utf8")
  if (layoutBytes > LAYOUT_BUDGET) {
    issues.push(`D8-budget: docs/_layouts/default.html is ${layoutBytes} bytes, budget ${LAYOUT_BUDGET}`)
  }
  if (cssBytes > CSS_BUDGET) {
    issues.push(`D8-budget: docs/assets/docs.css is ${cssBytes} bytes, budget ${CSS_BUDGET}`)
  }

  return issues
}
