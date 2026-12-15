import { describe, expect, it } from "vitest"

import { parseNucleiJsonl } from "./nuclei.ts"

describe("parseNucleiJsonl", () => {
  it("maps each JSONL match to a finding with its severity and URL", () => {
    const text = [
      JSON.stringify({ "template-id": "xss-reflected", info: { name: "Reflected XSS", severity: "medium" }, "matched-at": "http://127.0.0.1:3000/?q=1" }),
      JSON.stringify({ "template-id": "tech-detect", info: { name: "Tech", severity: "info", description: "detected" } }),
    ].join("\n")
    const findings = parseNucleiJsonl(text)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "xss-reflected", severity: "medium", url: "http://127.0.0.1:3000/?q=1" })
    expect(findings[1]?.severity).toBe("info")
  })

  it("returns nothing for empty output and rejects a malformed line", () => {
    expect(parseNucleiJsonl("")).toEqual([])
    expect(() => parseNucleiJsonl("{oops")).toThrow(/not JSON/)
  })
})
