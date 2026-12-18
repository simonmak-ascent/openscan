import { describe, expect, it } from "vitest"

import type { Finding } from "../findings.ts"
import type { TraceEvent } from "../trace.ts"
import type { ToolInfo } from "../tools.ts"
import { prioritySignals } from "../relevance.ts"
import type { Overview } from "./overview.ts"
import type { ScanReport } from "./json.ts"
import {
  COLUMNS,
  buildPdfPages,
  collectNotChecked,
  escapePdfText,
  renderPdf,
  runDate,
  wrapText,
} from "./pdf.ts"

function finding(overrides: Partial<Finding>): Finding {
  return {
    id: "a".repeat(64),
    plugin: "demo",
    rule: "r",
    title: "Demo",
    severity: "high",
    message: "m",
    location: {},
    cwe: [],
    evidence: [],
    corroboration: 1,
    ...overrides,
  }
}

const tools: ToolInfo[] = [
  {
    id: "semgrep",
    name: "Semgrep",
    version: "1.185.0",
    versionSource: "binary",
    homepage: "https://semgrep.dev",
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

const findings: Finding[] = [
  finding({ title: "SQL (injection) \\ demo", plugin: "semgrep", owasp: "A05:2025", cwe: ["CWE-89"] }),
  finding({ title: "Prototype pollution", plugin: "lab", severity: "medium", owasp: "A08:2025" }),
]

const report: ScanReport = {
  runId: "20261215T015732Z-83440e",
  target: { id: "owasp-lab", kind: "path", path: "/repo/targets/owasp-lab" },
  plugins: [],
  summary: {
    total: 2,
    bySeverity: { critical: 0, high: 1, medium: 1, low: 0, info: 0 },
    byOwasp: { "A05:2025": 1, "A08:2025": 1 },
    unmapped: 0,
    changes: { baseline: true, new: 1, known: 1 },
    headline: "2 finding(s)",
    topActions: ["Upgrade the package."],
    explanation: "Severity says how bad a finding is if someone exploits it.",
  },
  findings,
}

const overview: Overview = {
  runId: report.runId,
  headline: "2 finding(s): 0 critical, 1 high, 1 medium, 0 low, 0 info.",
  counts: { critical: 0, high: 1, medium: 1, low: 0, info: 0, unmapped: 0 },
  topActions: ["Upgrade the package."],
  tools,
  explanation: "Severity says how bad a finding is if someone exploits it.",
  changes: { baseline: true, new: 1, known: 1 },
}

const trace: TraceEvent[] = [
  { seq: 1, at: "2026-12-15T01:57:32.000Z", event: "run-start", plugin: null, data: {} },
  {
    seq: 2,
    at: "2026-12-15T01:57:33.000Z",
    event: "plugin-unavailable",
    plugin: "nuclei",
    data: { hint: "go install nuclei" },
  },
]

describe("the PDF writer", () => {
  it("writes a complete PDF 1.4 file: header, xref, trailer, EOF", () => {
    const bytes = Buffer.from(renderPdf({ report, overview, tools, trace })).toString("latin1")
    expect(bytes.startsWith("%PDF-1.4")).toBe(true)
    expect(bytes.includes("%%EOF")).toBe(true)
    const offset = Number(/startxref\n(\d+)/.exec(bytes)?.[1])
    expect(bytes.slice(offset).startsWith("xref")).toBe(true)
    expect(bytes).toContain("/Root 1 0 R")
  })

  it("has 4 + findings pages for the fixture (cover, summary, OWASP, tool inventory, one per finding)", () => {
    const bytes = Buffer.from(renderPdf({ report, overview, tools, trace })).toString("latin1")
    const pages = bytes.match(/\/Type \/Page(?!s)/g) ?? []
    expect(pages).toHaveLength(4 + findings.length)
  })

  it("puts every finding title in the uncompressed content stream", () => {
    const bytes = Buffer.from(renderPdf({ report, overview, tools, trace })).toString("latin1")
    for (const item of findings) expect(bytes).toContain(escapePdfText(item.title))
  })

  it("is deterministic: the same input renders byte-identical output", () => {
    const first = renderPdf({ report, overview, tools, trace })
    const second = renderPdf({ report, overview, tools, trace })
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true)
    const text = Buffer.from(first).toString("latin1")
    expect(text).not.toMatch(/CreationDate|ModDate/)
  })

  it("escapes metacharacters", () => {
    expect(escapePdfText("a (b) \\ c")).toBe("a \\(b\\) \\\\ c")
    expect(escapePdfText("naïve")).toBe("na\\357ve")
    expect(escapePdfText("→")).toBe("?")
  })

  it("links the tool homepage as a URI annotation", () => {
    const bytes = Buffer.from(renderPdf({ report, overview, tools, trace })).toString("latin1")
    expect(bytes).toContain("/Subtype /Link")
    expect(bytes).toContain("/URI (https://semgrep.dev)")
  })

  it("states what changed since the last run, or that there is no baseline", () => {
    const bytes = Buffer.from(renderPdf({ report, overview, tools, trace })).toString("latin1")
    expect(bytes).toContain("Changes since the last run")
    expect(bytes).toContain("1 new")
    expect(bytes).toContain("1 known")
    const first = {
      ...report,
      summary: { ...report.summary, changes: { baseline: false, new: 0, known: 0 } },
    }
    const noBaseline = Buffer.from(renderPdf({ report: first, overview, tools, trace })).toString("latin1")
    expect(noBaseline).toContain("No baseline comparison available for this target.")
  })

  it("states the priority signals a finding carries", () => {
    const ranked = finding({
      title: "Ranked",
      corroboration: 2,
      confidence: 0.9000000000000001,
      fixable: true,
      newSinceBaseline: true,
    })
    expect(prioritySignals(ranked)).toBe("confidence 0.9 · merged from 2 findings · fix available")
    expect(prioritySignals(finding({}))).toBeUndefined()
    const bytes = Buffer.from(
      renderPdf({ report: { ...report, findings: [ranked] }, overview, tools, trace }),
    ).toString("latin1")
    expect(bytes).toContain("Priority signals:")
    expect(bytes).toContain("merged from 2 findings")
  })

  it("keeps the fixture page list countable", () => {
    expect(buildPdfPages({ report, overview, tools, trace })).toHaveLength(4 + findings.length)
  })

  it("adds one ASVS coverage page only when asvsCoverage is present", () => {
    const withCoverage = {
      ...report,
      asvsCoverage: {
        standard: "OWASP ASVS 5.0.0" as const,
        derivedMapping: true,
        semantics: "reported = mapped finding; not-covered = manual verification required.",
        requirements: [],
        chapters: [
          {
            chapterId: "V1",
            chapterName: "Encoding and Sanitization",
            l1: { reported: 1, checkedNoFinding: 0, notCovered: 2 },
            l2: { reported: 0, checkedNoFinding: 1, notCovered: 3 },
          },
        ],
      },
    }
    const pages = buildPdfPages({ report: withCoverage, overview, tools, trace })
    expect(pages).toHaveLength(5 + findings.length)
    const bytes = Buffer.from(
      renderPdf({ report: withCoverage, overview, tools, trace }),
    ).toString("latin1")
    expect(bytes).toContain("OWASP ASVS 5.0 Level 1/2 coverage")
    expect(bytes.toLowerCase()).not.toContain("compliant")
  })
})

describe("wrapping and layout helpers", () => {
  it("wraps to 92 columns and hard-splits an over-long word", () => {
    const words = wrapText("word ".repeat(30).trim())
    expect(words.every((line) => line.length <= COLUMNS)).toBe(true)
    const split = wrapText("x".repeat(COLUMNS * 2 + 5))
    expect(split).toHaveLength(3)
    expect(split.every((line) => line.length <= COLUMNS)).toBe(true)
  })

  it("takes the date from the run id, never the clock", () => {
    expect(runDate("20261215T015732Z-83440e")).toBe("2026-12-15 01:57 UTC")
    expect(runDate("not-a-run")).toBe("unknown date")
  })

  it("collects what was not checked from the trace, deterministically", () => {
    expect(collectNotChecked(trace)).toEqual(["nuclei: tool unavailable (go install nuclei)"])
    expect(collectNotChecked([])).toEqual([])
    const limits: TraceEvent[] = [
      { seq: 1, at: "t", event: "exec", plugin: "trivy", data: { timedOut: true, truncated: true } },
      { seq: 2, at: "t", event: "parse", plugin: "trivy", data: { limit: "depth-cap" } },
    ]
    expect(collectNotChecked(limits)).toEqual([
      "trivy: output truncated",
      "trivy: parse limit depth-cap",
      "trivy: timed out",
    ])
    const skipped: TraceEvent[] = [
      { seq: 1, at: "t", event: "preflight", plugin: "nuclei", data: { state: "skipped", reason: "DAST requires --allow-active" } },
    ]
    expect(collectNotChecked(skipped)).toEqual(["nuclei: skipped (DAST requires --allow-active)"])
  })
})
