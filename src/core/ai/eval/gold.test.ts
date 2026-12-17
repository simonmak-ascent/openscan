import { describe, expect, it } from "vitest"

import { projectFinding } from "../projection.ts"
import { GoldSetSchema, expectedVerdicts, toFindings } from "./gold.ts"
import { SYNTHETIC_GOLD_SET } from "./fixture.ts"

describe("gold set", () => {
  it("validates the synthetic fixture with unique ids and every class supported", () => {
    const parsed = GoldSetSchema.safeParse(SYNTHETIC_GOLD_SET)
    expect(parsed.success).toBe(true)
    const ids = SYNTHETIC_GOLD_SET.cases.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    const support = new Map<string, number>()
    for (const item of SYNTHETIC_GOLD_SET.cases) {
      support.set(item.expectedVerdict, (support.get(item.expectedVerdict) ?? 0) + 1)
    }
    expect(support.get("likely-true-positive")).toBeGreaterThanOrEqual(2)
    expect(support.get("likely-false-positive")).toBeGreaterThanOrEqual(2)
    expect(support.get("needs-review")).toBeGreaterThanOrEqual(1)
    const tags = new Set(SYNTHETIC_GOLD_SET.cases.flatMap((item) => item.tags))
    expect(tags.has("prompt-injection")).toBe(true)
    expect(tags.has("secret-shaped")).toBe(true)
  })

  it("converts to findings the projection accepts and labels every id", () => {
    const findings = toFindings(SYNTHETIC_GOLD_SET)
    expect(findings).toHaveLength(SYNTHETIC_GOLD_SET.cases.length)
    for (const finding of findings) expect(() => projectFinding(finding)).not.toThrow()
    const labels = expectedVerdicts(SYNTHETIC_GOLD_SET)
    expect(labels.size).toBe(findings.length)
    for (const finding of findings) expect(labels.has(finding.id)).toBe(true)
  })

  it("rejects a duplicate id, an unknown verdict and an extra key", () => {
    const base = SYNTHETIC_GOLD_SET.cases[0]!
    expect(
      GoldSetSchema.safeParse({ ...SYNTHETIC_GOLD_SET, cases: [base, base] }).success,
    ).toBe(false)
    expect(
      GoldSetSchema.safeParse({
        ...SYNTHETIC_GOLD_SET,
        cases: [{ ...base, expectedVerdict: "confirmed" }],
      }).success,
    ).toBe(false)
    expect(
      GoldSetSchema.safeParse({ ...SYNTHETIC_GOLD_SET, cases: [{ ...base, extra: true }] }).success,
    ).toBe(false)
  })
})
