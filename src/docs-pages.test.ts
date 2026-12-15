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
})
