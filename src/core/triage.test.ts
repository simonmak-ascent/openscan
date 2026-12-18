import { describe, expect, it } from "vitest"

import type { Finding } from "./findings.ts"
import { OpenscanConfigSchema } from "./schema.ts"
import { applySuppressions, matchesPath } from "./triage.ts"

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: "a".repeat(64),
    plugin: "demo",
    rule: "A01",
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

describe("matchesPath", () => {
  it("keeps * inside one segment and lets ** cross them", () => {
    expect(matchesPath("src/a.ts", "src/*.ts")).toBe(true)
    expect(matchesPath("src/sub/a.ts", "src/*.ts")).toBe(false)
    expect(matchesPath("src/sub/a.ts", "src/**/*.ts")).toBe(true)
    expect(matchesPath("a.ts", "**/*.ts")).toBe(true)
    expect(matchesPath("src/a.ts", "src/a.ts")).toBe(true)
    expect(matchesPath("src/a.ts", "src/b.ts")).toBe(false)
  })

  it("normalises Windows separators in the file and the pattern", () => {
    expect(matchesPath("src\\sub\\a.ts", "src/**/*.ts")).toBe(true)
    expect(matchesPath("src/a.ts", "src\\*.ts")).toBe(true)
  })
})

describe("applySuppressions", () => {
  it("keeps everything without a policy", () => {
    const findings = [finding(), finding({ rule: "A02" })]
    expect(applySuppressions(findings)).toEqual({ kept: findings, suppressed: [] })
  })

  it("suppresses an exact fingerprint", () => {
    const accepted = finding({ id: "b".repeat(64) })
    const result = applySuppressions([accepted, finding()], [{ fingerprint: "b".repeat(64) }])
    expect(result.suppressed).toEqual([accepted])
    expect(result.kept).toHaveLength(1)
  })

  it("suppresses by rule, optionally narrowed by path", () => {
    const inSrc = finding({ location: { file: "src/a.ts" } })
    const inTest = finding({ location: { file: "test/a.ts" } })
    expect(applySuppressions([inSrc, inTest], [{ rule: "A01" }]).suppressed).toHaveLength(2)
    const narrowed = applySuppressions([inSrc, inTest], [{ rule: "A01", path: "src/**" }])
    expect(narrowed.suppressed).toEqual([inSrc])
    expect(narrowed.kept).toEqual([inTest])
  })

  it("suppresses a finding matching several entries once", () => {
    const result = applySuppressions(
      [finding({ id: "c".repeat(64) })],
      [{ rule: "A01" }, { fingerprint: "c".repeat(64) }, { rule: "A01", path: "**" }],
    )
    expect(result.suppressed).toHaveLength(1)
  })

  it("never suppresses a different rule at the same path", () => {
    const other = finding({ rule: "A02", location: { file: "src/a.ts" } })
    expect(applySuppressions([other], [{ rule: "A01", path: "src/**" }]).suppressed).toEqual([])
  })

  it("matches an absolute finding path against the target root", () => {
    const absolute = finding({ location: { file: "/repo/src/a.ts" } })
    const result = applySuppressions([absolute], [{ rule: "A01", path: "src/**" }], { root: "/repo" })
    expect(result.suppressed).toEqual([absolute])
    expect(applySuppressions([absolute], [{ rule: "A01", path: "src/**" }]).suppressed).toEqual([])
  })

  it("honours a target-scoped entry only for that target", () => {
    const entry = { rule: "A01", target: "alpha" }
    expect(applySuppressions([finding()], [entry], { targetId: "alpha" }).suppressed).toHaveLength(1)
    expect(applySuppressions([finding()], [entry], { targetId: "beta" }).suppressed).toHaveLength(0)
  })
})

describe("the triage config", () => {
  it("defaults to an empty policy", () => {
    expect(OpenscanConfigSchema.parse({}).triage).toEqual({ suppress: [] })
  })

  it("requires a fingerprint or a rule", () => {
    expect(OpenscanConfigSchema.safeParse({ triage: { suppress: [{ reason: "x" }] } }).success).toBe(false)
  })

  it("rejects a path without a rule", () => {
    expect(OpenscanConfigSchema.safeParse({ triage: { suppress: [{ path: "src/*.ts" }] } }).success).toBe(false)
  })

  it("accepts the documented forms", () => {
    const parsed = OpenscanConfigSchema.safeParse({
      triage: {
        suppress: [
          { rule: "A01", path: "src/*.ts", reason: "accepted" },
          { fingerprint: "a".repeat(64) },
        ],
      },
    })
    expect(parsed.success).toBe(true)
  })
})
