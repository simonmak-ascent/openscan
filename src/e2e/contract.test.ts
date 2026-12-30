import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"

import type { ScanReport } from "../core/model/report.ts"
import type { TraceEvent } from "../core/trace.ts"
import {
  checkGolden,
  normalisePdf,
  normaliseReport,
  normaliseRunDir,
  normaliseSarif,
  normaliseTrace,
  pinMachinePaths,
  pinReportForRender,
  traceMultiset,
} from "./contract.ts"

const repo = "/home/someone/checkout"
const base = "/tmp/openscan-run"

function finding(id: string, severity: ScanReport["findings"][number]["severity"], newSinceBaseline?: boolean) {
  return {
    id,
    plugin: "semgrep",
    rule: `rule-${id}`,
    title: `Title ${id}`,
    severity,
    message: `message in ${repo}/src/a.ts`,
    location: { file: "src/a.ts", line: 3 },
    cwe: ["CWE-79"],
    evidence: ["semgrep/stdout.log"],
    corroboration: 2,
    ...(newSinceBaseline === undefined ? {} : { newSinceBaseline }),
  }
}

const report: ScanReport = {
  runId: "20261218T000000Z-abcdef",
  target: { id: "owasp-lab", kind: "path", path: `${repo}/targets/owasp-lab` },
  plugins: [{ plugin: "semgrep", outcome: "findings", exitCode: 0, timedOut: false, truncated: false, durationMs: 1234, findings: 2 }],
  summary: {
    total: 2,
    bySeverity: { critical: 0, high: 1, medium: 1, low: 0, info: 0 },
    byOwasp: { "A03:2025": 1 },
    unmapped: 1,
    changes: { baseline: false, new: 0, known: 0 },
    suppressed: 0,
    outsideDiff: 0,
    headline: "2 findings",
    topActions: [`fix ${repo}/src/a.ts`],
    explanation: "x",
  },
  tools: [
    { id: "node", name: "Node", version: "v24.1.0", versionSource: "binary", capabilities: [] },
    { id: "semgrep", name: "Semgrep", version: "1.90.0", versionSource: "manifest", capabilities: [] },
  ],
  findings: [finding("b".repeat(64), "high", false), finding("a".repeat(64), "medium")],
}

afterAll(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe("normaliseReport", () => {
  it("keeps ids, severities and rules, sorts by id and drops the baseline flag", () => {
    const out = normaliseReport(report, repo) as {
      runId: string
      findings: { id: string; severity: string; rule: string; newSinceBaseline?: boolean; corroboration: number; message: string }[]
      plugins: { durationMs: number }[]
      tools: { id: string; version: string }[]
    }
    expect(out.runId).toBe("<RUN_ID>")
    expect(out.findings.map((f) => f.id)).toEqual(["a".repeat(64), "b".repeat(64)])
    expect(out.findings[1]).toMatchObject({ severity: "high", rule: "rule-" + "b".repeat(64) })
    expect(out.findings[1]?.newSinceBaseline).toBeUndefined()
    expect(out.findings[1]?.corroboration).toBe(2)
    expect(out.findings[0]?.message).toContain("<REPO>")
    expect(out.plugins[0]?.durationMs).toBe(0)
  })

  it("placeholders only binary-sourced tool versions", () => {
    const out = normaliseReport(report, repo) as { tools: { id: string; version: string }[] }
    expect(out.tools.find((t) => t.id === "node")?.version).toBe("<BINARY>")
    expect(out.tools.find((t) => t.id === "semgrep")?.version).toBe("1.90.0")
  })
})

describe("normaliseSarif", () => {
  it("sorts rules and results and placeholders the driver version", () => {
    const out = normaliseSarif(
      {
        runs: [
          {
            tool: { driver: { version: "1.1.0", rules: [{ id: "z" }, { id: "a" }] } },
            results: [{ partialFingerprints: { openscanFingerprint: "b" } }, { partialFingerprints: { openscanFingerprint: "a" } }],
          },
        ],
      },
      repo,
    ) as { runs: { tool: { driver: { version: string; rules: { id: string }[] } }; results: { partialFingerprints: { openscanFingerprint: string } }[] }[] }
    expect(out.runs[0]?.tool.driver.version).toBe("<VERSION>")
    expect(out.runs[0]?.tool.driver.rules.map((r) => r.id)).toEqual(["a", "z"])
    expect(out.runs[0]?.results.map((r) => r.partialFingerprints.openscanFingerprint)).toEqual(["a", "b"])
  })
})

describe("normaliseTrace", () => {
  const events: TraceEvent[] = [
    { seq: 1, at: "2026-12-18T00:00:00.000Z", event: "preflight", plugin: "lab", data: { version: "v24.1.0" } },
    { seq: 2, at: "2026-12-18T00:00:01.000Z", event: "exec", plugin: "lab", data: { durationMs: 12, argv0: "node" } },
    { seq: 3, at: "2026-12-18T00:00:02.000Z", event: "parse", plugin: "lab", data: { findings: 2, error: "none", reason: "ok" } },
    { seq: 4, at: "2026-12-18T00:00:03.000Z", event: "preflight", plugin: "semgrep", data: { version: "1.90.0" } },
  ]

  it("drops time and sequence, keeps the vocabulary, and placeholders only binary versions", () => {
    const out = normaliseTrace(events, new Set(["v24.1.0"]), repo) as { event: string; data: Record<string, unknown> }[]
    expect(out[0]?.data).toEqual({ version: "<BINARY>" })
    expect(out[1]?.data).toEqual({ argv0: "node" })
    expect(out[2]?.data).toMatchObject({ findings: 2, error: "none", reason: "ok" })
    expect(out[3]?.data).toEqual({ version: "1.90.0" })
    expect(JSON.stringify(out)).not.toContain("2026-12-18")
  })

  it("is a sorted multiset", () => {
    const out = traceMultiset(normaliseTrace(events, new Set(), repo))
    expect(out).toEqual([...out].sort())
    expect(out).toHaveLength(events.length)
  })
})

describe("normaliseRunDir", () => {
  it("lists entries with octal modes", () => {
    fs.rmSync(base, { recursive: true, force: true })
    fs.mkdirSync(path.join(base, "work"), { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(base, "trace.jsonl"), "{}\n", { mode: 0o600 })
    const entries = normaliseRunDir(base)
    expect(entries).toContainEqual({ path: "work", mode: "0700" })
    expect(entries).toContainEqual({ path: "trace.jsonl", mode: "0600" })
  })
})

describe("normalisePdf", () => {
  const template = (runId: string, line: string): Uint8Array =>
    Buffer.from(
      `%PDF-1.4\n1 0 obj\n<< /Title (OpenScan ${runId}) >>\nstream\nRun ${runId}\nDate 2026-12-18 ${runId.slice(9, 11)}:${runId.slice(11, 13)} UTC\non ${repo}/targets/owasp-lab\n${line}\nendstream\n%%EOF\n`,
      "latin1",
    )

  it("is stable under same-length replacement and changes with a finding line", () => {
    const a = normalisePdf(template("20261218T000000Z-abcdef", "finding A"), repo)
    const b = normalisePdf(template("20261219T111111Z-123456", "finding A"), repo)
    const c = normalisePdf(template("20261218T000000Z-abcdef", "finding B"), repo)
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })
})

describe("checkGolden", () => {
  it("writes with CONTRACT_UPDATE, passes on a match and reports a mismatch", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-golden-"))
    const problems: string[] = []
    const fail = (message: string): void => {
      problems.push(message)
    }
    try {
      checkGolden("x.json", { a: 1 }, fail, root)
      expect(problems[0]).toMatch(/golden missing/)
      process.env.CONTRACT_UPDATE = "1"
      try {
        checkGolden("x.json", { a: 1 }, fail, root)
      } finally {
        delete process.env.CONTRACT_UPDATE
      }
      checkGolden("x.json", { a: 1 }, fail, root)
      expect(problems).toHaveLength(1)
      checkGolden("x.json", { a: 2 }, fail, root)
      expect(problems[1]).toMatch(/differs from the golden/)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("pinReportForRender", () => {
  it("pins the checkout path and every machine-dependent report field", () => {
    const out = pinReportForRender(
      {
        ...report,
        summary: { ...report.summary, changes: { baseline: true, new: 2, known: 1 } },
        tools: [
          { id: "semgrep", name: "Semgrep", version: "1.2.3", versionSource: "binary", capabilities: ["sast"] },
        ],
        findings: [...report.findings, ...report.findings.map((item) => ({ ...item, newSinceBaseline: true }))],
      },
      repo,
    )
    expect(out.target.path).toBe("<REPO>/targets/owasp-lab")
    expect(out.tools?.[0]?.version).toBe("<BINARY>")
    expect(out.plugins.every((plugin) => plugin.durationMs === 0)).toBe(true)
    expect(out.summary.changes).toEqual({ baseline: false, new: 0, known: 0 })
    expect(out.findings.every((item) => item.newSinceBaseline === undefined)).toBe(true)
    const ids = out.findings.map((item) => item.id)
    expect(ids).toEqual([...ids].sort())
    // The input is untouched.
    expect(report.target.path).toBe(`${repo}/targets/owasp-lab`)
    expect(pinMachinePaths({ path: `${os.tmpdir()}/fixture`, repo }, repo)).toEqual({
      path: "<TMP>/fixture",
      repo: "<REPO>",
    })
  })

  it("strips baselineState from SARIF results so the golden is run-history independent", () => {
    const out = normaliseSarif(
      {
        runs: [
          {
            tool: { driver: { version: "1.2.0", rules: [{ id: "r" }] } },
            results: [
              { partialFingerprints: { openscanFingerprint: "a" }, baselineState: "unchanged" },
              { partialFingerprints: { openscanFingerprint: "b" }, baselineState: "new" },
            ],
          },
        ],
      },
      repo,
    ) as { runs: { results: { baselineState?: string }[] }[] }
    expect(out.runs[0]?.results.every((result) => result.baselineState === undefined)).toBe(true)
  })

})
