import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync } from "node:fs"
import { join, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { EXPECTED_DOC_PAGES, validateDocsPages, type DocsPagesInput } from "./docs-pages.ts"

const root = fileURLToPath(new URL("..", import.meta.url))
const docsDir = join(root, "docs")

const layoutHtml = readFileSync(join(docsDir, "_layouts", "default.html"), "utf8")
const docsCss = readFileSync(join(docsDir, "assets", "docs.css"), "utf8")
const configYml = readFileSync(join(docsDir, "_config.yml"), "utf8")
const siteCss = readFileSync(join(docsDir, "assets", "site.css"), "utf8")
const mermaidJs = readFileSync(join(docsDir, "assets", "mermaid.min.js"))
const diagramsJs = readFileSync(join(docsDir, "assets", "diagrams.js"), "utf8")
const thirdPartyNotices = readFileSync(join(root, "THIRD-PARTY-NOTICES.md"), "utf8")
const guideLayoutHtml = readFileSync(join(docsDir, "_layouts", "guide.html"), "utf8")
const guideDir = join(docsDir, "guides")
const guideNames = readdirSync(guideDir)
const guides = new Map<string, string>(
  guideNames
    .filter((name) => name.endsWith(".md"))
    .map((name) => [name.slice(0, -".md".length), readFileSync(join(guideDir, name), "utf8")]),
)
const guidePdfs = new Map<string, Uint8Array>(
  guideNames.filter((name) => name.endsWith(".pdf")).map((name) => [name, readFileSync(join(guideDir, name))]),
)
const guideCss = readFileSync(join(guideDir, "assets", "guide.css"), "utf8")
const notFoundHtml = readFileSync(join(docsDir, "404.html"), "utf8")
const llmsTxt = readFileSync(join(docsDir, "llms.txt"), "utf8")
const faviconSvg = readFileSync(join(docsDir, "assets", "favicon.svg"), "utf8")
const pages = new Map<string, string>(
  readdirSync(docsDir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => [name.slice(0, -".md".length), readFileSync(join(docsDir, name), "utf8")]),
)
const input: DocsPagesInput = {
  layoutHtml,
  docsCss,
  configYml,
  siteCss,
  pages,
  docsFiles: new Set(readdirSync(docsDir, { recursive: true }).map((entry) => String(entry).split(sep).join("/"))),
  mermaidJs,
  diagramsJs,
  thirdPartyNotices,
  guideLayoutHtml,
  guides,
  guideCss,
  guidePdfs,
  notFoundHtml,
  llmsTxt,
  faviconSvg,
}

const withLayout = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, layoutHtml: mutate(layoutHtml) })
const withCss = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, docsCss: mutate(docsCss) })
const withConfig = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, configYml: mutate(configYml) })
const withPage = (stem: string, mutate: (source: string) => string): string[] => {
  const next = new Map(pages)
  next.set(stem, mutate(pages.get(stem) ?? ""))
  return validateDocsPages({ ...input, pages: next })
}
const withNotices = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, thirdPartyNotices: mutate(thirdPartyNotices) })
const withMermaid = (bytes: Uint8Array): string[] => validateDocsPages({ ...input, mermaidJs: bytes })
const withDiagrams = (mutate: (source: string) => string, dropFile = false): string[] => {
  const docsFiles = dropFile
    ? new Set([...input.docsFiles].filter((file) => file !== "assets/diagrams.js"))
    : input.docsFiles
  return validateDocsPages({ ...input, docsFiles, diagramsJs: mutate(diagramsJs) })
}
const withGuideLayout = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, guideLayoutHtml: mutate(guideLayoutHtml) })
const withGuides = (stem: string, mutate: (source: string) => string): string[] => {
  const next = new Map(guides)
  next.set(stem, mutate(guides.get(stem) ?? ""))
  return validateDocsPages({ ...input, guides: next })
}
const withGuidePdf = (name: string, bytes: Uint8Array): string[] => {
  const next = new Map(guidePdfs)
  next.set(name, bytes)
  return validateDocsPages({ ...input, guidePdfs: next })
}
const withGuideCss = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, guideCss: mutate(guideCss) })
const withNotFound = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, notFoundHtml: mutate(notFoundHtml) })
const withLlms = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, llmsTxt: mutate(llmsTxt) })
const withFavicon = (mutate: (source: string) => string): string[] =>
  validateDocsPages({ ...input, faviconSvg: mutate(faviconSvg) })
const has = (issues: string[], code: string): boolean => issues.some((issue) => issue.startsWith(code))
/** The depth-independent form every site-local reference in the default layout must use. */
const rel = (path: string): string => `{{ '${path}' | relative_url }}`

describe("the docs pages", () => {
  it("validate with zero issues", () => {
    expect(validateDocsPages(input)).toEqual([])
  })

  it("front matter is followed by the intact # heading", () => {
    for (const stem of EXPECTED_DOC_PAGES) {
      const source = pages.get(stem) ?? ""
      expect(/^---\nlayout: default\ntitle: .+\ndescription: .+\n(?:sitemap: false\n)?---\n# /.test(source)).toBe(true)
    }
    for (const [stem, source] of guides) {
      expect(/^---\n[\s\S]*?layout: guide[\s\S]*?\n---\n\n?## /.test(source), stem).toBe(true)
    }
  })

  it("every page has no unwrapped Liquid delimiters", () => {
    for (const stem of EXPECTED_DOC_PAGES) {
      const source = pages.get(stem) ?? ""
      const withoutRaw = source.replace(/\{%\s*raw\s*%\}([\s\S]*?)\{%\s*endraw\s*%\}/g, "")
      expect(withoutRaw.includes("{{"), stem).toBe(false)
      expect(withoutRaw.includes("{%"), stem).toBe(false)
    }
  })

  it("rejects an unwrapped Liquid delimiter on any page", () => {
    const issues = withPage("architecture", (source) => `${source}\n\`{{.Config.User}}\`\n`)
    expect(has(issues, "D1-frontmatter")).toBe(true)
    expect(issues.some((issue) => issue.includes("architecture"))).toBe(true)
  })

  it("passes the static-serve smoke script", () => {
    const output = execFileSync(process.execPath, [join(root, "scripts", "check-docs-site.mjs")], { encoding: "utf8" })
    expect(output).toContain("docs-site smoke: ok")
  })

  it("names the current adapter count wherever a current page states one", () => {
    for (const [stem, source] of pages) {
      // Historical plan records keep the counts they were written with.
      if (/^(plan-|openscan-)/.test(stem)) continue
      expect(source.includes("14 open-source"), `${stem}: stale 14-tool claim`).toBe(false)
    }
  })

  it("ties the browser render expectation to the fence counts", () => {
    const counts: Record<string, number> = {}
    for (const [stem, source] of pages) {
      counts[stem] = (source.match(/^```mermaid$/gm) ?? []).length
    }
    expect(counts).toEqual({
      "ai-assistance": 0,
      "ai-assistance-research": 0,
      architecture: 7,
      container: 0,
      "ci-integration": 0,
      marketing: 0,
      "openscan-container-plan": 0,
      "openscan-design": 1,
      "openscan-release-plan": 0,
      "openscan-v2-addendum": 0,
      "owasp-asvs": 0,
      "openscan-dast-plan": 0,
      "openscan-gap-fix-plan": 0,
      "openscan-pentest-expansion-plan": 0,
      "owasp-top10-2025": 0,
      "plan-docs-pages": 0,
      "plan-github-pages": 0,
      plugins: 3,
      release: 0,
      "sarif-report": 0,
      "threat-model": 0,
      "use-with-llms": 0,
      tools: 18,
    })
    expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(29)
    const guideCounts: Record<string, number> = {}
    for (const [stem, source] of guides) {
      guideCounts[stem] = (source.match(/^```mermaid$/gm) ?? []).length
    }
    expect(guideCounts).toEqual({
      Ascent_Partners_AI_Security_Guide: 4,
      Ascent_Partners_API_Security_Guide: 3,
      Ascent_Partners_Open_Source_Cyber_Security_Guide: 4,
    })
    expect(Object.values(guideCounts).reduce((sum, n) => sum + n, 0)).toBe(11)
  })
})

describe("rejects the known-bad fixtures", () => {
  it("(a) rejects missing front matter, a wrong layout or an empty title", () => {
    expect(has(withPage("tools", (s) => s.replace(/^---\n[\s\S]*?\n---\n/, "")), "D1-frontmatter")).toBe(true)
    expect(has(withPage("tools", (s) => s.replace("layout: default", "layout: other")), "D1-frontmatter")).toBe(true)
    expect(has(withPage("tools", (s) => s.replace(/^title: .+$/m, "title:")), "D1-frontmatter")).toBe(true)
  })

  it("(b) rejects a theme in the config or a missing baseurl", () => {
    expect(has(withConfig((s) => `${s}theme: jekyll-theme-cayman\n`), "D2-config")).toBe(true)
    expect(has(withConfig((s) => `${s}remote_theme: x\n`), "D2-config")).toBe(true)
    expect(has(withConfig((s) => s.replace("baseurl: /openscan", "")), "D2-config")).toBe(true)
  })

  it("(c) rejects a second h1 or a missing content placeholder", () => {
    expect(has(withLayout((s) => s.replace("</main>", "<h1>Extra</h1></main>")), "D3-layout-structure")).toBe(true)
    expect(has(withLayout((s) => s.replace("{{ content }}", "")), "D3-layout-structure")).toBe(true)
  })

  it("(d) rejects external scripts and stylesheets", () => {
    expect(has(withLayout((s) => s.replace("</head>", '<script src="https://cdn.example/x.js"></script></head>')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace("</head>", '<link rel="stylesheet" href="//cdn.example/x.css"></head>')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace("</head>", '<link rel="alternate stylesheet" href="https://cdn.example/x.css"></head>')), "D4-no-external")).toBe(true)
  })

  it("(e) rejects root-absolute or protocol-relative layout links", () => {
    expect(has(withLayout((s) => s.replace(`href="${rel("/index.html")}#tools"`, 'href="/openscan/tools.html"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`href="${rel("/index.html")}#tools"`, 'href="//example.test/tools.html"')), "D4-no-external")).toBe(true)
  })

  it("(f) rejects a raw hex colour or :root in docs.css", () => {
    expect(has(withCss((s) => `${s}\n.bad { color: #ff00ff; }\n`), "D5-css-tokens")).toBe(true)
    expect(has(withCss((s) => `:root { --x: 1; }\n${s}`), "D5-css-tokens")).toBe(true)
  })

  it("(g) rejects an undeclared var token in docs.css", () => {
    expect(has(withCss((s) => `${s}\n.bad { color: var(--ap-undeclared-token); }\n`), "D5-css-tokens")).toBe(true)
  })

  it("(h) rejects a missing reduced-motion guard or mermaid white-space rule", () => {
    expect(has(withCss((s) => s.replaceAll("prefers-reduced-motion", "prefers-motion")), "D6-css-prose")).toBe(true)
    expect(has(withCss((s) => s.replaceAll("white-space: pre", "white-space: normal")), "D6-css-prose")).toBe(true)
  })

  it("(i) rejects a missing docs.css link or lab warning in the layout", () => {
    expect(has(withLayout((s) => s.replace(`href="${rel("/assets/docs.css")}"`, "")), "D7-layout-links")).toBe(true)
    expect(has(withLayout((s) => s.replace("never be deployed", "be kept local")), "D7-layout-links")).toBe(true)
  })

  it("(j) rejects docs.css beyond the byte budget", () => {
    expect(has(withCss((s) => `${s}\n/* ${"x".repeat(13_000)} */`), "D8-budget")).toBe(true)
  })

  it("(k) rejects an unwrapped Liquid delimiter in the plan page", () => {
    expect(has(withPage("plan-docs-pages", (s) => `${s}\n{{ page.title }}\n`), "D1-frontmatter")).toBe(true)
  })

  it("(l) rejects an unexpected docs page", () => {
    const next = new Map(pages)
    next.set("extra-page", pages.get("tools") ?? "")
    expect(has(validateDocsPages({ ...input, pages: next }), "D1-frontmatter")).toBe(true)
  })

  it("(m) rejects an inline script in the layout", () => {
    expect(has(withLayout((s) => s.replace("</head>", "<script>alert(1)</script></head>")), "D4-no-external")).toBe(true)
  })

  it("(n) rejects disallowed, root-absolute, protocol-relative, duplicated or query-string scripts", () => {
    const diagrams = `<script src="${rel("/assets/diagrams.js")}" defer></script>`
    expect(has(withLayout((s) => s.replace(`src="${rel("/assets/diagrams.js")}"`, `src="${rel("/assets/other.js")}"`)), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`src="${rel("/assets/mermaid.min.js")}"`, 'src="/openscan/assets/mermaid.min.js"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`src="${rel("/assets/mermaid.min.js")}"`, 'src="//cdn.example/x.js"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(diagrams, diagrams + diagrams)), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`src="${rel("/assets/diagrams.js")}"`, `src="${rel("/assets/diagrams.js")}?v=1"`)), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(diagrams, diagrams.replace(" defer>", ' defer onload="x">'))), "D4-no-external")).toBe(true)
  })

  it("(o) rejects the allowed scripts when the Liquid conditional is removed or weakened", () => {
    const ungated = layoutHtml
      .replace(/\{% if content contains '<pre><code class="language-mermaid">' %\}\n/, "")
      .replace(/\{% endif %\}\n/, "")
    expect(has(validateDocsPages({ ...input, layoutHtml: ungated }), "D4-no-external")).toBe(true)
    const broad = layoutHtml.replace(
      "{% if content contains '<pre><code class=\"language-mermaid\">' %}",
      '{% if content contains "language-mermaid" %}',
    )
    expect(has(validateDocsPages({ ...input, layoutHtml: broad }), "D4-no-external")).toBe(true)
    const otherMarker = layoutHtml.replace(
      "{% if content contains '<pre><code class=\"language-mermaid\">' %}",
      "{% if content contains '<div class=\"mermaid\">' %}",
    )
    expect(has(validateDocsPages({ ...input, layoutHtml: otherMarker }), "D4-no-external")).toBe(true)
  })

  it("(p) rejects a missing, tampered or unrecorded Mermaid bundle", () => {
    expect(has(withMermaid(new Uint8Array(0)), "D9-mermaid-assets")).toBe(true)
    const tampered = Buffer.from(mermaidJs)
    tampered[0] = (tampered[0] ?? 0) ^ 0xff
    expect(has(withMermaid(tampered), "D9-mermaid-assets")).toBe(true)
    expect(has(withNotices((s) => s.replace("11.17.2", "0.0.0")), "D9-mermaid-assets")).toBe(true)
    expect(has(withNotices((s) => s.replace("3572661", "")), "D9-mermaid-assets")).toBe(true)
    expect(has(withNotices((s) => s.replace(/sha256 `[0-9a-f]{64}`/, "sha256 `none`")), "D9-mermaid-assets")).toBe(true)
    expect(has(withNotices((s) => s.replace("licence MIT;", "licence X;")), "D9-mermaid-assets")).toBe(true)
    expect(
      has(withNotices((s) => s.replaceAll("https://mermaid.js.org/", "").replaceAll("https://github.com/mermaid-js/mermaid", "")), "D9-mermaid-assets"),
    ).toBe(true)
    expect(has(withNotices((s) => s.replace("vendored unmodified at `docs/assets/mermaid.min.js`", "vendored unmodified")), "D9-mermaid-assets")).toBe(true)
  })

  it("(q) rejects missing, oversized, off-token or API-less diagrams.js", () => {
    expect(has(withDiagrams(() => "", true), "D9-mermaid-assets")).toBe(true)
    expect(has(withDiagrams((s) => `${s}\n/* ${"x".repeat(8_300)} */`), "D9-mermaid-assets")).toBe(true)
    expect(has(withDiagrams((s) => `${s}\ncolor: #ff00ff;\n`), "D9-mermaid-assets")).toBe(true)
    expect(has(withDiagrams((s) => `${s}\n// https://example.test/x\n`), "D9-mermaid-assets")).toBe(true)
    expect(has(withDiagrams((s) => s.replaceAll("getComputedStyle", "console")), "D9-mermaid-assets")).toBe(true)
  })

  it("(r) rejects a missing .mermaid overflow or svg max-width rule", () => {
    expect(has(withCss((s) => s.replaceAll(".docs-body .mermaid", ".docs-body .diagram")), "D6-css-prose")).toBe(true)
    expect(has(withCss((s) => s.replace("max-width: 100%", "max-width: none")), "D6-css-prose")).toBe(true)
  })

  it("(s) rejects a missing or unquoted description on a docs or guide page", () => {
    expect(has(withPage("tools", (s) => s.replace(/^description: .+\n/m, "")), "D1-frontmatter")).toBe(true)
    expect(has(withPage("tools", (s) => s.replace(/^description: .+$/m, 'description: unquoted: value')), "D1-frontmatter")).toBe(true)
    expect(has(withGuides("Ascent_Partners_AI_Security_Guide", (s) => s.replace(/^description: .+\n/m, "")), "D10-guides")).toBe(true)
    expect(
      has(withGuides("Ascent_Partners_AI_Security_Guide", (s) => s.replace(/^description: .+$/m, "description: unquoted: value")), "D10-guides"),
    ).toBe(true)
  })

  it("(t) rejects a guide layout missing h1, PDF link, series nav or relative assets", () => {
    expect(has(withGuideLayout((s) => s.replace(/<h1>[\s\S]*?<\/h1>/, "")), "D10-guides")).toBe(true)
    expect(has(withGuideLayout((s) => s.replace('href="{{ page.pdf | escape }}"', 'href="index.html"')), "D10-guides")).toBe(true)
    expect(has(withGuideLayout((s) => s.replaceAll("Ascent_Partners_API_Security_Guide.html", "")), "D10-guides")).toBe(true)
    expect(has(withGuideLayout((s) => s.replace('href="../index.html"', 'href="/openscan/index.html"')), "D10-guides")).toBe(true)
    expect(has(withGuideLayout((s) => s.replace('href="../assets/site.css"', 'href="https://cdn.example/site.css"')), "D10-guides")).toBe(true)
    expect(
      has(
        withGuideLayout((s) => s.replace("</head>", '<link rel="stylesheet" href="https://cdn.example/x.css"></head>')),
        "D10-guides",
      ),
    ).toBe(true)
    expect(has(withGuideLayout((s) => s.replace("</head>", '<img src="https://cdn.example/x.png"></head>')), "D10-guides")).toBe(true)
    expect(has(withGuideLayout((s) => s.replace("</main>", "<h1>Extra</h1></main>")), "D10-guides")).toBe(true)
  })

  it("(u) rejects a bad guide front matter, fence count or PDF", () => {
    expect(has(withGuides("Ascent_Partners_AI_Security_Guide", (s) => s.replace("layout: guide", "layout: default")), "D10-guides")).toBe(true)
    expect(has(withGuides("Ascent_Partners_AI_Security_Guide", (s) => s.replace(/^pdf: .+\n/m, "")), "D10-guides")).toBe(true)
    expect(has(withGuides("Ascent_Partners_AI_Security_Guide", (s) => `${s}\n\`\`\`mermaid\nA-->B\n\`\`\`\n`), "D10-guides")).toBe(true)
    expect(has(withGuidePdf("Ascent_Partners_AI_Security_Guide.pdf", new Uint8Array([1, 2, 3])), "D10-guides")).toBe(true)
    expect(has(withGuidePdf("Ascent_Partners_AI_Security_Guide.pdf", new Uint8Array(0)), "D10-guides")).toBe(true)
  })

  it("(v) rejects a broad, ungated or wrong-path guide script gate", () => {
    const broad = guideLayoutHtml.replace(
      "{% if content contains '<pre><code class=\"language-mermaid\">' %}",
      '{% if content contains "language-mermaid" %}',
    )
    expect(has(validateDocsPages({ ...input, guideLayoutHtml: broad }), "D10-guides")).toBe(true)
    const ungated = guideLayoutHtml
      .replace(/\{% if content contains '<pre><code class="language-mermaid">' %\}\n/, "")
      .replace(/\{% endif %\}\n/, "")
    expect(has(validateDocsPages({ ...input, guideLayoutHtml: ungated }), "D10-guides")).toBe(true)
    expect(has(withGuideLayout((s) => s.replace('src="../assets/diagrams.js"', 'src="assets/diagrams.js"')), "D10-guides")).toBe(true)
  })

  it("(w) rejects missing or bad 404.html, llms.txt or favicon.svg", () => {
    expect(has(withNotFound((s) => s.replace('name="robots" content="noindex"', "")), "D11-static-assets")).toBe(true)
    expect(has(withNotFound((s) => s.replace("<h1>Page not found</h1>", "")), "D11-static-assets")).toBe(true)
    expect(
      has(
        withNotFound((s) => s.replace('href="/openscan/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.html"', 'href="/openscan/"')),
        "D11-static-assets",
      ),
    ).toBe(true)
    expect(has(withNotFound((s) => s.replace('href="/openscan/index.html#docs"', 'href="/openscan/"')), "D11-static-assets")).toBe(true)
    expect(has(withLlms((s) => s.replace("architecture.html", "missing.html")), "D11-static-assets")).toBe(true)
    expect(has(withLlms((s) => `---\n${s}`), "D11-static-assets")).toBe(true)
    expect(has(withFavicon((s) => s.replace("<svg", "<div")), "D11-static-assets")).toBe(true)
  })

  it("(x) rejects a guide.css print-header contrast regression", () => {
    expect(has(withGuideCss((s) => s.replaceAll("#44505f", "#7a8796")), "D11-static-assets")).toBe(true)
  })

  it("(y) rejects invalid or extra inline JSON-LD in the default layout", () => {
    expect(
      has(withLayout((s) => s.replace("</head>", '<script type="application/ld+json">{ not json }</script></head>')), "D4-no-external"),
    ).toBe(true)
    expect(
      has(
        withLayout((s) => s.replace("</head>", '<script type="application/ld+json">{"@type":"Thing"}</script></head>')),
        "D4-no-external",
      ),
    ).toBe(true)
  })

  it("(z) rejects diagrams.js missing an accessibility token", () => {
    expect(has(withDiagrams((s) => s.replaceAll("aria-label", "aria-lab")), "D9-mermaid-assets")).toBe(true)
    expect(has(withDiagrams((s) => s.replaceAll("namespaceURI", "ns")), "D9-mermaid-assets")).toBe(true)
  })

  it("(aa) rejects an unwrapped Liquid delimiter in a guide", () => {
    expect(has(withGuides("Ascent_Partners_API_Security_Guide", (s) => `${s}\n{{ page.title }}\n`), "D10-guides")).toBe(true)
  })

  it("(ab) rejects a missing sitemap: false on an internal page", () => {
    expect(has(withPage("marketing", (s) => s.replace(/^sitemap: false\n/m, "")), "D12-sitemap")).toBe(true)
    expect(has(withPage("plan-docs-pages", (s) => s.replace(/^sitemap: false\n/m, "")), "D12-sitemap")).toBe(true)
  })

  it("(ac) rejects a public page marked sitemap: false", () => {
    expect(
      has(withPage("tools", (s) => s.replace(/^(description: .+)\n/m, "$1\nsitemap: false\n")), "D12-sitemap"),
    ).toBe(true)
  })

  it("(ad) rejects malformed or non-FAQPage page-body JSON-LD", () => {
    expect(has(withPage("owasp-top10-2025", (s) => s.replace('"@type": "FAQPage"', '"@type": "Thing"')), "D13-jsonld")).toBe(true)
    expect(
      has(
        withPage("owasp-top10-2025", (s) => s.replace(/"mainEntity": \[[\s\S]*?\]\n\}/, '"mainEntity": [broken')),
        "D13-jsonld",
      ),
    ).toBe(true)
  })

  it("(ae) rejects a real page-body <script> element", () => {
    expect(has(withPage("tools", (s) => `${s}\n<script>alert(1)</script>\n`), "D13-jsonld")).toBe(true)
    expect(
      has(withPage("owasp-top10-2025", (s) => s.replace("</script>", "</script><script>alert(1)</script>")), "D13-jsonld"),
    ).toBe(true)
  })

  it("(af) accepts backticked or fenced <script> mentions in a page body", () => {
    const mention = `${"\n"}See \`<script>alert(1)</script>\` in a backticked example.\n\n\`\`\`html\n<script>alert(1)</script>\n\`\`\`\n`
    expect(has(withPage("tools", (s) => `${s}${mention}`), "D13-jsonld")).toBe(false)
  })

  it("(ag) rejects a bare relative layout reference that skips relative_url", () => {
    expect(has(withLayout((s) => s.replace(`href="${rel("/index.html")}"`, 'href="index.html"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`href="${rel("/assets/site.css")}"`, 'href="assets/site.css"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`href="${rel("/index.html")}"`, "href='index.html'")), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`href="${rel("/index.html")}"`, 'href="{{ \'/index.html\' }}"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`href="${rel("/index.html")}"`, 'href="{{ site.url }}/index.html"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace(`href="${rel("/assets/favicon.svg")}"`, "href='{{ \"/assets/favicon.svg\" | relative_url }}'")), "D4-no-external")).toBe(false)
  })

  it("(ah) measures the layout budget in raw bytes, not unwrapped bytes", () => {
    const unwrapped = layoutHtml.replace(/\{\{\s*['"](\/?[^'"]*)['"]\s*\|\s*relative_url\s*\}\}/g, (_m, p: string) => p.replace(/^\//, ""))
    const pad = 8_192 - Buffer.byteLength(unwrapped, "utf8")
    expect(pad).toBeGreaterThan(0)
    expect(has(withLayout((s) => `${s}${"x".repeat(pad)}`), "D8-budget")).toBe(true)
  })
})

describe("new marketing landing pages", () => {
  it("carry honest wording, required facts and cross-links", () => {
    const owasp = pages.get("owasp-top10-2025") ?? ""
    for (const id of ["A01", "A02", "A03", "A04", "A05", "A06", "A07", "A08", "A09", "A10", "LLM01"]) {
      expect(owasp, id).toContain(id)
    }
    expect(owasp).toContain("not certified")
    expect(owasp).toContain("unmapped")
    expect(owasp).toContain("FAQPage")
    expect(owasp).toContain("tools.html")
    expect(owasp).toContain("owasp-asvs.html")

    const sarif = pages.get("sarif-report") ?? ""
    expect(sarif).toContain("--format sarif")
    expect(sarif).toContain("SARIF 2.1.0")
    expect(sarif).toContain("partialFingerprints")
    expect(sarif).toContain("ci-integration.html")

    const ci = pages.get("ci-integration") ?? ""
    expect(ci).toContain("--fail-on")
    expect(ci).toContain("exit 2")
    expect(ci).toContain("--allow-active")
    expect(ci).toMatch(/not\s+certified/)

    expect((pages.get("tools") ?? "").split("\n").find((line) => line.startsWith("# ")) ?? "").toContain("62")
    expect(pages.get("tools") ?? "").toContain("owasp-top10-2025.html")
    expect(pages.get("plugins") ?? "").toContain("adapter_request.yml")
    expect(pages.get("plugins") ?? "").toContain("ci-integration.html")
  })
})
