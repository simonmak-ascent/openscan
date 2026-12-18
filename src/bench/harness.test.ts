import { describe, expect, it } from "vitest"

import { allPass, compareMetrics, THRESHOLDS } from "./harness.ts"

const base = { wallMs: 100, sumPluginMs: 100, longestPluginMs: 100 }

describe("bench harness", () => {
  it("passes an equal variant", () => {
    const comparisons = compareMetrics(base, { ...base })
    expect(allPass(comparisons)).toBe(true)
    for (const comparison of comparisons) expect(comparison.ratio).toBe(1)
  })

  it("fails a doubled variant against the 1.5x threshold", () => {
    const comparisons = compareMetrics(base, { wallMs: 200, sumPluginMs: 200, longestPluginMs: 200 })
    expect(allPass(comparisons)).toBe(false)
    for (const comparison of comparisons) {
      expect(comparison.threshold).toBe(1.5)
      expect(comparison.pass).toBe(false)
    }
  })

  it("keeps a fixed threshold table", () => {
    expect(THRESHOLDS).toEqual({ wallMs: 1.5, sumPluginMs: 1.5, longestPluginMs: 1.5 })
  })
})
