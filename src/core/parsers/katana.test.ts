import { describe, expect, it } from "vitest"

import { parseKatanaJsonl } from "./katana.ts"

// Shape captured from katana 1.9.0 `-jsonl -silent`.
const lines = [
  JSON.stringify({ timestamp: "2026-12-17T12:44:54+08:00", request: { method: "GET", endpoint: "http://127.0.0.1:3000/" } }),
  JSON.stringify({ timestamp: "2026-12-17T12:44:54+08:00", request: { method: "GET", endpoint: "http://127.0.0.1:3000/login" } }),
  JSON.stringify({ timestamp: "2026-12-17T12:44:55+08:00", request: { method: "GET", endpoint: "http://127.0.0.1:3000/" } }),
].join("\n")

describe("parseKatanaJsonl", () => {
  it("counts unique endpoints into one info finding", () => {
    const findings = parseKatanaJsonl(lines)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "endpoint-inventory", severity: "info" })
    expect(findings[0]?.message).toContain("2 unique endpoint")
  })

  it("returns nothing for empty output and rejects a non-JSON line", () => {
    expect(parseKatanaJsonl("")).toEqual([])
    expect(() => parseKatanaJsonl("nope")).toThrow(/not JSON/)
  })
})
