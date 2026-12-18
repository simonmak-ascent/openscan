/** Content validator for the GitHub Pages landing page (`docs/index.html` + `docs/assets/site.css`). */

export interface DocsSiteInput {
  /** The saved `docs/index.html` source. */
  html: string
  /** The saved `docs/assets/site.css` source. */
  css: string
  /** Repo-relative paths under `docs/`, e.g. `"index.html"`, `"assets/site.css"`, `"tools.md"`. */
  docsFiles: ReadonlySet<string>
  /** True while the legacy markdown landing page `docs/index.md` still exists. */
  legacyIndexMd: boolean
  /** OWASP Top 10:2025 id → name pairs (from `src/core/owasp.ts`). */
  owasp: ReadonlyArray<readonly [string, string]>
}

const HTML_BUDGET = 20_480
const CSS_BUDGET = 16_384
const COMBINED_BUDGET = 36_864

const TOOL_IDS = [
  "semgrep",
  "gitleaks",
  "trivy",
  "osv-scanner",
  "pnpm-audit",
  "nuclei",
  "bandit",
  "gosec",
  "njsscan",
  "trufflehog",
  "grype",
  "checkov",
  "hadolint",
  "zap-baseline",
  "zap-full",
  "kubescape",
  "nikto",
  "wapiti",
  "kics",
  "dockle",
  "dalfox",
  "wafw00f",
  "httpx",
  "lab",
  "psalm",
  "devskim",
  "cppcheck",
  "shellcheck",
  "sqlfluff",
  "gitleaks-git",
  "kingfisher",
  "titus",
  "secretlint",
  "grant",
  "pip-audit",
  "cargo-deny",
  "govulncheck",
  "kubera",
  "spotbugs",
  "opengrep",
  "kube-score",
  "tflint",
  "ansible-lint",
  "ssh-audit",
  "tlsx",
] as const

const SECTION_IDS = ["what", "tools", "owasp", "quickstart", "reports", "docs"] as const

const DOC_PAGE_LINKS = [
  "architecture.html",
  "tools.html",
  "plugins.html",
  "owasp-top10-2025.html",
  "sarif-report.html",
  "ci-integration.html",
  "use-with-llms.html",
  "openscan-design.html",
  "openscan-v2-addendum.html",
  "openscan-release-plan.html",
  "release.html",
  "container.html",
  "owasp-asvs.html",
  "threat-model.html",
] as const

const GUIDE_LINKS = [
  "guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.html",
  "guides/Ascent_Partners_API_Security_Guide.html",
  "guides/Ascent_Partners_AI_Security_Guide.html",
  "guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.pdf",
  "guides/Ascent_Partners_API_Security_Guide.pdf",
  "guides/Ascent_Partners_AI_Security_Guide.pdf",
] as const

const OUTBOUND_URLS = [
  "https://github.com/simonmak-ascent/openscan",
  "https://www.npmjs.com/package/@simonmak-ascent/openscan",
  "https://owasp.org/Top10/2025/",
  "https://github.com/simonmak-ascent/openscan/blob/main/README.md",
  "https://github.com/simonmak-ascent/openscan/blob/main/CONTRIBUTING.md",
  "https://github.com/simonmak-ascent/openscan/blob/main/SECURITY.md",
  "https://github.com/simonmak-ascent/openscan/blob/main/CHANGELOG.md",
  "https://github.com/simonmak-ascent/openscan/blob/main/LICENSE",
] as const

const WHAT_POINTS = [
  "one framework over open-source tools",
  "one finding schema",
  "owasp top 10:2025 mapping",
  "traceable runs",
  "reports",
] as const

const REQUIRED_TEXT = [
  "json",
  "sarif",
  "pdf",
  "trace.jsonl",
  "x-openscan-request: 1",
  "--fail-on",
  "--allow-active",
  "exits 2 at or above the threshold",
  "0 otherwise",
  "usage or run error",
  "pnpm add -g @simonmak-ascent/openscan",
  "openscan doctor",
  "node src/cli.ts scan",
  "node src/cli.ts serve",
  "not certified",
  "never be deployed",
  "mit licence",
] as const

const ASSET_LINK_RELS = new Set(["stylesheet", "preload", "icon", "manifest", "prefetch"])

/** The generated `:root[data-theme="dark"]` colour values from ascent-shared tokens.css. */
const DARK_COLOURS: Readonly<Record<string, string>> = {
  "--ap-color-surface-page": "#141414",
  "--ap-color-surface-raised": "#262626",
  "--ap-color-text": "#f4f4f4",
  "--ap-color-text-body": "#e2e2e2",
  "--ap-color-text-accent": "#5bc8e8",
  "--ap-color-focus": "#5bc8e8",
  "--ap-color-teal-button": "#005467",
  "--ap-color-white": "#ffffff",
  "--ap-color-border-subtle": "#3a3a3a",
}

const CONTRAST_PAIRS: ReadonlyArray<{ fg: string; bg: string; min: number }> = [
  { fg: "--ap-color-text", bg: "--ap-color-surface-page", min: 4.5 },
  { fg: "--ap-color-text", bg: "--ap-color-surface-raised", min: 4.5 },
  { fg: "--ap-color-text-body", bg: "--ap-color-surface-page", min: 4.5 },
  { fg: "--ap-color-text-body", bg: "--ap-color-surface-raised", min: 4.5 },
  { fg: "--ap-color-text-accent", bg: "--ap-color-surface-page", min: 4.5 },
  { fg: "--ap-color-text-accent", bg: "--ap-color-surface-raised", min: 4.5 },
  { fg: "--ap-color-white", bg: "--ap-color-teal-button", min: 4.5 },
  { fg: "--ap-color-focus", bg: "--ap-color-surface-page", min: 3 },
  { fg: "--ap-color-focus", bg: "--ap-color-surface-raised", min: 3 },
]

const REQUIRED_TOKENS = [
  "--ap-color-surface-page",
  "--ap-color-surface-raised",
  "--ap-color-text",
  "--ap-color-text-body",
  "--ap-color-text-accent",
  "--ap-color-focus",
  "--ap-color-teal-button",
  "--ap-color-white",
  "--ap-color-border-subtle",
  "--ap-font-heading",
  "--ap-font-body",
  "--ap-font-accent",
  "--ap-font-mono",
] as const

const FONT_TOKENS = ["--ap-font-heading", "--ap-font-body", "--ap-font-accent", "--ap-font-mono"] as const

const LEGACY_TOKENS = ["paper", "ink", "ink-soft", "rule", "accent", "serif", "mono"] as const

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
}

function parseHex(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const value = Number.parseInt(match[1] ?? "", 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function channel(value: number): number {
  const scaled = value / 255
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number | null {
  const rgb = parseHex(hex)
  if (rgb === null) return null
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
}

/** WCAG 2.x relative-luminance contrast ratio between two `#rrggbb` colours. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  if (la === null) throw new Error(`invalid hex colour: ${a}`)
  if (lb === null) throw new Error(`invalid hex colour: ${b}`)
  const lighter = Math.max(la, lb)
  const darker = Math.min(la, lb)
  return (lighter + 0.05) / (darker + 0.05)
}

function parseTokens(block: string): Map<string, string> {
  const tokens = new Map<string, string>()
  for (const match of block.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const name = match[1]
    const value = match[2]
    if (name !== undefined && value !== undefined) tokens.set(`--${name}`, value.trim())
  }
  return tokens
}

/** Validate the landing page HTML and CSS. Returns rule-coded issues; an empty list means valid. */
export function validateDocsSite(input: DocsSiteInput): string[] {
  const issues: string[] = []
  const { html, css } = input

  // V1-structure
  if (!/<html\b[^>]*\blang="en"/i.test(html)) issues.push('V1-structure: <html lang="en"> is missing')
  const h1Count = (html.match(/<h1\b/gi) ?? []).length
  if (h1Count !== 1) issues.push(`V1-structure: expected exactly one <h1>, found ${h1Count}`)
  for (const tag of ["header", "nav", "main", "footer"]) {
    if (!new RegExp(`<${tag}\\b`, "i").test(html)) issues.push(`V1-structure: <${tag}> landmark is missing`)
  }
  const mainTag = /<main\b[^>]*>/i.exec(html)?.[0] ?? ""
  if (!/id="main"/.test(mainTag)) issues.push('V1-structure: <main id="main"> is missing')
  if (!/tabindex="-1"/.test(mainTag)) issues.push('V1-structure: <main id="main"> lacks tabindex="-1"')
  const anchors = html.match(/<a\b[^>]*>/gi) ?? []
  if (!anchors.some((tag) => /class="skip-link"/.test(tag) && /href="#main"/.test(tag))) {
    issues.push('V1-structure: skip link to #main is missing')
  }
  for (const id of SECTION_IDS) {
    if (!html.includes(`id="${id}"`)) issues.push(`V1-structure: section #${id} is missing`)
  }

  // V2-no-external
  const siteScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  if ((html.match(/<script\b/gi) ?? []).length !== siteScripts.length) {
    issues.push("V2-no-external: malformed <script> tag")
  }
  let ldJsonCount = 0
  for (const match of siteScripts) {
    const attrs = match[1] ?? ""
    const body = match[2] ?? ""
    const hasSrc = /\bsrc\s*=\s*"[^"]*"/i.test(attrs)
    if (/type\s*=\s*"application\/ld\+json"/i.test(attrs) && !hasSrc) {
      ldJsonCount += 1
      try {
        JSON.parse(body)
      } catch {
        issues.push("V2-no-external: application/ld+json block is not valid JSON")
      }
      continue
    }
    issues.push("V2-no-external: only one inline application/ld+json script is allowed")
  }
  if (ldJsonCount > 1) issues.push("V2-no-external: at most one inline application/ld+json script is allowed")
  for (const tag of html.match(/<(?:img|source|iframe)\b[^>]*>/gi) ?? []) {
    if (/(?:href|src)\s*=\s*"(?:https?:)?\/\//i.test(tag)) {
      issues.push("V2-no-external: external image/embedded asset reference")
    }
  }
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const relTokens = (/\brel="([^"]*)"/i.exec(tag)?.[1] ?? "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
    const assetRel = relTokens.find((token) => ASSET_LINK_RELS.has(token))
    if (assetRel !== undefined && /(?:href|src)\s*=\s*"(?:https?:)?\/\//i.test(tag)) {
      issues.push(`V2-no-external: external <link rel="${assetRel}"> asset reference`)
    }
  }
  if (/https?:\/\//i.test(css)) issues.push("V2-no-external: CSS contains an http(s) URL")
  if (/@import/i.test(css)) issues.push("V2-no-external: CSS contains @import")
  if (/url\(/i.test(css)) issues.push("V2-no-external: CSS contains url()")

  // V3-relative-refs
  const ids = new Set<string>()
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
    if (match[1] !== undefined) ids.add(match[1])
  }
  for (const match of html.matchAll(/(?:href|src)\s*=\s*"([^"]*)"/gi)) {
    const raw = match[1] ?? ""
    if (raw.startsWith("#")) {
      if (!ids.has(raw.slice(1))) issues.push(`V3-relative-refs: fragment ${raw} has no matching id`)
      continue
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) continue
    if (raw.startsWith("/")) {
      issues.push(`V3-relative-refs: root-absolute reference ${raw}`)
      continue
    }
    const target = raw.split("#")[0]?.split("?")[0] ?? ""
    if (target === "") continue
    if (target.endsWith(".html")) {
      if (!input.docsFiles.has(target) && !input.docsFiles.has(target.replace(/\.html$/, ".md"))) {
        issues.push(`V3-relative-refs: ${raw} resolves to no file under docs/`)
      }
    } else if (!input.docsFiles.has(target)) {
      issues.push(`V3-relative-refs: ${raw} resolves to no file under docs/`)
    }
  }

  // V4-links
  for (const url of OUTBOUND_URLS) {
    if (!html.includes(url)) issues.push(`V4-links: missing outbound URL ${url}`)
  }
  for (const link of DOC_PAGE_LINKS) {
    if (!html.includes(`href="${link}"`)) issues.push(`V4-links: missing local doc link ${link}`)
  }
  for (const link of GUIDE_LINKS) {
    if (!html.includes(`href="${link}"`)) issues.push(`V4-links: missing guide link ${link}`)
  }
  for (const [needle, label] of [
    ['rel="canonical"', "canonical link"],
    ['property="og:title"', "og:title"],
    ['name="twitter:card"', "twitter:card"],
    ['rel="icon"', "favicon link"],
    ["assets/favicon.svg", "favicon path"],
    ["application/ld+json", "JSON-LD"],
  ] as const) {
    if (!html.includes(needle)) issues.push(`V4-links: missing ${label}`)
  }

  // V5-content
  const plain = decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").toLowerCase()
  for (const id of TOOL_IDS) {
    if (!plain.includes(id)) issues.push(`V5-content: tool id ${id} is missing`)
  }
  for (const [id, name] of input.owasp) {
    if (!plain.includes(id.toLowerCase())) issues.push(`V5-content: OWASP id ${id} is missing`)
    if (!plain.includes(name.toLowerCase())) issues.push(`V5-content: OWASP name ${name} is missing`)
  }
  for (const phrase of WHAT_POINTS) {
    if (!plain.includes(phrase)) issues.push(`V5-content: #what point "${phrase}" is missing`)
  }
  for (const phrase of REQUIRED_TEXT) {
    if (!plain.includes(phrase)) issues.push(`V5-content: required text "${phrase}" is missing`)
  }

  // V6-contrast
  const rootBlock = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? ""
  const tokens = parseTokens(rootBlock)
  const colourOf = (name: string): string | undefined => {
    const value = tokens.get(name)?.toLowerCase()
    return value !== undefined && /^#[0-9a-f]{6}$/.test(value) ? value : undefined
  }
  for (const [name, expected] of Object.entries(DARK_COLOURS)) {
    const actual = tokens.get(name)?.toLowerCase()
    if (actual !== expected) {
      issues.push(`V6-contrast: ${name} is ${actual ?? "missing"}, expected the dark value ${expected}`)
    }
  }
  for (const pair of CONTRAST_PAIRS) {
    const fg = colourOf(pair.fg)
    const bg = colourOf(pair.bg)
    if (fg === undefined || bg === undefined) continue
    const ratio = contrastRatio(fg, bg)
    if (ratio < pair.min) {
      issues.push(`V6-contrast: ${pair.fg} on ${pair.bg} is ${ratio.toFixed(2)}:1, needs ${pair.min}:1`)
    }
  }

  // V7-css
  const declared = new Set<string>()
  for (const match of rootBlock.matchAll(/--([a-z0-9-]+)\s*:/gi)) {
    if (match[1] !== undefined) declared.add(`--${match[1]}`)
  }
  for (const token of REQUIRED_TOKENS) {
    if (!declared.has(token)) issues.push(`V7-css: :root is missing ${token}`)
  }
  if (!css.includes("ascent-shared") || !css.includes("tokens.css")) {
    issues.push("V7-css: provenance comment naming ascent-shared tokens.css is missing")
  }
  if (!css.includes("no monospace font token")) {
    issues.push("V7-css: the --ap-font-mono local-bypass comment is missing")
  }
  for (const font of FONT_TOKENS) {
    if (!new RegExp(`var\\(${font}\\)\\s*,`).test(css)) {
      issues.push(`V7-css: ${font} is used without a generic fallback family`)
    }
    if (new RegExp(`font-family\\s*:\\s*var\\(${font}\\)\\s*(?:;|})`).test(css)) {
      issues.push(`V7-css: ${font} has no fallback family`)
    }
  }
  if (/@font-face/i.test(css)) issues.push("V7-css: @font-face must not appear")
  for (const legacy of LEGACY_TOKENS) {
    if (new RegExp(`(?<![\\w-])--${legacy}(?![\\w-])`).test(css)) {
      issues.push(`V7-css: legacy token --${legacy} must not appear`)
    }
  }
  const withoutRoot = css.replace(/:root\s*\{[\s\S]*?\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "")
  if (/#[0-9a-fA-F]{3,8}\b/.test(withoutRoot)) {
    issues.push("V7-css: raw hex colour outside the :root token block")
  }
  if (!css.includes(":focus-visible")) issues.push("V7-css: :focus-visible is missing")
  if (!css.includes("prefers-reduced-motion")) issues.push("V7-css: prefers-reduced-motion is missing")
  if (!/@media[^{]*max-width/i.test(css)) issues.push("V7-css: narrow @media breakpoint is missing")
  if (input.legacyIndexMd) issues.push("V7-css: docs/index.md still exists")

  // V8-budget
  const htmlBytes = Buffer.byteLength(html, "utf8")
  const cssBytes = Buffer.byteLength(css, "utf8")
  if (htmlBytes > HTML_BUDGET) {
    issues.push(`V8-budget: docs/index.html is ${htmlBytes} bytes, budget ${HTML_BUDGET}`)
  }
  if (cssBytes > CSS_BUDGET) {
    issues.push(`V8-budget: docs/assets/site.css is ${cssBytes} bytes, budget ${CSS_BUDGET}`)
  }
  if (htmlBytes + cssBytes > COMBINED_BUDGET) {
    issues.push(`V8-budget: docs page and stylesheet total ${htmlBytes + cssBytes} bytes, budget ${COMBINED_BUDGET}`)
  }

  return issues
}
