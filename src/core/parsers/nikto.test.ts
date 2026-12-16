import { describe, expect, it } from "vitest"

import { parseNikto } from "./nikto.ts"

describe("parseNikto", () => {
  it("reads an array of entries with ids, messages and URIs", () => {
    const findings = parseNikto(
      JSON.stringify([
        { id: "999957", osvdbid: "0", msg: "The anti-clickjacking X-Frame-Options header is not present.", uri: "/" },
        { id: "000001", msg: "Server leaks inodes via ETags (high)", uri: "/admin" },
      ]),
    )
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "999957", severity: "medium", url: "/" })
    expect(findings[1]).toMatchObject({ severity: "high", url: "/admin" })
  })

  it("reads a host object carrying vulnerabilities", () => {
    const findings = parseNikto(JSON.stringify({ host: "x", vulnerabilities: [{ id: "1", msg: "x", uri: "/a" }] }))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.rule).toBe("1")
  })

  it("throws on non-JSON and a document with no entries", () => {
    expect(() => parseNikto("nope")).toThrow(/not JSON/)
    expect(() => parseNikto("{}")).toThrow(/no vulnerability entries/)
  })
})
