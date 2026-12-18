/** The docs guide and static-asset checks (D9-D11). */
import { createHash } from "node:crypto"

import { contrastRatio } from "./docs-site.ts"
import {
  ASSET_LINK_RELS,
  DIAGRAMS_JS_BUDGET,
  DIAGRAMS_JS_TOKENS,
  FAVICON_BUDGET,
  GUIDE_LAYOUT_BUDGET,
  GUIDE_SCRIPTS,
  MERMAID_BYTES,
  MERMAID_SHA256,
  MERMAID_VERSION,
  STATIC_BUDGET,
  hasUnquotedColon,
  mermaidNoticeSection,
  scriptIssues,
  type DocsCheckContext,
} from "./docs-pages-rules.ts"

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

export function checkGuideRules(ctx: DocsCheckContext): void {
  const { input, issues } = ctx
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
}
