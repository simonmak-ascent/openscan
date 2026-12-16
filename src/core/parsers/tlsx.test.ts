import { describe, expect, it } from "vitest"

import { parseTlsx } from "./tlsx.ts"

const fixture = [
  JSON.stringify({ host: "example.test", port: "443", tls_version: "tls13", cipher: "TLS_AES_128_GCM_SHA256", issuer_cn: "R3", expired: false }),
  JSON.stringify({ host: "bad.test", port: 443, tls_version: "tls12", expired: true, self_signed: true, mismatched: true }),
].join("\n")

describe("parseTlsx", () => {
  it("reports certificate problems with their severity and a healthy row as info", () => {
    const findings = parseTlsx(fixture)
    expect(findings.filter((f) => f.severity === "info")).toHaveLength(1)
    expect(findings.map((f) => f.rule)).toEqual(
      expect.arrayContaining(["tlsx-tls", "tlsx-expired", "tlsx-self-signed", "tlsx-mismatched"]),
    )
    expect(findings.find((f) => f.rule === "tlsx-expired")?.severity).toBe("high")
    expect(findings.find((f) => f.rule === "tlsx-self-signed")?.severity).toBe("medium")
    expect(findings[0]?.url).toBe("tls://example.test:443")
  })

  it("reports a weak TLS version with CWE-326", () => {
    const [row] = parseTlsx(`${JSON.stringify({ host: "old.test", tls_version: "tls10" })}\n`)
    expect(row).toMatchObject({ rule: "tlsx-weak-tls", severity: "medium", cwe: ["CWE-326"] })
  })

  it("skips non-JSON lines and rejects a document with none", () => {
    expect(parseTlsx(`${fixture}\nbanner text`)).toHaveLength(4)
    expect(() => parseTlsx("banner only")).toThrow(/no JSON line/)
    expect(parseTlsx("")).toEqual([])
  })
})
