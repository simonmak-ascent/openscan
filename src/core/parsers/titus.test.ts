import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseTitus } from "./titus.ts"

// Shape captured from titus 1.3.1 `scan --format json`; the snippet/group values are a
// synthetic token asserted absent from findings.
const fixture = JSON.stringify([
  {
    RuleID: "kingfisher.github.1",
    RuleName: "GitHub Personal Access Token",
    Location: { Source: { Start: { Line: 1, Column: 12 }, End: { Line: 1, Column: 51 } } },
    Groups: ["Z2hwX1NZTlRIRVRJQ1RPS0VOMDEyMzQ1Njc4OWFiY2RlZmdoaWprbG1u"],
    Snippet: { Matching: "ghp_SYNTHETICTOKEN0123456789abcdefghijklmn" },
    locations: [{ path: "leak.js", range: { start: { line: 1, column: 12 } } }],
  },
])

describe("parseTitus", () => {
  it("maps rule, location and drops the snippet", () => {
    const findings = parseOutput("titus-json", fixture, { plugin: "titus", evidence: [] })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      rule: "kingfisher.github.1",
      title: "GitHub Personal Access Token",
      severity: "high",
      file: "leak.js",
      line: 1,
      column: 12,
    })
    expect(JSON.stringify(findings)).not.toContain("ghp_SYNTHETICTOKEN")
  })

  it("rejects non-JSON and non-array input", () => {
    expect(() => parseTitus("nope")).toThrow(/not JSON/)
    expect(() => parseTitus("{}")).toThrow(/array/)
    expect(() => parseTitus("")).toThrow(/empty/)
  })
})
