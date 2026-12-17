import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parsePipAudit } from "./pip-audit.ts"

// Shape captured from pip-audit 2.10.1 `-f json`: no severity field; fix_versions drive fixable.
const fixture = JSON.stringify({
  dependencies: [
    {
      name: "requests",
      version: "2.19.0",
      vulns: [
        {
          id: "PYSEC-2018-28",
          fix_versions: ["2.20.0"],
          aliases: ["GHSA-x84v-xcm2-53pg", "CVE-2018-18074"],
          description: "Sends an HTTP Authorization header to an http URI on redirect.",
        },
      ],
    },
    { name: "clean", version: "1.0.0", vulns: [] },
  ],
})

describe("parsePipAudit", () => {
  it("maps advisories to high findings with fixable/remediation", () => {
    const findings = parseOutput("pip-audit-json", fixture, { plugin: "pip-audit", evidence: [] })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      rule: "PYSEC-2018-28",
      severity: "high",
      fixable: true,
      remediation: "upgrade to 2.20.0",
    })
    expect(findings[0]?.message).toContain("requests 2.19.0")
  })

  it("rejects non-JSON and a report without dependencies", () => {
    expect(() => parsePipAudit("nope")).toThrow(/not JSON/)
    expect(() => parsePipAudit("{}")).toThrow(/dependencies/)
  })
})
