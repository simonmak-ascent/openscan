import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseKingfisher } from "./kingfisher.ts"

// Shape captured from kingfisher 2.22.0 `scan --no-validate --format json` (two JSON lines:
// report envelope, then summary). The snippet value is a synthetic token, asserted absent below.
const report = JSON.stringify({
  findings: [
    {
      rule: { title: "GITHUB-PAT", name: "github-pat", id: "betterleaks.github-pat", description: "Uncovered a GitHub Personal Access Token" },
      finding: {
        snippet: "ghp_SYNTHETICTOKEN0123456789abcdefghijklmn",
        fingerprint: "4036835701338279657",
        confidence: "high",
        validation: { outcome: "not_attempted", status: "Not Attempted" },
        line: 1,
        column_start: 11,
        column_end: 50,
        path: "leak.js",
      },
    },
  ],
})
const summary = JSON.stringify({ findings: 1, rules_applied: 606, blobs_scanned: 31 })

describe("parseKingfisher", () => {
  it("parses the report JSONL and never copies the snippet", () => {
    const findings = parseOutput("kingfisher-json", `${report}\n${summary}\n`, {
      plugin: "kingfisher",
      evidence: [],
    })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      rule: "betterleaks.github-pat",
      title: "GITHUB-PAT",
      severity: "high",
      file: "leak.js",
      line: 1,
      column: 11,
    })
    expect(JSON.stringify(findings)).not.toContain("ghp_SYNTHETICTOKEN")
  })

  it("rejects non-JSON and output without a report", () => {
    expect(() => parseKingfisher("nope")).toThrow(/not JSON/)
    expect(() => parseKingfisher(summary)).toThrow(/no report object/)
    expect(() => parseKingfisher("")).toThrow(/empty/)
  })
})
