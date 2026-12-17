import { describe, expect, it } from "vitest"

import { parseBetterleaks } from "./betterleaks.ts"
import { parseOutput } from "./index.ts"

// Shape captured from betterleaks 2.0.3 `filesystem <path> --redact --output -`.
const fixture = JSON.stringify({
  schema_version: "1",
  findings: [
    {
      rule_id: "github-pat",
      rule_hash: "f7391ef451e3d3fc18843cdc3b2d12c1a87e70fd3c49caa5f8e9c26fd9c54652",
      description: "Uncovered a GitHub Personal Access Token",
      confidence: "high",
      match: { full: "ghp_SYNTHETICTOKEN0123456789abcdefghijklmn", value: "ghp_SYNTHETICTOKEN0123456789abcdefghijklmn", entropy: 4.4, fingerprint: "abc" },
      attributes: { resource: "fs.content" },
      location: { path: "leak.js", start_line: 1, end_line: 1, start_column: 12, end_column: 51 },
    },
  ],
  scan: { state: "completed", num_findings: 1 },
})

describe("parseBetterleaks", () => {
  it("maps rule, confidence and location and never copies the matched value", () => {
    const findings = parseOutput("betterleaks-json", fixture, { plugin: "betterleaks", evidence: [] })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      rule: "github-pat",
      severity: "high",
      file: "leak.js",
      line: 1,
      column: 12,
    })
    expect(JSON.stringify(findings)).not.toContain("ghp_SYNTHETICTOKEN")
  })

  it("maps medium confidence to medium severity", () => {
    const doc = JSON.parse(fixture) as { findings: { confidence: string }[] }
    doc.findings[0]!.confidence = "medium"
    expect(parseBetterleaks(JSON.stringify(doc))[0]?.severity).toBe("medium")
  })

  it("rejects non-JSON, non-object and a report without findings[]", () => {
    expect(() => parseBetterleaks("nope")).toThrow(/not JSON/)
    expect(() => parseBetterleaks("[]")).toThrow(/report object/)
    expect(() => parseBetterleaks("{}")).toThrow(/findings/)
    expect(() => parseBetterleaks("")).toThrow(/empty/)
  })
})
