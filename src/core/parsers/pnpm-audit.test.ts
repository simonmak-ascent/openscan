import { describe, expect, it } from "vitest"

import { parsePnpmAudit } from "./pnpm-audit.ts"

describe("parsePnpmAudit", () => {
  it("parses the npm v6-style advisories map", () => {
    const findings = parsePnpmAudit(
      JSON.stringify({
        advisories: {
          1001: {
            module_name: "lodash",
            severity: "moderate",
            title: "Prototype pollution",
            url: "https://example.test/advisory",
            cwe: ["CWE-1321"],
            patched_versions: ">=4.17.21",
          },
        },
      }),
    )
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ severity: "medium", cwe: ["CWE-1321"], url: "https://example.test/advisory" })
    expect(findings[0]?.message).toContain("patched: >=4.17.21")
  })

  it("parses the newer vulnerabilities map", () => {
    const findings = parsePnpmAudit(
      JSON.stringify({
        vulnerabilities: {
          vite: { name: "vite", severity: "high", via: [{ title: "fs bypass", url: "https://x.test" }], fixAvailable: false },
        },
      }),
    )
    expect(findings[0]).toMatchObject({ rule: "vite", severity: "high", title: "fs bypass" })
    expect(findings[0]?.message).toContain("no fix available")
  })

  it("rejects non-JSON and an unknown document", () => {
    expect(() => parsePnpmAudit("nope")).toThrow(/not JSON/)
    expect(() => parsePnpmAudit("{}")).toThrow(/advisories/)
  })
})
