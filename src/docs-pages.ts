/** Content validator for the Jekyll-rendered docs pages under `docs/`. */

import {
  CSS_BUDGET,
  LAYOUT_BUDGET,
  hasUnquotedColon,
  stripMarkdownCode,
  unwrapRelativeUrls,
  type DocsPagesInput,
} from "./docs-pages-rules.ts"
import { checkAssetRules } from "./docs-pages-assets.ts"
import { checkGuideRules } from "./docs-pages-guides.ts"

export type { DocsPagesInput } from "./docs-pages-rules.ts"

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

  const ctx = { input, layoutHtml, rawLayoutHtml, docsCss, siteCss, configYml, issues }
  checkAssetRules(ctx)
  checkGuideRules(ctx)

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
