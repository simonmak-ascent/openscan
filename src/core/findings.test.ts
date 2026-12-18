import * as findingModel from "./model/finding.ts"
import * as normalizeModel from "./model/normalize.ts"
import * as findingsModule from "./findings.ts"
import { describe, expect, it } from "vitest"

import type { RawFinding } from "./plugin.ts"
import {
  dedupeFindings,
  fingerprint,
  maxSeverity,
  normaliseFinding,
  severityFromCvss,
  severityFromGitleaks,
  severityFromLab,
  severityFromNuclei,
  severityFromPnpmAudit,
  severityFromSemgrep,
  severityFromTrivy,
} from "./findings.ts"

function raw(overrides: Partial<RawFinding> = {}): RawFinding {
  return {
    rule: "demo-rule",
    severity: "high",
    message: "demo message",
    file: "src/a.ts",
    line: 10,
    ...overrides,
  }
}

describe("the severity table", () => {
  it("pins every documented row", () => {
    expect([severityFromSemgrep("ERROR"), severityFromSemgrep("WARNING"), severityFromSemgrep("INFO"), severityFromSemgrep("INVENTORY")]).toEqual(["high", "medium", "low", "info"])
    expect([severityFromGitleaks(true), severityFromGitleaks(false)]).toEqual(["critical", "high"])
    expect(["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"].map(severityFromTrivy)).toEqual(["critical", "high", "medium", "low", "info"])
    expect([severityFromCvss(9.0), severityFromCvss(7.0), severityFromCvss(4.0), severityFromCvss(0.1), severityFromCvss(undefined)]).toEqual(["critical", "high", "medium", "low", "info"])
    expect(["critical", "high", "moderate", "low", "info"].map(severityFromPnpmAudit)).toEqual(["critical", "high", "medium", "low", "info"])
    expect(["critical", "high", "medium", "low", "info", "weird"].map(severityFromNuclei)).toEqual(["critical", "high", "medium", "low", "info", "info"])
    expect([severityFromLab(true), severityFromLab(false)]).toEqual(["high", "info"])
  })

  it("orders severities highest first", () => {
    expect(maxSeverity("low", "critical")).toBe("critical")
    expect(maxSeverity("medium", "medium")).toBe("medium")
    expect(maxSeverity("info", "low")).toBe("low")
  })
})

describe("fingerprint", () => {
  it("is stable for the same location and changes with it", () => {
    const a = fingerprint(raw(), "demo")
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(fingerprint(raw(), "demo")).toBe(a)
    expect(fingerprint(raw({ line: 11 }), "demo")).not.toBe(a)
    expect(fingerprint(raw(), "other-plugin")).not.toBe(a)
  })

  it("prefers the plugin's own fingerprint", () => {
    expect(fingerprint(raw({ fingerprint: "plugin-supplied" }), "demo")).toBe("plugin-supplied")
  })
})

describe("normaliseFinding", () => {
  it("maps CWE to OWASP with the 2025 suffix and keeps an override", () => {
    expect(normaliseFinding(raw({ cwe: ["CWE-89"] }), "demo").owasp).toBe("A05:2025")
    expect(normaliseFinding(raw({ cwe: ["CWE-89"], owasp: "LLM01" }), "demo").owasp).toBe(
      "LLM01:2025",
    )
    expect(normaliseFinding(raw({ cwe: ["CWE-89"], owasp: "A05:2025" }), "demo").owasp).toBe(
      "A05:2025",
    )
    expect(normaliseFinding(raw({ cwe: ["CWE-89"], owasp: "LLM01:2025" }), "demo").owasp).toBe(
      "LLM01:2025",
    )
    expect(normaliseFinding(raw(), "demo").owasp).toBeUndefined()
  })

  it("carries location, evidence and title fields", () => {
    const finding = normaliseFinding(
      raw({ title: "Nice title", column: 3, url: "http://127.0.0.1/x", evidence: "raw/out.json" }),
      "demo",
    )
    expect(finding.title).toBe("Nice title")
    expect(finding.location).toEqual({
      file: "src/a.ts",
      line: 10,
      column: 3,
      url: "http://127.0.0.1/x",
    })
    expect(finding.evidence).toEqual(["raw/out.json"])
    expect(finding.cwe).toEqual([])
  })
})

describe("dedupeFindings", () => {
  it("merges equal fingerprints: highest severity, unioned cwe/evidence, first message", () => {
    const first = normaliseFinding(
      raw({ severity: "medium", cwe: ["CWE-89"], evidence: "a.json", message: "first" }),
      "demo",
    )
    const second = normaliseFinding(
      raw({ severity: "high", cwe: ["CWE-79"], evidence: "b.json", message: "second" }),
      "demo",
    )
    const merged = dedupeFindings([first, second])
    expect(merged).toHaveLength(1)
    expect(merged[0]?.severity).toBe("high")
    expect(merged[0]?.cwe).toEqual(["CWE-89", "CWE-79"])
    expect(merged[0]?.evidence).toEqual(["a.json", "b.json"])
    expect(merged[0]?.message).toBe("first")
  })

  it("carries code flows through normalisation and a merge, and keeps them out of the fingerprint", () => {
    const flow = [{ message: "taint", locations: [{ file: "src/a.ts", line: 3 }] }]
    const plain = normaliseFinding(raw(), "demo")
    const flowed = normaliseFinding(raw({ codeFlows: flow }), "demo")
    expect(flowed.codeFlows).toEqual(flow)
    expect(flowed.id).toBe(plain.id)
    expect(dedupeFindings([plain, flowed])[0]?.codeFlows).toEqual(flow)
  })

  it("collapses the lab's two A01 findings into one", () => {
    const one = normaliseFinding(raw({ rule: "A01", title: "A01" }), "lab")
    const two = normaliseFinding(raw({ rule: "A01", title: "A01" }), "lab")
    const other = normaliseFinding(raw({ rule: "A02", title: "A02" }), "lab")
    expect(dedupeFindings([one, two, other]).map((finding) => finding.rule)).toEqual(["A01", "A02"])
  })

  it("keeps distinct findings in insertion order", () => {
    const a = normaliseFinding(raw({ line: 1 }), "demo")
    const b = normaliseFinding(raw({ line: 2 }), "demo")
    expect(dedupeFindings([b, a]).map((finding) => finding.location.line)).toEqual([2, 1])
  })
})

describe("relevance keys", () => {
  it("preserves remediation, confidence and fixable, with corroboration 1", () => {
    const finding = normaliseFinding(
      raw({ remediation: "upgrade the package", confidence: 0.9, fixable: true }),
      "demo",
    )
    expect(finding).toMatchObject({
      remediation: "upgrade the package",
      confidence: 0.9,
      fixable: true,
      corroboration: 1,
    })
  })

  it("marks new-vs-baseline from a fingerprint set", () => {
    const id = fingerprint(raw(), "demo")
    expect(normaliseFinding(raw(), "demo", { baseline: new Set([id]) }).newSinceBaseline).toBe(false)
    expect(normaliseFinding(raw(), "demo", { baseline: new Set() }).newSinceBaseline).toBe(true)
    expect(normaliseFinding(raw(), "demo").newSinceBaseline).toBeUndefined()
  })

  it("tags ASVS ids from CWE via the derived crosswalk and unions a raw override", () => {
    const fromCwe = normaliseFinding(raw({ cwe: ["CWE-89"] }), "demo")
    expect(fromCwe.asvs).toEqual(["v5.0.0-1.2.4"])
    const withOverride = normaliseFinding(
      raw({ cwe: ["CWE-89"], asvs: ["v5.0.0-1.1.1"] }),
      "demo",
    )
    expect(withOverride.asvs).toEqual(["v5.0.0-1.1.1", "v5.0.0-1.2.4"])
    expect(normaliseFinding(raw({}), "demo").asvs).toBeUndefined()
    const first = normaliseFinding(raw({ cwe: ["CWE-89"] }), "demo")
    const second = normaliseFinding(raw({ cwe: ["CWE-79"] }), "demo")
    expect(dedupeFindings([first, second])[0]?.asvs).toEqual(["v5.0.0-1.2.4", "v5.0.0-3.2.3"])
  })

  it("sums corroboration and keeps the strongest metadata on dedupe", () => {
    const first = normaliseFinding(raw({ confidence: 0.2 }), "demo")
    const second = normaliseFinding(
      raw({ remediation: "fix it", confidence: 0.8, fixable: true }),
      "demo",
    )
    const [merged] = dedupeFindings([first, second])
    expect(merged).toMatchObject({
      corroboration: 2,
      confidence: 0.8,
      remediation: "fix it",
      fixable: true,
    })
  })
})

describe("the model modules are the definition sites", () => {
  it("re-exports the same objects", () => {
    expect(findingModel.SEVERITIES).toEqual(["critical", "high", "medium", "low", "info"])
    expect(findingsModule.SEVERITIES).toBe(findingModel.SEVERITIES)
    expect(findingsModule.normaliseFindings).toBe(normalizeModel.normaliseFindings)
  })
})
