import { describe, expect, it } from "vitest"

import { parseSemgrep } from "./semgrep.ts"

const fixture = JSON.stringify({
  results: [
    {
      check_id: "javascript.express.security.audit.sqli",
      path: "src/server.ts",
      start: { line: 330, col: 18 },
      extra: {
        message: "Possible SQL injection",
        severity: "ERROR",
        metadata: { cwe: ["CWE-89: Improper Neutralization of Special Elements in SQL"] },
      },
    },
    {
      check_id: "javascript.lang.correctness.useless",
      path: "src/a.ts",
      start: { line: 4 },
      extra: { message: "Minor", severity: "WARNING" },
    },
  ],
})

describe("parseSemgrep", () => {
  it("maps severity, location and CWE metadata", () => {
    const findings = parseSemgrep(fixture)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({
      rule: "javascript.express.security.audit.sqli",
      severity: "high",
      file: "src/server.ts",
      line: 330,
      column: 18,
      cwe: ["CWE-89"],
    })
    expect(findings[1]?.severity).toBe("medium")
    expect(findings[1]?.cwe).toBeUndefined()
  })

  it("rejects non-JSON and a document without results", () => {
    expect(() => parseSemgrep("nope")).toThrow(/not JSON/)
    expect(() => parseSemgrep("{}")).toThrow(/results/)
  })
})
