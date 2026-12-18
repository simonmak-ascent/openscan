/** Shared input type, constants and helpers for the docs validators. */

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

export interface DocsCheckContext {
  input: DocsPagesInput
  layoutHtml: string
  rawLayoutHtml: string
  docsCss: string
  siteCss: string
  configYml: string
  issues: string[]
}

export function stripMarkdownCode(source: string): string {
  return source
    .replace(/```[\s\S]*?```/g, "")
    .replace(/~~~[\s\S]*?~~~/g, "")
    .replace(/`[^`\n]*`/g, "")
}

export const LAYOUT_BUDGET = 8_192
export const GUIDE_LAYOUT_BUDGET = 12_288
export const CSS_BUDGET = 12_288
export const DIAGRAMS_JS_BUDGET = 8_192
export const STATIC_BUDGET = 8_192
export const FAVICON_BUDGET = 2_048
export const MERMAID_VERSION = "11.17.2"
export const MERMAID_BYTES = 3_572_661
export const MERMAID_SHA256 = "581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8"
export const ALLOWED_SCRIPTS = ["assets/mermaid.min.js", "assets/diagrams.js"] as const
export const GUIDE_SCRIPTS = ["../assets/mermaid.min.js", "../assets/diagrams.js"] as const
export const DIAGRAMS_JS_TOKENS = [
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
export const ASSET_LINK_RELS = new Set(["stylesheet", "preload", "icon", "manifest", "prefetch"])
export const SECTION_ANCHORS = ["what", "tools", "owasp", "quickstart", "reports", "docs"] as const

export function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "")
}

/**
 * `{{ '/path' | relative_url }}` resolves against the site root (`baseurl`) at any page depth,
 * unlike a bare relative reference, so the layout's links are validated after unwrapping it.
 */
export function unwrapRelativeUrls(html: string): string {
  return html.replace(/\{\{\s*['"](\/?[^'"]*)['"]\s*\|\s*relative_url\s*\}\}/g, (_match, path: string) =>
    path.replace(/^\//, ""),
  )
}

export function parseTokenNames(css: string): Set<string> {
  const block = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? ""
  const tokens = new Set<string>()
  for (const match of block.matchAll(/--([a-z0-9-]+)\s*:/gi)) {
    if (match[1] !== undefined) tokens.add(`--${match[1]}`)
  }
  return tokens
}

export function hasUnquotedColon(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) return false
  return trimmed.includes(": ")
}

export function hasSelector(css: string, selector: string): boolean {
  return new RegExp(`(?:^|[\\s,>+~])${selector}(?=[\\s,{:.\\[])`, "m").test(css)
}

export function scriptIssues(html: string, ruleCode: string, allowedScripts: readonly string[]): string[] {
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

export function mermaidNoticeSection(notices: string): string {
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
