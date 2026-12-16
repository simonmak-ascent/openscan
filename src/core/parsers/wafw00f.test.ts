import { describe, expect, it } from "vitest"

import { parseWafw00f } from "./wafw00f.ts"

describe("parseWafw00f", () => {
  it("reports a detected WAF as info with its name and manufacturer", () => {
    const findings = parseWafw00f(
      JSON.stringify([
        { url: "https://x.test", detected: true, firewall: "Cloudflare", manufacturer: "Cloudflare Inc." },
      ]),
    )
    expect(findings[0]).toMatchObject({ rule: "wafw00f-detected", severity: "info", url: "https://x.test" })
    expect(findings[0]?.message).toContain("Cloudflare")
    expect(findings[0]?.message).toContain("Cloudflare Inc.")
  })

  it("reports the absence of a WAF as low", () => {
    const findings = parseWafw00f(JSON.stringify([{ url: "https://x.test", detected: false }]))
    expect(findings[0]).toMatchObject({ rule: "wafw00f-none", severity: "low" })
  })

  it("throws on a non-array document", () => {
    expect(() => parseWafw00f("{}")).toThrow(/array/)
    expect(() => parseWafw00f("nope")).toThrow(/not JSON/)
  })
})
