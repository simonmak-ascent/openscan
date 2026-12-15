import { describe, expect, it } from "vitest"

import { parseTrivy } from "./trivy.ts"

const fixture = JSON.stringify({
  Results: [
    {
      Target: "pnpm-lock.yaml",
      Vulnerabilities: [
        {
          VulnerabilityID: "CVE-2024-0001",
          PkgName: "left-pad",
          InstalledVersion: "1.0.0",
          FixedVersion: "1.0.1",
          Severity: "HIGH",
          Title: "Prototype pollution",
          CweIDs: ["CWE-1321"],
        },
      ],
      Misconfigurations: [
        { ID: "AVD-AWS-0001", Title: "S3 public", Severity: "CRITICAL", CauseMetadata: { StartLine: 7 } },
      ],
      Secrets: [{ RuleID: "aws-access-token", Title: "AWS key", Severity: "HIGH", StartLine: 9, Match: "AKIAXXXX" }],
    },
  ],
})

describe("parseTrivy", () => {
  it("normalises vulnerabilities, misconfigurations and secrets into one list", () => {
    const findings = parseTrivy(fixture)
    expect(findings).toHaveLength(3)
    expect(findings[0]).toMatchObject({ rule: "CVE-2024-0001", severity: "high", file: "pnpm-lock.yaml", cwe: ["CWE-1321"] })
    expect(findings[0]?.message).toContain("fix in 1.0.1")
    expect(findings[1]).toMatchObject({ rule: "AVD-AWS-0001", severity: "critical", line: 7 })
    expect(findings[2]?.severity).toBe("high")
  })

  it("never copies the matched secret into a finding", () => {
    expect(JSON.stringify(parseTrivy(fixture))).not.toContain("AKIAXXXX")
  })

  it("rejects non-JSON and a document without Results", () => {
    expect(() => parseTrivy("nope")).toThrow(/not JSON/)
    expect(() => parseTrivy("{}")).toThrow(/Results/)
  })
})
