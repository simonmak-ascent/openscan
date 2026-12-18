import { describe, expect, it } from "vitest"

import type { Finding } from "../findings.ts"
import { buildOverview } from "./overview.ts"

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: "a".repeat(64),
    plugin: "demo",
    rule: "r",
    title: "T",
    severity: "medium",
    message: "m",
    location: {},
    cwe: [],
    evidence: [],
    corroboration: 1,
    ...overrides,
  }
}

function report(findings: Finding[]): { runId: string; findings: Finding[] } {
  return { runId: "20261215T000000Z-abcdef", findings }
}

describe("buildOverview", () => {
  it("counts by severity plus unmapped and names the headline", () => {
    const overview = buildOverview(
      report([
        finding({ severity: "high", owasp: "A05:2025" }),
        finding({ severity: "high" }),
        finding({ severity: "low" }),
      ]),
    )
    expect(overview.headline).toBe("3 finding(s): 0 critical, 2 high, 0 medium, 1 low, 0 info.")
    expect(overview.counts).toMatchObject({ high: 2, low: 1, unmapped: 2 })
  })

  it("lists at most three distinct actions, highest severity first", () => {
    const overview = buildOverview(
      report([
        finding({ severity: "low", remediation: "low fix" }),
        finding({ severity: "critical", remediation: "critical fix" }),
        finding({ severity: "high", remediation: "high fix" }),
        finding({ severity: "high", remediation: "high fix" }),
        finding({ severity: "medium", remediation: "medium fix" }),
      ]),
    )
    expect(overview.topActions).toEqual(["critical fix", "high fix", "medium fix"])
  })

  it("handles an empty run and carries the tools through", () => {
    const overview = buildOverview(report([]), [
      { id: "semgrep", name: "Semgrep", version: "1", versionSource: "manifest", capabilities: ["sast"] },
    ])
    expect(overview.headline).toContain("No findings")
    expect(overview.topActions).toEqual([])
    expect(overview.tools[0]?.id).toBe("semgrep")
    expect(overview.explanation).toContain("tool that could not run")
  })

  it("reports no comparison without a baseline, even when findings exist", () => {
    const overview = buildOverview(report([finding(), finding({ severity: "high" })]))
    expect(overview.changes).toEqual({ baseline: false, new: 0, known: 0 })
  })

  it("counts new and known against the baseline", () => {
    const overview = buildOverview(
      report([
        finding({ newSinceBaseline: true }),
        finding({ newSinceBaseline: true }),
        finding({ newSinceBaseline: false }),
        finding({ newSinceBaseline: false }),
        finding({ newSinceBaseline: false }),
      ]),
    )
    expect(overview.changes).toEqual({ baseline: true, new: 2, known: 3 })
    expect(overview.changes.new + overview.changes.known).toBe(5)
  })

  it("is all new or all known at the edges", () => {
    expect(buildOverview(report([finding({ newSinceBaseline: true })])).changes).toEqual({
      baseline: true,
      new: 1,
      known: 0,
    })
    expect(buildOverview(report([finding({ newSinceBaseline: false })])).changes).toEqual({
      baseline: true,
      new: 0,
      known: 1,
    })
  })

  it("excludes operational stubs that never carried the flag from both counts", () => {
    const overview = buildOverview(report([finding({ newSinceBaseline: true }), finding()]))
    expect(overview.changes).toEqual({ baseline: true, new: 1, known: 0 })
  })
})
