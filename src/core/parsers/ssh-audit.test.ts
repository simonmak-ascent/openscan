import { describe, expect, it } from "vitest"

import { parseSshAudit } from "./ssh-audit.ts"

const fixture = JSON.stringify({
  target: "example.test:22",
  banner: { raw: "SSH-2.0-OpenSSH_9.2", software: "OpenSSH_9.2" },
  recommendations: {
    critical: { del: { enc: ["3des-cbc"], kex: ["diffie-hellman-group1-sha1"] } },
    warning: { del: { mac: ["hmac-md5"] } },
    info: { add: { key: ["ssh-ed25519"] } },
  },
})

describe("parseSshAudit", () => {
  it("maps recommendation levels to severity with category-action rules", () => {
    const findings = parseSshAudit(fixture)
    expect(findings).toHaveLength(4)
    expect(findings[0]).toMatchObject({ rule: "enc-del", severity: "high" })
    expect(findings[0]?.message).toContain("3des-cbc")
    expect(findings[0]?.url).toBe("ssh://example.test:22")
    expect(findings.find((f) => f.rule === "mac-del")?.severity).toBe("medium")
    expect(findings.find((f) => f.rule === "key-add")?.severity).toBe("info")
  })

  it("throws on non-JSON", () => {
    expect(() => parseSshAudit("nope")).toThrow(/not JSON/)
  })
})
