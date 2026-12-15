import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseNjsscan } from "./njsscan.ts"

const fixture = JSON.stringify({
  nodejs: {
    "express_xss": {
      metadata: { severity: "ERROR", cwe: "CWE-79: Improper Neutralization", description: "XSS" },
      files: [{ file_path: "routes/a.js", match_lines: [12, 12] }],
    },
    "node_insecure_hash": {
      metadata: { severity: "WARNING", cwe: "CWE-327", description: "Weak hash" },
      files: [{ file_path: "lib/hash.js", match_lines: [4, 4] }, { file_path: "lib/other.js", match_lines: [9, 9] }],
    },
  },
  templates: {},
  errors: [],
})

describe("parseNjsscan", () => {
  it("flattens the real nodejs/templates map shape into findings", () => {
    const findings = parseOutput("njsscan-json", fixture, { plugin: "njsscan", evidence: [] })
    expect(findings).toHaveLength(3)
    expect(findings[0]).toMatchObject({
      rule: "express_xss",
      severity: "high",
      file: "routes/a.js",
      line: 12,
      cwe: ["CWE-79"],
    })
    expect(findings[1]).toMatchObject({ rule: "node_insecure_hash", severity: "medium", file: "lib/hash.js", line: 4 })
    expect(findings[2]).toMatchObject({ rule: "node_insecure_hash", file: "lib/other.js", line: 9 })
  })

  it("throws a clear error when no known collection exists", () => {
    expect(() => parseNjsscan("{}")).toThrow(/no nodejs or templates/)
    expect(() => parseNjsscan("nope")).toThrow(/not JSON/)
  })
})
