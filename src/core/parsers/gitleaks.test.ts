import { describe, expect, it } from "vitest"

import { parseGitleaks } from "./gitleaks.ts"

const fixture = JSON.stringify([
  {
    RuleID: "aws-access-token",
    Description: "AWS Access Token",
    File: "src/config.ts",
    StartLine: 12,
    EndLine: 12,
    Secret: "AKIAIOSFODNN7EXAMPLE",
    Match: "const key = 'AKIAIOSFODNN7EXAMPLE'",
  },
  { RuleID: "generic-api-key", Description: "Generic API Key", File: "src/b.ts", StartLine: 3, Tags: ["verified"] },
])

describe("parseGitleaks", () => {
  it("maps rule, location and severity", () => {
    const findings = parseGitleaks(fixture)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "aws-access-token", severity: "high", file: "src/config.ts", line: 12 })
    expect(findings[1]?.severity).toBe("critical")
  })

  it("never copies the secret or the match into the finding", () => {
    const [first] = parseGitleaks(fixture)
    expect(first?.message).not.toContain("AKIAIOSFODNN7EXAMPLE")
    expect(JSON.stringify(first)).not.toContain("AKIAIOSFODNN7EXAMPLE")
  })

  it("rejects non-JSON and a non-array document", () => {
    expect(() => parseGitleaks("nope")).toThrow(/not JSON/)
    expect(() => parseGitleaks("{}")).toThrow(/array/)
  })

  it("treats empty output or a JSON null as no leaks", () => {
    expect(parseGitleaks("")).toEqual([])
    expect(parseGitleaks("null")).toEqual([])
    expect(parseGitleaks("  \n")).toEqual([])
  })
})
