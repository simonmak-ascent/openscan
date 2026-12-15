import { describe, expect, it } from "vitest"
import { compareFindings } from "./compare.ts"
import type { Finding } from "./findings.ts"

function finding(id: string, rule: string, severity: Finding["severity"] = "medium"): Finding {
  return {
    id,
    plugin: "demo",
    rule,
    title: rule,
    severity,
    message: `${rule} finding`,
    location: { file: "app.ts", line: 1 },
    cwe: [],
    evidence: [],
    corroboration: 1,
  }
}

const a = finding("a".repeat(64), "rule-a", "high")
const b = finding("b".repeat(64), "rule-b", "medium")
const c = finding("c".repeat(64), "rule-c", "low")

describe("compareFindings", () => {
  it("reports new, fixed and unchanged findings by fingerprint id", () => {
    const comparison = compareFindings([a, b], [b, c])
    expect(comparison.new.map((item) => item.rule)).toEqual(["rule-c"])
    expect(comparison.fixed.map((item) => item.rule)).toEqual(["rule-a"])
    expect(comparison.unchanged.map((item) => item.rule)).toEqual(["rule-b"])
  })

  it("treats a metadata change on the same fingerprint as unchanged", () => {
    const updated = { ...b, message: "reworded in a newer tool version", severity: "high" as const }
    const comparison = compareFindings([b], [updated])
    expect(comparison.new).toEqual([])
    expect(comparison.fixed).toEqual([])
    expect(comparison.unchanged).toEqual([updated])
  })

  it("handles empty runs and identical runs", () => {
    expect(compareFindings([], [])).toEqual({ new: [], fixed: [], unchanged: [] })
    const identical = compareFindings([a, b], [a, b])
    expect(identical.new).toEqual([])
    expect(identical.fixed).toEqual([])
    expect(identical.unchanged).toEqual([a, b])
  })
})
