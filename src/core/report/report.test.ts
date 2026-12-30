import { describe, expect, it } from "vitest"

import type { Finding } from "../findings.ts"
import type { RunResult } from "../runner.ts"
import type { ToolInfo } from "../tools.ts"
import { buildReport, renderJson } from "./json.ts"
import { OPENSCAN_REPO, buildSarif, sarifLevel } from "./sarif.ts"

const findings: Finding[] = [
  {
    id: "a".repeat(64),
    plugin: "lab",
    rule: "A01",
    title: "A01",
    severity: "high",
    message: "confirmed exploit",
    location: { file: "src/server.test.ts", line: 10 },
    owasp: "A01:2025",
    cwe: [],
    evidence: [],
    corroboration: 1,
    asvs: ["v5.0.0-1.2.4"],
    confidence: 0.9,
  },
  {
    id: "b".repeat(64),
    plugin: "semgrep",
    rule: "r2",
    title: "R2",
    severity: "low",
    message: "minor",
    location: {},
    cwe: ["CWE-79"],
    evidence: [],
    corroboration: 1,
  },
]

const result = {
  runId: "20261215T000000Z-abcdef",
  paths: {} as RunResult["paths"],
  target: { id: "owasp-lab", kind: "path" as const, path: "/repo/targets/owasp-lab" },
  plugins: [
    {
      plugin: "lab",
      outcome: "findings" as const,
      exitCode: 0,
      signal: null,
      durationMs: 5,
      timedOut: false,
      truncated: false,
      findings,
    },
  ],
  findings,
}

const tools: ToolInfo[] = [
  {
    id: "semgrep",
    name: "Semgrep",
    version: "1.185.0",
    versionSource: "binary",
    homepage: "https://semgrep.dev",
    repository: "https://github.com/semgrep/semgrep",
    license: "LGPL-2.1-only",
    capabilities: ["sast"],
    valueAdd: "normalises CWE metadata",
  },
  {
    id: "lab",
    name: "Lab",
    version: "0.1.0",
    versionSource: "manifest",
    capabilities: ["lab"],
  },
]

describe("buildReport", () => {
  it("derives the summary from the findings", () => {
    const report = buildReport(result, tools)
    expect(report.summary.total).toBe(2)
    expect(report.summary.bySeverity.high).toBe(1)
    expect(report.summary.bySeverity.low).toBe(1)
    expect(report.summary.byOwasp).toEqual({ "A01:2025": 1 })
    expect(report.summary.unmapped).toBe(1)
    expect(report.plugins[0]?.findings).toBe(2)
    expect(report.summary.headline).toContain("2 finding(s)")
    expect(report.summary.topActions.length).toBeGreaterThan(0)
    const parsed = JSON.parse(renderJson(report)) as { runId: string; tools: unknown[] }
    expect(parsed.runId).toBe(result.runId)
    expect(parsed.tools).toHaveLength(2)
  })

  it("reports no comparison without a baseline", () => {
    const report = buildReport(result, tools)
    expect(report.summary.changes).toEqual({ baseline: false, new: 0, known: 0 })
  })

  it("summarises what changed since the baseline", () => {
    const withBaseline = {
      ...result,
      findings: findings.map((finding, index) => ({ ...finding, newSinceBaseline: index === 0 })),
    }
    const report = buildReport(withBaseline, tools)
    expect(report.summary.changes).toEqual({ baseline: true, new: 1, known: 1 })
    expect(report.summary.changes.new + report.summary.changes.known).toBe(report.summary.total)
  })

  it("puts tools[] in JSON with optional tool fields omitted, never empty", () => {
    const report = buildReport(result, tools)
    const serialised = JSON.parse(renderJson(report)) as {
      tools: { id: string; homepage?: string; license?: string; valueAdd?: string }[]
    }
    const lab = serialised.tools.find((tool) => tool.id === "lab")
    expect(lab?.homepage).toBeUndefined()
    expect(lab?.license).toBeUndefined()
    expect(serialised.tools.find((tool) => tool.id === "semgrep")?.homepage).toBe("https://semgrep.dev")
  })

  it("sorts findings by the relevance order in the report", () => {
    const report = buildReport(result, tools)
    expect(report.findings[0]?.severity).toBe("high")
  })
})

describe("buildSarif", () => {
  it("emits SARIF 2.1.0 with one rule per plugin+rule and one result per finding", () => {
    const sarif = buildSarif(buildReport(result, tools)) as {
      version: string
      runs: {
        tool: { driver: { name: string; version: string; informationUri: string; rules: { id: string; helpUri?: string }[] } }
        properties: { tools: { id: string }[]; suppressed: number; outsideDiff: number }
        taxonomies: { name: string; version: string; taxa: { id: string }[] }[]
        results: {
          ruleId: string
          level: string
          partialFingerprints: Record<string, string>
          taxa?: { id: string; toolComponent: { name: string } }[]
          properties: { tool?: { id: string; homepage?: string } }
        }[]
      }[]
    }
    expect(sarif.version).toBe("2.1.0")
    expect((sarif.runs[0] as unknown as { taxonomies: { name: string }[] }).taxonomies.map((t) => t.name)).toContain("OWASP ASVS")
    expect(sarif.runs[0]?.tool.driver.name).toBe("OpenScan")
    expect(sarif.runs[0]?.tool.driver.version).toBe("1.2.0")
    expect(sarif.runs[0]?.tool.driver.informationUri).toBe(OPENSCAN_REPO)
    expect(sarif.runs[0]?.tool.driver.rules.map((rule) => rule.id)).toEqual(["lab.A01", "semgrep.r2"])
    expect(sarif.runs[0]?.tool.driver.rules.find((rule) => rule.id === "semgrep.r2")?.helpUri).toBe(
      "https://semgrep.dev",
    )
    expect(sarif.runs[0]?.properties.tools.map((tool) => tool.id)).toEqual(["semgrep", "lab"])
    expect(sarif.runs[0]?.properties.suppressed).toBe(0)
    expect(sarif.runs[0]?.properties.outsideDiff).toBe(0)
    const scoped = buildReport(result, tools)
    scoped.summary.suppressed = 1
    scoped.summary.outsideDiff = 2
    const scopedSarif = buildSarif(scoped) as { runs: { properties: { suppressed: number; outsideDiff: number } }[] }
    expect(scopedSarif.runs[0]?.properties).toMatchObject({ suppressed: 1, outsideDiff: 2 })
    const withFlow = buildReport(result, tools)
    withFlow.findings = withFlow.findings.map((finding, index) =>
      index === 0
        ? {
            ...finding,
            codeFlows: [
              {
                message: "taint",
                locations: [{ file: "a.ts", line: 1, message: "source" }, { file: "a.ts", line: 9 }],
              },
            ],
          }
        : finding,
    )
    const flowSarif = buildSarif(withFlow) as { runs: { results: { codeFlows?: unknown }[] }[] }
    expect(flowSarif.runs[0]?.results[0]?.codeFlows).toEqual([
      {
        message: { text: "taint" },
        threadFlows: [
          {
            locations: [
              {
                location: {
                  message: { text: "source" },
                  physicalLocation: { artifactLocation: { uri: "a.ts" }, region: { startLine: 1 } },
                },
              },
              { location: { physicalLocation: { artifactLocation: { uri: "a.ts" }, region: { startLine: 9 } } } },
            ],
          },
        ],
      },
    ])
    expect(sarif.runs[0]?.results).toHaveLength(2)
    expect(sarif.runs[0]?.results[0]?.level).toBe("error")
    expect(sarif.runs[0]?.results[0]?.partialFingerprints.openscanFingerprint).toBe("a".repeat(64))
    expect(sarif.runs[0]?.results[1]?.properties.tool).toEqual({
      id: "semgrep",
      name: "Semgrep",
      homepage: "https://semgrep.dev",
    })
    expect(sarif.runs[0]?.results[0]?.taxa).toEqual([
      { id: "A01:2025", toolComponent: { name: "OWASP Top 10" } },
      { id: "v5.0.0-1.2.4", toolComponent: { name: "OWASP ASVS" } },
    ])
    const rules = (sarif.runs[0] as unknown as { tool: { driver: { rules: { id: string; properties: Record<string, unknown> }[] } } }).tool.driver.rules
    for (const rule of rules) {
      expect(typeof rule.properties["security-severity"]).toBe("string")
      if (rule.properties.precision !== undefined) {
        expect(["very-high", "high", "medium", "low"]).toContain(rule.properties.precision)
      }
    }
    expect(rules.find((rule) => rule.id === "lab.A01")?.properties["security-severity"]).toBe("8.0")
    expect(rules.find((rule) => rule.id === "lab.A01")?.properties.precision).toBe("very-high")
  })

  it("maps every severity to a SARIF level", () => {
    expect(["critical", "high", "medium", "low", "info"].map((severity) => sarifLevel(severity as Finding["severity"]))).toEqual([
      "error",
      "error",
      "warning",
      "note",
      "note",
    ])
  })

  it("emits baselineState only when newSinceBaseline is defined and renders suppressed results only when passed", () => {
    const withState = buildReport(
      {
        ...result,
        findings: findings.map((finding, index) => ({ ...finding, newSinceBaseline: index === 0 })),
      },
      tools,
    )
    const sarif = buildSarif(withState) as {
      runs: {
        tool: { driver: { rules: { id: string }[] } }
        results: { ruleId: string; baselineState?: string; suppressions?: unknown[] }[]
      }[]
    }
    expect(sarif.runs[0]?.results.map((entry) => entry.baselineState)).toEqual(["new", "unchanged"])
    const noBaseline = buildSarif(buildReport(result, tools)) as {
      runs: { results: { baselineState?: string }[] }[]
    }
    expect(noBaseline.runs[0]?.results.every((entry) => entry.baselineState === undefined)).toBe(true)

    const suppressed = { ...findings[0]!, id: "c".repeat(64), rule: "S1", title: "Suppressed one" }
    const withSuppressed = buildSarif(withState, "1.2.0", [suppressed]) as {
      runs: {
        tool: { driver: { rules: { id: string }[] } }
        results: { ruleId: string; suppressions?: unknown[] }[]
      }[]
    }
    expect(withSuppressed.runs[0]?.tool.driver.rules.map((rule) => rule.id)).toContain("lab.S1")
    expect(withSuppressed.runs[0]?.results.find((entry) => entry.ruleId === "lab.S1")?.suppressions).toEqual([
      { kind: "external", justification: "suppressed by triage policy" },
    ])
    expect(sarif.runs[0]?.results.every((entry) => entry.suppressions === undefined)).toBe(true)
  })

})
