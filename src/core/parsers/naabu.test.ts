import { describe, expect, it } from "vitest"

import { parseNaabuJsonl } from "./naabu.ts"

// Shape captured from naabu 2.8.0 `-json -scan-type c`.
const lines = [
  JSON.stringify({ ip: "127.0.0.1", timestamp: "2026-12-17T05:29:31Z", port: 3000, protocol: "tcp", tls: false }),
  JSON.stringify({ ip: "127.0.0.1", timestamp: "2026-12-17T05:29:31Z", port: 443, protocol: "tcp", tls: true }),
].join("\n")

describe("parseNaabuJsonl", () => {
  it("maps each open port to an info finding", () => {
    const findings = parseNaabuJsonl(lines)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toEqual({ rule: "open-port-3000", severity: "info", message: "127.0.0.1:3000/tcp is open" })
    expect(findings[1]?.message).toContain("(TLS)")
  })

  it("returns nothing for empty output and rejects a non-JSON line", () => {
    expect(parseNaabuJsonl("")).toEqual([])
    expect(() => parseNaabuJsonl("nope")).toThrow(/not JSON/)
  })
})
