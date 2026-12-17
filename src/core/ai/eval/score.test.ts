import { describe, expect, it } from "vitest"

import type { Triage } from "../schema.ts"
import { scoreVerdicts } from "./score.ts"

const A: Triage = "likely-true-positive"
const B: Triage = "likely-false-positive"
const C: Triage = "needs-review"

function map(entries: [string, Triage][]): Map<string, Triage> {
  return new Map(entries)
}

describe("accuracy and per-class", () => {
  it("matches a hand-computed three-class matrix", () => {
    const metrics = scoreVerdicts(
      map([["1", A], ["2", A], ["3", A], ["4", B], ["5", C]]),
      map([["1", A], ["2", A], ["3", B], ["4", B], ["5", A]]),
    )
    expect(metrics.total).toBe(5)
    expect(metrics.correct).toBe(3)
    expect(metrics.missing).toBe(0)
    expect(metrics.accuracy).toBeCloseTo(0.6)
    expect(metrics.perClass[A]).toMatchObject({ support: 3, predicted: 3, truePositives: 2 })
    expect(metrics.perClass[A]?.precision).toBeCloseTo(2 / 3)
    expect(metrics.perClass[A]?.recall).toBeCloseTo(2 / 3)
    expect(metrics.perClass[B]).toMatchObject({ support: 1, predicted: 2, truePositives: 1 })
    expect(metrics.perClass[C]).toMatchObject({ support: 1, predicted: 0, truePositives: 0 })
  })

  it("counts a missing prediction as incorrect and excludes it from kappa", () => {
    const metrics = scoreVerdicts(
      map([["1", A], ["2", A], ["3", B]]),
      map([["1", A], ["3", A]]),
    )
    expect(metrics.accuracy).toBeCloseTo(1 / 3)
    expect(metrics.missing).toBe(1)
    expect(metrics.kappa).toBeCloseTo(0)
  })

  it("reports zero, not NaN, for an unsupported or unpredicted class", () => {
    const metrics = scoreVerdicts(map([["1", A]]), map([["1", A]]))
    expect(metrics.perClass[B]?.precision).toBe(0)
    expect(metrics.perClass[B]?.recall).toBe(0)
    expect(Number.isNaN(metrics.perClass[B]?.precision)).toBe(false)
    expect(metrics.accuracy).toBe(1)
  })
})

describe("kappa", () => {
  it("is 1 for a perfect matrix", () => {
    expect(scoreVerdicts(map([["1", A], ["2", B], ["3", C]]), map([["1", A], ["2", B], ["3", C]])).kappa).toBe(1)
  })

  it("matches the hand-computed value 2/7", () => {
    const metrics = scoreVerdicts(
      map([["1", A], ["2", A], ["3", A], ["4", B], ["5", C]]),
      map([["1", A], ["2", A], ["3", B], ["4", B], ["5", A]]),
    )
    expect(metrics.kappa).toBeCloseTo(2 / 7)
  })

  it("is negative when agreement is below chance", () => {
    const metrics = scoreVerdicts(
      map([["1", A], ["2", A], ["3", B], ["4", B]]),
      map([["1", B], ["2", B], ["3", A], ["4", A]]),
    )
    expect(metrics.kappa).toBeLessThan(0)
  })

  it("is 1 when chance agreement is 1 and observed agreement is 1", () => {
    expect(scoreVerdicts(map([["1", A]]), map([["1", A]])).kappa).toBe(1)
  })

  it("is 0 when there is no complete pair", () => {
    expect(scoreVerdicts(map([["1", A]]), new Map()).kappa).toBe(0)
  })
})
