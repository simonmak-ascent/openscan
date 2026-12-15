import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseGrype } from "./grype.ts"

const fixture = JSON.stringify({
  matches: [
    {
      vulnerability: {
        id: "CVE-2024-0001",
        severity: "High",
        description: "prototype pollution in util",
        fix: { versions: ["1.0.1", "1.1.0"] },
      },
      artifact: { name: "left-pad", version: "1.0.0", type: "npm", locations: [{ path: "pnpm-lock.yaml" }] },
    },
    {
      vulnerability: { id: "CVE-2024-0002", severity: "Unknown", description: "no fix" },
      artifact: { name: "x", version: "2.0.0" },
    },
  ],
})

describe("parseGrype", () => {
  it("maps matches, severity, location and fix versions", () => {
    const findings = parseOutput("grype-json", fixture, { plugin: "grype", evidence: [] })
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({
      rule: "CVE-2024-0001",
      severity: "high",
      file: "pnpm-lock.yaml",
      fixable: true,
    })
    expect(findings[0]?.remediation).toContain("1.0.1")
    expect(findings[1]?.severity).toBe("info")
    expect(findings[1]?.fixable).toBeUndefined()
  })

  it("throws on bad JSON or a missing matches array", () => {
    expect(() => parseGrype("nope")).toThrow(/not JSON/)
    expect(() => parseGrype("{}")).toThrow(/matches/)
  })
})
