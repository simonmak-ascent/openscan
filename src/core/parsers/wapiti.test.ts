import { describe, expect, it } from "vitest"

import { parseWapiti } from "./wapiti.ts"

const fixture = JSON.stringify({
  vulnerabilities: {
    "SQL Injection": [
      { level: 3, parameter: "id", method: "GET", path: "http://127.0.0.1:8000/x?id=1", info: "SQL injection via id", payload: "' OR 1=1" },
    ],
    "Cross Site Scripting": [{ level: 2, parameter: "q", path: "http://127.0.0.1:8000/s?q=1" }],
    "Open Redirect": [{ level: 1, path: "http://127.0.0.1:8000/r" }],
  },
})

describe("parseWapiti", () => {
  it("maps modules to CWE and levels to severity", () => {
    const findings = parseWapiti(fixture)
    expect(findings).toHaveLength(3)
    expect(findings[0]).toMatchObject({ rule: "SQL Injection", severity: "high", cwe: ["CWE-89"], url: "http://127.0.0.1:8000/x?id=1" })
    expect(findings[0]?.message).toContain("parameter id")
    expect(findings[1]).toMatchObject({ severity: "medium", cwe: ["CWE-79"] })
    expect(findings[2]).toMatchObject({ severity: "low", cwe: ["CWE-601"] })
  })

  it("throws on non-JSON and a document without vulnerabilities", () => {
    expect(() => parseWapiti("nope")).toThrow(/not JSON/)
    expect(() => parseWapiti("{}")).toThrow(/vulnerabilities/)
  })
})
