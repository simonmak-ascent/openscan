/** Content validator for the Jekyll-rendered docs pages under `docs/`. */

import { createHash } from "node:crypto"

export const EXPECTED_DOC_PAGES = [
  "architecture",
  "plugins",
  "tools",
  "release",
  "openscan-design",
  "openscan-v2-addendum",
  "openscan-release-plan",
  "openscan-container-plan",
  "owasp-asvs",
  "container",
  "threat-model",
  "plan-github-pages",
  "plan-docs-pages",
] as const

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
}

const LAYOUT_BUDGET = 8_192
const CSS_BUDGET = 12_288
const DIAGRAMS_JS_BUDGET = 8_192
const MERMAID_VERSION = "11.17.2"
const MERMAID_BYTES = 3_572_661
const MERMAID_SHA256 = "581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8"
const ALLOWED_SCRIPTS = ["assets/mermaid.min.js", "assets/diagrams.js"] as const
const DIAGRAMS_JS_TOKENS = [
  "getComputedStyle",
  "--ap-",
  "language-mermaid",
  "mermaid.initialize",
  "mermaid.run",
  "try",
  "catch",
] as const
const ASSET_LINK_RELS = new Set(["stylesheet", "preload", "icon", "manifest", "prefetch"])
const SECTION_ANCHORS = ["what", "tools", "owasp", "quickstart", "reports", "docs"] as const

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "")
}

function parseTokenNames(css: string): Set<string> {
  const block = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? ""
  const tokens = new Set<string>()
  for (const match of block.matchAll(/--([a-z0-9-]+)\s*:/gi)) {
    if (match[1] !== undefined) tokens.add(`--${match[1]}`)
  }
  return tokens
}

function hasSelector(css: string, selector: string): boolean {
  return new RegExp(`(?:^|[\\s,>+~])${selector}(?=[\\s,{:.\\[])`, "m").test(css)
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
  const { layoutHtml, docsCss, configYml, siteCss } = input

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
    if (!/^title:\s*\S[^\n]*$/m.test(block)) {
      issues.push(`D1-frontmatter: docs/${stem}.md front matter lacks a non-empty title`)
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
  const scriptTags = [...layoutHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  const scriptOpenCount = (layoutHtml.match(/<script\b/gi) ?? []).length
  if (scriptOpenCount !== scriptTags.length) {
    issues.push("D4-no-external: malformed <script> tag in the layout")
  }
  const conditionalMatch = /\{%-?\s*if\s+content\s+contains\s+'<pre><code class="language-mermaid">'\s*-?%\}([\s\S]*?)\{%-?\s*endif\s*-?%\}/.exec(layoutHtml)
  const conditionalBody = conditionalMatch?.[1] ?? ""
  const scriptCounts = new Map<string, number>()
  for (const match of scriptTags) {
    const attrs = match[1] ?? ""
    const body = (match[2] ?? "").trim()
    const src = /\bsrc\s*=\s*"([^"]*)"/i.exec(attrs)?.[1]
    if (src === undefined) {
      issues.push("D4-no-external: inline <script> in the layout is not allowed")
      continue
    }
    if (body !== "") issues.push(`D4-no-external: inline script body on ${src} is not allowed`)
    if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("/") || src.startsWith("//")) {
      issues.push(`D4-no-external: external or root-absolute script source ${src}`)
      continue
    }
    if (src.includes("?") || src.includes("#")) {
      issues.push(`D4-no-external: script source ${src} must not carry a query or fragment`)
      continue
    }
    if (!(ALLOWED_SCRIPTS as readonly string[]).includes(src)) {
      issues.push(`D4-no-external: script source ${src} is not an allowed local script`)
      continue
    }
    if (!/\bdefer\b/i.test(attrs)) issues.push(`D4-no-external: script ${src} must use defer`)
    const extraAttrs = attrs
      .replace(/\bsrc\s*=\s*"[^"]*"/i, "")
      .replace(/\bdefer\b/i, "")
      .trim()
    if (extraAttrs !== "") issues.push(`D4-no-external: script ${src} has unexpected attributes: ${extraAttrs}`)
    scriptCounts.set(src, (scriptCounts.get(src) ?? 0) + 1)
    if (!conditionalBody.includes(match[0])) {
      issues.push(`D4-no-external: script ${src} must sit inside the language-mermaid Liquid conditional`)
    }
  }
  for (const allowed of ALLOWED_SCRIPTS) {
    const count = scriptCounts.get(allowed) ?? 0
    if (count !== 1) {
      issues.push(`D4-no-external: script ${allowed} appears ${count} time(s), expected exactly once`)
    }
  }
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
  for (const match of layoutHtml.matchAll(/(?:href|src)\s*=\s*"([^"]*)"/gi)) {
    const raw = match[1] ?? ""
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

  // D8-budget
  const layoutBytes = Buffer.byteLength(layoutHtml, "utf8")
  const cssBytes = Buffer.byteLength(docsCss, "utf8")
  if (layoutBytes > LAYOUT_BUDGET) {
    issues.push(`D8-budget: docs/_layouts/default.html is ${layoutBytes} bytes, budget ${LAYOUT_BUDGET}`)
  }
  if (cssBytes > CSS_BUDGET) {
    issues.push(`D8-budget: docs/assets/docs.css is ${cssBytes} bytes, budget ${CSS_BUDGET}`)
  }

  return issues
}
