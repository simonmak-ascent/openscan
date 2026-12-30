import { describe, expect, it } from "vitest"

import type { Finding } from "./findings.ts"
import { compareRelevance, compareSeverity, isToolStatusRule, sortFindings } from "./relevance.ts"

let seq = 0
function finding(overrides: Partial<Finding> = {}): Finding {
  seq += 1
  return {
    id: String(seq).padStart(64, "0"),
    plugin: "demo",
    rule: `r${seq}`,
    title: `Finding ${seq}`,
    severity: "medium",
    message: "m",
    location: {},
    cwe: [],
    evidence: [],
    corroboration: 1,
    ...overrides,
  }
}

describe("compareRelevance", () => {
  it("puts severity first", () => {
    expect(compareRelevance(finding({ severity: "high" }), finding({ severity: "low" }))).toBeLessThan(0)
  })

  it("then confidence, higher first and absent last", () => {
    expect(
      compareRelevance(finding({ confidence: 0.9 }), finding({ confidence: 0.2 })),
    ).toBeLessThan(0)
    expect(compareRelevance(finding({}), finding({ confidence: 0.1 }))).toBeGreaterThan(0)
    expect(compareRelevance(finding({ confidence: 0.1 }), finding({}))).toBeLessThan(0)
  })

  it("then corroboration, fixable and new-since-baseline", () => {
    expect(compareRelevance(finding({ corroboration: 3 }), finding({ corroboration: 1 }))).toBeLessThan(0)
    expect(compareRelevance(finding({ fixable: true }), finding({ fixable: false }))).toBeLessThan(0)
    expect(
      compareRelevance(finding({ newSinceBaseline: true }), finding({ newSinceBaseline: false })),
    ).toBeLessThan(0)
  })

  it("is a total order on distinct keys and a stable tie on equal ones", () => {
    const a = finding({ severity: "high", confidence: 0.5 })
    const b = finding({ severity: "high", confidence: 0.5 })
    expect(compareRelevance(a, b)).toBe(0)
    expect(compareRelevance(b, a)).toBe(0)
    const input = [b, a]
    expect(sortFindings(input)).toEqual([b, a])
  })

  it("sorts by the documented order and offers a severity mode", () => {
    const low = finding({ severity: "low" })
    const highNoConfidence = finding({ severity: "high" })
    const highConfident = finding({ severity: "high", confidence: 0.9 })
    expect(sortFindings([low, highNoConfidence, highConfident]).map((f) => f.title)).toEqual([
      highConfident.title,
      highNoConfidence.title,
      low.title,
    ])
    expect(sortFindings([low, highConfident], "severity")[0]?.title).toBe(highConfident.title)
  })
})

describe("isToolStatusRule", () => {
  it("matches every stub rule and nothing else", () => {
    for (const rule of [
      "plugin-timeout",
      "plugin-error",
      "plugin-parse-error",
      "plugin-unavailable",
      "plugin-aborted",
      "scope-refused",
    ]) {
      expect(isToolStatusRule(rule), rule).toBe(true)
    }
    expect(isToolStatusRule("r1")).toBe(false)
    expect(isToolStatusRule("10038")).toBe(false)
  })
})

describe("tool-status ordering", () => {
  it("sorts tool-status findings after real findings in both modes", () => {
    const realHigh = finding({ severity: "high", rule: "xss" })
    const toolHigh = finding({ severity: "high", rule: "plugin-timeout" })
    const refusedMedium = finding({ severity: "medium", rule: "scope-refused" })
    expect(compareRelevance(realHigh, toolHigh)).toBeLessThan(0)
    expect(compareRelevance(realHigh, refusedMedium)).toBeLessThan(0)
    expect(compareSeverity(realHigh, toolHigh)).toBeLessThan(0)
    expect(compareSeverity(realHigh, refusedMedium)).toBeLessThan(0)
  })

  it("sorts a plugin-unavailable info after a real info", () => {
    const realInfo = finding({ severity: "info", rule: "endpoint-inventory" })
    const unavailable = finding({ severity: "info", rule: "plugin-unavailable" })
    expect(compareRelevance(realInfo, unavailable)).toBeLessThan(0)
    expect(compareSeverity(realInfo, unavailable)).toBeLessThan(0)
  })
})
