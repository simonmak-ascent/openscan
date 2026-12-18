import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { contrastRatio, validateDocsSite, type DocsSiteInput } from "./docs-site.ts"
import { OWASP_2025 } from "./core/owasp.ts"

const root = fileURLToPath(new URL("..", import.meta.url))
const docsDir = join(root, "docs")
const pages = new Map<string, string>(
  readdirSync(docsDir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => [name.slice(0, -".md".length), readFileSync(join(docsDir, name), "utf8")]),
)

function listFiles(dir: string, base: string = dir): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) files.push(...listFiles(full, base))
    else files.push(relative(base, full).split(sep).join("/"))
  }
  return files
}

const html = readFileSync(join(docsDir, "index.html"), "utf8")
const css = readFileSync(join(docsDir, "assets", "site.css"), "utf8")
const input: DocsSiteInput = {
  html,
  css,
  docsFiles: new Set(listFiles(docsDir)),
  legacyIndexMd: existsSync(join(docsDir, "index.md")),
  owasp: Object.entries(OWASP_2025),
  pages,
}

const withHtml = (mutate: (source: string) => string): string[] =>
  validateDocsSite({ ...input, html: mutate(html) })
const withCss = (mutate: (source: string) => string): string[] =>
  validateDocsSite({ ...input, css: mutate(css) })
const withPage = (stem: string, mutate: (source: string) => string): string[] => {
  const next = new Map(pages)
  next.set(stem, mutate(pages.get(stem) ?? ""))
  return validateDocsSite({ ...input, pages: next })
}
const withoutPage = (stem: string): string[] => {
  const next = new Map(pages)
  next.delete(stem)
  return validateDocsSite({ ...input, pages: next })
}
const has = (issues: string[], code: string): boolean => issues.some((issue) => issue.startsWith(code))

describe("the GitHub Pages landing page", () => {
  it("validates with zero issues", () => {
    expect(validateDocsSite(input)).toEqual([])
  })

  it("has no legacy docs/index.md", () => {
    expect(input.legacyIndexMd).toBe(false)
  })

  it("computes WCAG contrast ratios", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1)
    expect(contrastRatio("#141414", "#141414")).toBeCloseTo(1, 5)
  })

  it("stays inside the byte budgets", () => {
    expect(Buffer.byteLength(html, "utf8")).toBeLessThanOrEqual(20_480)
    expect(Buffer.byteLength(css, "utf8")).toBeLessThanOrEqual(16_384)
    expect(Buffer.byteLength(html, "utf8") + Buffer.byteLength(css, "utf8")).toBeLessThanOrEqual(36_864)
  })

  it("passes the static-serve smoke script", () => {
    const output = execFileSync(process.execPath, [join(root, "scripts", "check-docs-site.mjs")], { encoding: "utf8" })
    expect(output).toContain("docs-site smoke: ok")
  })
})

describe("rejects the known-bad fixtures", () => {
  it("(a) rejects a second <h1> before V1-structure", () => {
    expect(has(withHtml((s) => s.replace("</h1>", "</h1><h1>Again</h1>")), "V1-structure")).toBe(true)
  })

  it("(b) rejects root-absolute local references", () => {
    expect(has(withHtml((s) => s.replace('href="assets/site.css"', 'href="/assets/site.css"')), "V3-relative-refs")).toBe(true)
    expect(has(withHtml((s) => s.replace('href="tools.html"', 'href="/openscan/tools.html"')), "V3-relative-refs")).toBe(true)
  })

  it("(c) rejects a local link to a missing page", () => {
    expect(has(withHtml((s) => s.replace('href="architecture.html"', 'href="missing-page.html"')), "V3-relative-refs")).toBe(true)
  })

  it("(d) rejects external scripts and external stylesheets", () => {
    expect(
      has(withHtml((s) => s.replace("</body>", '<script src="https://cdn.example/x.js"></script></body>')), "V2-no-external"),
    ).toBe(true)
    expect(
      has(
        withHtml((s) => s.replace("</head>", '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Open+Sans"></head>')),
        "V2-no-external",
      ),
    ).toBe(true)
    expect(
      has(
        withHtml((s) => s.replace("</head>", '<link rel="stylesheet" href="//fonts.googleapis.com/css2?family=Open+Sans"></head>')),
        "V2-no-external",
      ),
    ).toBe(true)
    expect(
      has(withHtml((s) => s.replace("</body>", '<img src="//tracker.example/p.png"></body>')), "V2-no-external"),
    ).toBe(true)
    expect(
      has(
        withHtml((s) => s.replace("</head>", '<link rel="alternate stylesheet" href="https://fonts.googleapis.com/css2?family=Open+Sans"></head>')),
        "V2-no-external",
      ),
    ).toBe(true)
    expect(
      has(withHtml((s) => s.replace('href="architecture.html"', 'href="//evil.example/architecture.html"')), "V3-relative-refs"),
    ).toBe(true)
  })

  it("(e) rejects a missing tool id or OWASP id", () => {
    expect(has(withPage("tools", (s) => s.replaceAll("hadolint", "had-o-lint")), "V5-content")).toBe(true)
    expect(has(withPage("owasp-top10-2025", (s) => s.replaceAll("A07", "A7")), "V5-content")).toBe(true)
    expect(has(withoutPage("tools"), "V5-content")).toBe(true)
    expect(has(withoutPage("owasp-top10-2025"), "V5-content")).toBe(true)
    expect(has(withHtml((s) => s.replace("One framework over open-source tools", "One framework")), "V5-content")).toBe(true)
  })

  it("(f) rejects a stylesheet without the prefers-reduced-motion guard", () => {
    expect(has(withCss((s) => s.replaceAll("prefers-reduced-motion", "prefers-motion")), "V7-css")).toBe(true)
  })

  it("(g) rejects a page surface equal to the text colour", () => {
    expect(
      has(withCss((s) => s.replace("--ap-color-surface-page: #141414;", "--ap-color-surface-page: #f4f4f4;")), "V6-contrast"),
    ).toBe(true)
  })

  it("(h) rejects a stylesheet beyond the byte budget", () => {
    expect(has(withCss((s) => `${s}\n/* ${"x".repeat(18_000)} */`), "V8-budget")).toBe(true)
  })

  it("(i) rejects a legacy token or a raw hex colour in a rule", () => {
    expect(has(withCss((s) => s.replace("--ap-color-focus:", "--paper: #fff;\n  --ap-color-focus:")), "V7-css")).toBe(true)
    expect(has(withCss((s) => `${s}\n.extra { color: #ff00ff; }\n`), "V7-css")).toBe(true)
  })

  it("(j) rejects a missing --ap-font-mono bypass comment or @font-face", () => {
    expect(has(withCss((s) => s.replaceAll("no monospace font token", "font")), "V7-css")).toBe(true)
    expect(has(withCss((s) => `${s}\n@font-face { font-family: X; src: local(X); }\n`), "V7-css")).toBe(true)
  })

  it("(k) rejects the light :root token values", () => {
    const light = css
      .replace("--ap-color-surface-page: #141414;", "--ap-color-surface-page: #ffffff;")
      .replace("--ap-color-surface-raised: #262626;", "--ap-color-surface-raised: #efefef;")
      .replace("--ap-color-text: #f4f4f4;", "--ap-color-text: #000000;")
      .replace("--ap-color-text-body: #e2e2e2;", "--ap-color-text-body: #3c3c3c;")
      .replace("--ap-color-text-accent: #5bc8e8;", "--ap-color-text-accent: #005467;")
      .replace("--ap-color-focus: #5bc8e8;", "--ap-color-focus: #005467;")
      .replace("--ap-color-border-subtle: #3a3a3a;", "--ap-color-border-subtle: #efefef;")
    expect(has(validateDocsSite({ ...input, css: light }), "V6-contrast")).toBe(true)
  })

  it("(m) rejects a missing main tabindex, bad or extra JSON-LD, missing links and HTML over budget", () => {
    expect(has(withHtml((s) => s.replace(' tabindex="-1"', "")), "V1-structure")).toBe(true)
    expect(
      has(withHtml((s) => s.replace("</head>", '<script type="application/ld+json">{ not json }</script></head>')), "V2-no-external"),
    ).toBe(true)
    expect(
      has(
        withHtml((s) => s.replace("</head>", '<script type="application/ld+json">{"@type":"Thing"}</script></head>')),
        "V2-no-external",
      ),
    ).toBe(true)
    expect(has(withHtml((s) => s.replace("</head>", "<script>alert(1)</script></head>")), "V2-no-external")).toBe(true)
    expect(
      has(withHtml((s) => s.replace('href="guides/Ascent_Partners_AI_Security_Guide.html"', 'href="missing.html"')), "V4-links"),
    ).toBe(true)
    expect(has(withHtml((s) => s.replaceAll('href="owasp-top10-2025.html"', 'href="tools.html"')), "V4-links")).toBe(true)
    expect(has(withHtml((s) => s.replace('href="sarif-report.html"', 'href="tools.html"')), "V4-links")).toBe(true)
    expect(has(withHtml((s) => s.replace('href="ci-integration.html"', 'href="tools.html"')), "V4-links")).toBe(true)
    expect(has(withHtml((s) => s.replace('<link rel="canonical" href="https://simonmak-ascent.github.io/openscan/">', "")), "V4-links")).toBe(true)
    expect(has(withHtml((s) => `${s}${" ".repeat(21_000)}`), "V8-budget")).toBe(true)
  })

  it("accepts the canonical link as metadata but rejects external stylesheets", () => {
    expect(html.includes('<link rel="canonical" href="https://simonmak-ascent.github.io/openscan/">')).toBe(true)
    expect(validateDocsSite(input).filter((issue) => issue.startsWith("V2-no-external"))).toEqual([])
  })
})
