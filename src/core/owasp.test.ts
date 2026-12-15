import { describe, expect, it } from "vitest"
import { OWASP_2025, isOwaspId, mapOwasp, owaspForCwe, owaspName } from "./owasp.ts"

describe("OWASP Top 10:2025 catalogue", () => {
  it("names eleven ids (A01–A10 plus LLM01)", () => {
    expect(Object.keys(OWASP_2025)).toHaveLength(11)
    expect(isOwaspId("A01")).toBe(true)
    expect(isOwaspId("LLM01")).toBe(true)
    expect(isOwaspId("A99")).toBe(false)
    expect(isOwaspId("toString")).toBe(false)
    expect(isOwaspId("__proto__")).toBe(false)
    expect(mapOwasp(["CWE-89"], "constructor")).toBeUndefined()
    expect(owaspName("A05")).toBe("Injection")
  })

  it("maps a CWE id to its category", () => {
    expect(owaspForCwe("CWE-89")).toBe("A05")
    expect(owaspForCwe("CWE-79")).toBe("A05")
    expect(owaspForCwe("CWE-798")).toBe("A02")
    expect(owaspForCwe("CWE-99999")).toBeUndefined()
    expect(owaspForCwe("not-a-cwe")).toBeUndefined()
  })

  it("prefers the first matching CWE and honours a valid override", () => {
    expect(mapOwasp(["CWE-89", "CWE-79"])).toBe("A05")
    expect(mapOwasp(["CWE-89"], "LLM01")).toBe("LLM01")
    expect(mapOwasp(["CWE-89"], "BOGUS")).toBeUndefined()
    expect(mapOwasp([])).toBeUndefined()
  })
})
