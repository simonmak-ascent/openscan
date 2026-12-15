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
const has = (issues: string[], code: string): boolean => issues.some((issue) => issue.startsWith(code))

describe("the docs pages", () => {
  it("validate with zero issues", () => {
    expect(validateDocsPages(input)).toEqual([])
  })

  it("front matter is followed by the intact # heading", () => {
    for (const stem of EXPECTED_DOC_PAGES) {
      const source = pages.get(stem) ?? ""
      expect(/^---\nlayout: default\ntitle: .+\n---\n# /.test(source)).toBe(true)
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

  it("ties the browser render expectation to the fence counts", () => {
    const counts: Record<string, number> = {}
    for (const [stem, source] of pages) {
      counts[stem] = (source.match(/^```mermaid$/gm) ?? []).length
    }
    expect(counts).toEqual({
      architecture: 7,
      container: 0,
      "openscan-container-plan": 0,
      "openscan-design": 1,
      "openscan-release-plan": 0,
      "openscan-v2-addendum": 0,
      "owasp-asvs": 0,
      "plan-docs-pages": 0,
      "plan-github-pages": 0,
      plugins: 3,
      release: 0,
      "threat-model": 0,
      tools: 17,
    })
    expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(28)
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
    expect(has(withLayout((s) => s.replace('href="index.html#tools"', 'href="/openscan/tools.html"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace('href="index.html#tools"', 'href="//example.test/tools.html"')), "D4-no-external")).toBe(true)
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
    expect(has(withLayout((s) => s.replace('href="assets/docs.css"', "")), "D7-layout-links")).toBe(true)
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
    expect(has(withLayout((s) => s.replace('src="assets/diagrams.js"', 'src="assets/other.js"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace('src="assets/mermaid.min.js"', 'src="/openscan/assets/mermaid.min.js"')), "D4-no-external")).toBe(true)
    expect(has(withLayout((s) => s.replace('src="assets/mermaid.min.js"', 'src="//cdn.example/x.js"')), "D4-no-external")).toBe(true)
    expect(
      has(
        withLayout((s) =>
          s.replace('<script src="assets/diagrams.js" defer></script>', '<script src="assets/diagrams.js" defer></script><script src="assets/diagrams.js" defer></script>'),
        ),
        "D4-no-external",
      ),
    ).toBe(true)
    expect(has(withLayout((s) => s.replace('src="assets/diagrams.js"', 'src="assets/diagrams.js?v=1"')), "D4-no-external")).toBe(true)
    expect(
      has(
        withLayout((s) => s.replace('<script src="assets/diagrams.js" defer></script>', '<script src="assets/diagrams.js" defer onload="x"></script>')),
        "D4-no-external",
      ),
    ).toBe(true)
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
})
