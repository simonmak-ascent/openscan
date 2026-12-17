import { describe, expect, it } from "vitest"

import { parseCheckdmarc } from "./checkdmarc.ts"

// Shape captured from checkdmarc 6.0.4 `-f json example.com` (fields shortened).
const valid = JSON.stringify({
  domain: "example.com",
  dnssec: true,
  spf: { valid: true, record: "v=spf1 -all", warnings: [] },
  dmarc: { valid: true, record: "v=DMARC1; p=reject;" },
})

describe("parseCheckdmarc", () => {
  it("returns nothing for valid SPF and DMARC", () => {
    expect(parseCheckdmarc(valid)).toEqual([])
  })

  it("reports a missing record and an invalid record", () => {
    const missing = parseCheckdmarc(
      JSON.stringify({
        domain: "a.test",
        spf: { valid: true, record: "v=spf1 -all" },
        dmarc: { valid: false, record: null, error: "A DMARC record does not exist for this domain" },
      }),
    )
    expect(missing[0]).toMatchObject({ rule: "missing-dmarc", severity: "medium" })
    expect(missing[0]?.message).toContain("does not exist")
    const invalid = parseCheckdmarc(
      JSON.stringify({ domain: "b.test", spf: { valid: false, record: "v=spf1 ?all", warnings: ["no mechanism"] }, dmarc: { valid: false, record: "v=DMARC1; p=none" } }),
    )
    expect(invalid.map((f) => f.rule)).toEqual(["invalid-spf", "invalid-dmarc"])
    expect(invalid[0]?.message).toContain("no mechanism")
  })

  it("rejects non-JSON and non-object input", () => {
    expect(() => parseCheckdmarc("nope")).toThrow(/not JSON/)
    expect(() => parseCheckdmarc("[]")).toThrow(/report object/)
    expect(() => parseCheckdmarc("")).toThrow(/empty/)
  })
})
