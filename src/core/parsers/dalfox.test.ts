import { describe, expect, it } from "vitest"

import { parseDalfox } from "./dalfox.ts"

const finding = {
  type: "V",
  severity: "High",
  message: "Reflected XSS",
  param: "q",
  evidence: "<script>alert(1)</script>",
  url: "https://x.test/search?q=1",
  cwe: "CWE-79",
}

describe("parseDalfox", () => {
  it("reads the findings envelope and maps its severity", () => {
    const findings = parseDalfox(JSON.stringify({ findings: [finding], meta: {} }))
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      rule: "dalfox-V",
      severity: "high",
      url: "https://x.test/search?q=1",
      cwe: ["CWE-79"],
    })
    expect(findings[0]?.message).toContain("parameter q")
  })

  it("reads a bare array and defaults to medium", () => {
    expect(parseDalfox(JSON.stringify([{ type: "V", message: "x" }]))[0]?.severity).toBe("medium")
  })

  it("reads JSONL", () => {
    expect(parseDalfox(`${JSON.stringify(finding)}\n${JSON.stringify(finding)}`)).toHaveLength(2)
  })

  it("truncates the payload excerpt to 200 chars", () => {
    const [row] = parseDalfox(JSON.stringify([{ type: "V", evidence: "x".repeat(500) }]))
    expect(row?.message.length).toBeLessThanOrEqual(200 + 40)
  })

  it("throws on a non-JSON document", () => {
    expect(() => parseDalfox("nope")).toThrow()
  })
})
