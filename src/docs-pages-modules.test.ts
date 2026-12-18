import { describe, expect, it } from "vitest"

import { checkAssetRules } from "./docs-pages-assets.ts"
import { checkGuideRules } from "./docs-pages-guides.ts"
import type { DocsCheckContext, DocsPagesInput } from "./docs-pages-rules.ts"

function context(overrides: Partial<DocsPagesInput> = {}): DocsCheckContext {
  const input: DocsPagesInput = {
    layoutHtml: "",
    docsCss: "",
    configYml: "",
    siteCss: "",
    pages: new Map(),
    docsFiles: new Set(),
    mermaidJs: new Uint8Array(),
    diagramsJs: "",
    thirdPartyNotices: "",
    guideLayoutHtml: "",
    guides: new Map(),
    guideCss: "",
    guidePdfs: new Map(),
    notFoundHtml: "",
    llmsTxt: "",
    faviconSvg: "",
    ...overrides,
  }
  return {
    input,
    layoutHtml: input.layoutHtml,
    rawLayoutHtml: input.layoutHtml,
    docsCss: input.docsCss,
    siteCss: input.siteCss,
    configYml: input.configYml,
    issues: [],
  }
}

describe("docs check modules", () => {
  it("asset checks report an external script and a raw hex colour", () => {
    const ctx = context({
      layoutHtml: '<html lang="en"><script src="https://cdn.example/x.js"></script></html>',
      docsCss: "a { color: #fff }",
    })
    checkAssetRules(ctx)
    expect(ctx.issues.some((issue) => issue.startsWith("D4-no-external"))).toBe(true)
    expect(ctx.issues.some((issue) => issue.startsWith("D5-css-tokens"))).toBe(true)
  })

  it("guide checks report missing Mermaid assets and a missing 404 page", () => {
    const ctx = context()
    checkGuideRules(ctx)
    expect(ctx.issues.some((issue) => issue.startsWith("D9-mermaid-assets"))).toBe(true)
    expect(ctx.issues.some((issue) => issue.startsWith("D11-static-assets"))).toBe(true)
  })
})
