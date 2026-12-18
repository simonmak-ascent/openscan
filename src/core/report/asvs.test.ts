import { describe, expect, it } from "vitest"

import type { Finding } from "../findings.ts"
import { CapabilitySchema } from "../schema.ts"
import { CAPABILITY_CHAPTERS, buildAsvsCoverage, type CoveragePlugin } from "./asvs.ts"
import type { ScanReport } from "./json.ts"

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: "a".repeat(64),
    plugin: "semgrep",
    rule: "r",
    title: "T",
    severity: "high",
    message: "m",
    location: {},
    cwe: [],
    evidence: [],
    corroboration: 1,
    ...overrides,
  }
}

function report(findings: Finding[] = []): ScanReport {
  return {
    runId: "20261215T000000Z-abcdef",
    target: { id: "t", kind: "path" },
    plugins: [],
    summary: {
      total: findings.length,
      bySeverity: { critical: 0, high: findings.length, medium: 0, low: 0, info: 0 },
      byOwasp: {},
      unmapped: 0,
      changes: { baseline: false, new: 0, known: 0 },
      suppressed: 0,
      outsideDiff: 0,
      headline: "",
      topActions: [],
      explanation: "",
    },
    findings,
  }
}

const sastRan: CoveragePlugin[] = [{ capabilities: ["sast"], outcome: "findings" }]

describe("capability chapter map", () => {
  it("has a chapter list for every capability", () => {
    for (const capability of CapabilitySchema.options) {
      expect(CAPABILITY_CHAPTERS[capability], capability).toBeDefined()
    }
    expect(CAPABILITY_CHAPTERS.binary).toEqual(["V12", "V14", "V15"])
    expect(CAPABILITY_CHAPTERS.mobile).toEqual(["V1", "V5", "V11", "V12", "V14"])
  })
})

describe("buildAsvsCoverage", () => {
  it("covers only L1/L2 requirements (253 rows: 70 L1 + 183 L2) with chapters in V1..V17 order", () => {
    const coverage = buildAsvsCoverage(report(), [])
    expect(coverage.standard).toBe("OWASP ASVS 5.0.0")
    expect(coverage.derivedMapping).toBe(true)
    expect(coverage.requirements).toHaveLength(253)
    expect(coverage.requirements.filter((r) => r.level === 1)).toHaveLength(70)
    expect(coverage.requirements.filter((r) => r.level === 2)).toHaveLength(183)
    expect(coverage.chapters[0]?.chapterId).toBe("V1")
    expect(coverage.chapters.at(-1)?.chapterId).toBe("V17")
    expect(coverage.semantics).toContain("not a compliance")
    expect(JSON.stringify(coverage)).not.toMatch(/\bpass(ed)?\b/i)
  })

  it("is deterministic and treats an empty run with no tools as not-covered", () => {
    const first = buildAsvsCoverage(report(), [])
    const second = buildAsvsCoverage(report(), [])
    expect(first).toEqual(second)
    expect(first.requirements.every((r) => r.status === "not-covered")).toBe(true)
  })

  it("marks a finding's mapped requirement reported with its count", () => {
    const coverage = buildAsvsCoverage(
      report([finding({ asvs: ["v5.0.0-1.2.4"] }), finding({ asvs: ["v5.0.0-1.2.4"] })]),
      [],
    )
    const row = coverage.requirements.find((r) => r.id === "v5.0.0-1.2.4")
    expect(row?.status).toBe("reported")
    expect(row?.findings).toBe(2)
  })

  it("counts checked-no-finding only for a capable tool that ran ok/findings", () => {
    const covered = buildAsvsCoverage(report(), sastRan)
    const mapped = covered.requirements.find((r) => r.id === "v5.0.0-1.2.4")
    expect(mapped?.status).toBe("checked-no-finding")
    const withErrors = buildAsvsCoverage(report(), [
      { capabilities: ["sast"], outcome: "error" },
      { capabilities: ["sast"], outcome: "timeout" },
      { capabilities: ["sast"], outcome: "parse-error" },
    ])
    expect(withErrors.requirements.find((r) => r.id === "v5.0.0-1.2.4")?.status).toBe("not-covered")
    const disabled = buildAsvsCoverage(report(), [])
    expect(disabled.requirements.find((r) => r.id === "v5.0.0-1.2.4")?.status).toBe("not-covered")
  })

  it("sums per-chapter L1/L2 totals consistently", () => {
    const coverage = buildAsvsCoverage(report(), sastRan)
    for (const chapter of coverage.chapters) {
      const rows = coverage.requirements.filter((r) => r.chapterId === chapter.chapterId && r.level === 1)
      expect(chapter.l1.reported + chapter.l1.checkedNoFinding + chapter.l1.notCovered).toBe(rows.length)
    }
  })
})
