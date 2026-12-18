import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { contentIssues } from "./docs-content.ts"
import { OWASP_2025 } from "./core/owasp.ts"

const root = fileURLToPath(new URL("..", import.meta.url))
const docsDir = join(root, "docs")
const pages = new Map<string, string>(
  readdirSync(docsDir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => [name.slice(0, -".md".length), readFileSync(join(docsDir, name), "utf8")]),
)
const owasp = Object.entries(OWASP_2025)

describe("the docs content assertions", () => {
  it("accept the real catalogue and mapping pages", () => {
    expect(contentIssues({ owasp, pages })).toEqual([])
  })

  it("reject a missing page instead of passing silently", () => {
    const next = new Map(pages)
    next.delete("tools")
    expect(contentIssues({ owasp, pages: next })).toContain("V5-content: docs/tools.md is missing")
  })

  it("reject a dropped tool id or OWASP name", () => {
    const tools = new Map(pages)
    tools.set("tools", (tools.get("tools") ?? "").replaceAll("hadolint", "had-o-lint"))
    expect(contentIssues({ owasp, pages: tools }).some((issue) => issue.includes("tool id hadolint"))).toBe(true)
    const mapping = new Map(pages)
    mapping.set("owasp-top10-2025", (mapping.get("owasp-top10-2025") ?? "").replaceAll("A07", "A7"))
    expect(contentIssues({ owasp, pages: mapping }).some((issue) => issue.includes("OWASP id A07"))).toBe(true)
  })

  it("does not accept a substring as a tool id or a name from another row", () => {
    const tools = new Map(pages)
    tools.set("tools", "plugin-unavailable only")
    expect(contentIssues({ owasp, pages: tools }).some((issue) => issue.includes("tool id lab"))).toBe(true)
    const mapping = new Map(pages)
    mapping.set("owasp-top10-2025", "| LLM01 | Prompt Injection |")
    const issues = contentIssues({ owasp, pages: mapping })
    expect(issues.some((issue) => issue.includes("OWASP id A05"))).toBe(true)
    expect(issues.some((issue) => issue.includes("OWASP name Injection"))).toBe(true)
  })
})
