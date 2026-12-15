import { describe, expect, it } from "vitest"

import type { Finding } from "./findings.ts"
import { GLOSSARY, SEVERITY_RANK, atOrAbove, explainFinding, formatExplain } from "./glossary.ts"

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: "a".repeat(64),
    plugin: "semgrep",
    rule: "r1",
    title: "SQL injection",
    severity: "high",
    message: "User input reaches a query.",
    location: { file: "src/a.ts", line: 4 },
    cwe: ["CWE-89"],
    owasp: "A05:2025",
    evidence: [],
    corroboration: 1,
    ...overrides,
  }
}

describe("glossary", () => {
  it("explains all five severities with a meaning and a next step", () => {
    for (const severity of Object.keys(GLOSSARY) as (keyof typeof GLOSSARY)[]) {
      expect(GLOSSARY[severity].plain.length).toBeGreaterThan(0)
      expect(GLOSSARY[severity].meaning.length).toBeGreaterThan(0)
      expect(GLOSSARY[severity].nextStep.length).toBeGreaterThan(0)
    }
  })

  it("ranks critical above high above medium above low above info", () => {
    expect(SEVERITY_RANK.critical).toBeGreaterThan(SEVERITY_RANK.high)
    expect(SEVERITY_RANK.high).toBeGreaterThan(SEVERITY_RANK.medium)
    expect(SEVERITY_RANK.medium).toBeGreaterThan(SEVERITY_RANK.low)
    expect(SEVERITY_RANK.low).toBeGreaterThan(SEVERITY_RANK.info)
  })

  it("implements atOrAbove", () => {
    expect(atOrAbove("high", "medium")).toBe(true)
    expect(atOrAbove("medium", "medium")).toBe(true)
    expect(atOrAbove("low", "high")).toBe(false)
  })

  it("writes a plain block with what it means, where, and the next step", () => {
    const text = explainFinding(finding({ remediation: "Use a parameterised query." }), {
      name: "Semgrep",
      homepage: "https://semgrep.dev",
    })
    expect(text).toContain("What this means")
    expect(text).toContain("Next step: Use a parameterised query.")
    expect(text).toContain("Where: src/a.ts:4")
    expect(text).toContain("Found by: Semgrep")
    expect(text).toContain("A05:2025")
    expect(explainFinding(finding()).startsWith("SQL injection (High)")).toBe(true)
  })

  it("falls back to the severity's next step and handles an empty set", () => {
    expect(explainFinding(finding())).toContain("Next step: Fix it in this release.")
    expect(formatExplain([], new Map())).toBe("No findings to explain.")
  })
})
