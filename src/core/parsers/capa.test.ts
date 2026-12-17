import { describe, expect, it } from "vitest"

import { parseCapaJson } from "./capa.ts"

// Shape captured from capa 10.0.0 `-j /bin/ls -r <rules>` (matches and sample metadata trimmed:
// they carry capture bytes and hashes the parser must never read).
const fixture = JSON.stringify({
  meta: { timestamp: "2026-12-17T15:59:15", version: "10.0.0", argv: ["-j", "/bin/ls", "-r", "rules"], sample: { sha256: "x" } },
  rules: {
    "write file on Linux": { meta: { name: "write file on Linux", namespace: "host-interaction/file-system/write" }, source: "rule source", matches: [["1", ["cap", "ture"]]] },
    "encode data using XOR": { meta: { name: "encode data using XOR", namespace: "data-manipulation/encryption/xor" }, source: "", matches: [] },
  },
})

describe("parseCapaJson", () => {
  it("maps each matched rule to a finding and never copies matches, argv or sample data", () => {
    const findings = parseCapaJson(fixture)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "write file on Linux", severity: "low" })
    expect(findings[1]).toMatchObject({ rule: "encode data using XOR", severity: "medium" })
    const serialized = JSON.stringify(findings)
    expect(serialized).not.toContain("ture")
    expect(serialized).not.toContain("rule source")
    expect(serialized).not.toContain("/bin/ls")
  })

  it("returns nothing for a document with no matched rules", () => {
    expect(parseCapaJson(JSON.stringify({ meta: {}, rules: {} }))).toEqual([])
  })

  it("rejects non-JSON, non-object, missing rules and empty output", () => {
    expect(() => parseCapaJson("nope")).toThrow(/not JSON/)
    expect(() => parseCapaJson("[]")).toThrow(/report object/)
    expect(() => parseCapaJson("{}")).toThrow(/rules/)
    expect(() => parseCapaJson("")).toThrow(/empty/)
  })
})
