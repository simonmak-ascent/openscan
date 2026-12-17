import { describe, expect, it } from "vitest"

import { parseFloss } from "./floss.ts"

// Shape captured from FLOSS 3.2.0 `-j` (counts trimmed); `string` values are plaintext.
const fixture = JSON.stringify({
  analysis: { enable_decoded_strings: true, functions: [] },
  metadata: { file_path: "/bin/ls", version: "3.2.0" },
  strings: {
    decoded_strings: [{ address: 1, encoding: "ASCII", string: "ghp_SYNTHETICTOKEN0123456789abcdefghijklmn" }],
    language_strings: [],
    language_strings_missed: [],
    stack_strings: [],
    static_strings: [{ address: 2, encoding: "ASCII", string: "one" }, { address: 3, encoding: "ASCII", string: "two" }],
    tight_strings: [{ address: 4, encoding: "ASCII", string: "three" }],
  },
})

describe("parseFloss", () => {
  it("summarises the categories and never copies a string value", () => {
    const findings = parseFloss(fixture)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "extracted-strings", severity: "info" })
    expect(findings[0]?.message).toContain("static 2, decoded 1, tight 1")
    expect(JSON.stringify(findings)).not.toContain("ghp_SYNTHETICTOKEN")
    expect(JSON.stringify(findings)).not.toContain("one")
  })

  it("returns nothing when no string was extracted", () => {
    expect(parseFloss(JSON.stringify({ strings: {} }))).toEqual([])
  })

  it("rejects non-JSON, non-object and a report without strings{}", () => {
    expect(() => parseFloss("nope")).toThrow(/not JSON/)
    expect(() => parseFloss("[]")).toThrow(/report object/)
    expect(() => parseFloss("{}")).toThrow(/strings/)
    expect(() => parseFloss("")).toThrow(/empty/)
  })
})
