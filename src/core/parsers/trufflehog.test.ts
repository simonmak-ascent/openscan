import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseTrufflehog } from "./trufflehog.ts"

const secret = "ghp_REALLOOKINGSECRETVALUE1234567890"
const fixture = [
  JSON.stringify({
    DetectorName: "Github",
    Verified: true,
    Raw: secret,
    RawV2: secret,
    Redacted: "ghp_***",
    SourceMetadata: { Data: { Filesystem: { file: "config.ts", line: 7 } } },
  }),
  JSON.stringify({ DetectorName: "AWS", Verified: false, Raw: "AKIAEXAMPLE123456789" }),
].join("\n")

describe("parseTrufflehog", () => {
  it("parses JSONL with verified → critical, unverified → high and the location", () => {
    const findings = parseOutput("trufflehog-jsonl", fixture, { plugin: "trufflehog", evidence: [] })
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({
      rule: "Github",
      severity: "critical",
      file: "config.ts",
      line: 7,
    })
    expect(findings[1]).toMatchObject({ rule: "AWS", severity: "high" })
  })

  it("never copies Raw or RawV2 into any finding field", () => {
    const findings = parseTrufflehog(fixture)
    const text = JSON.stringify(findings)
    expect(text).not.toContain(secret)
    expect(text).not.toContain("AKIAEXAMPLE123456789")
    expect(text).not.toContain("ghp_***")
  })

  it("returns nothing for empty output and rejects a malformed line", () => {
    expect(parseTrufflehog("")).toEqual([])
    expect(() => parseTrufflehog("{oops")).toThrow(/not JSON/)
  })
})
