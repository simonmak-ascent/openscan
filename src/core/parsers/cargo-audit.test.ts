import { describe, expect, it } from "vitest"

import { parseCargoAudit } from "./cargo-audit.ts"
import { parseOutput } from "./index.ts"

// Shape captured from cargo-audit 0.23.0 `--file <Cargo.lock> --json -q` on a lock pinning
// time 0.1.44 (RUSTSEC-2020-0071); the description is shortened here.
const fixture = JSON.stringify({
  database: { "advisory-count": 1654 },
  lockfile: { "dependency-count": 1 },
  vulnerabilities: {
    found: true,
    count: 1,
    list: [
      {
        advisory: {
          id: "RUSTSEC-2020-0071",
          package: "time",
          title: "Potential segfault in the time crate",
          description: "The affected functions set environment variables without synchronization.",
          url: "https://rustsec.org/advisories/RUSTSEC-2020-0071",
          cvss: null,
        },
        versions: { patched: [">=0.2.23", ">=0.1.45"] },
        package: { name: "time", version: "0.1.44" },
      },
    ],
  },
  warnings: { unmaintained: [{ advisory: { id: "RUSTSEC-2021-0001" } }] },
})

describe("parseCargoAudit", () => {
  it("maps advisory list entries with patch remediation", () => {
    const findings = parseOutput("cargo-audit-json", fixture, { plugin: "cargo-audit", evidence: [] })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      rule: "RUSTSEC-2020-0071",
      title: "Potential segfault in the time crate",
      severity: "high",
      fixable: true,
    })
    expect(findings[0]?.message).toContain("time 0.1.44")
    expect(findings[0]?.remediation).toContain(">=0.2.23")
  })

  it("returns no findings for a clean report and raises a cvss advisory to critical", () => {
    expect(
      parseCargoAudit(JSON.stringify({ vulnerabilities: { found: false, count: 0, list: [] } })),
    ).toEqual([])
    const withCvss = JSON.parse(fixture) as { vulnerabilities: { list: { advisory: { cvss: string | null } }[] } }
    withCvss.vulnerabilities.list[0]!.advisory.cvss = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"
    expect(parseCargoAudit(JSON.stringify(withCvss))[0]?.severity).toBe("critical")
  })

  it("rejects non-JSON, non-object and a report without vulnerabilities", () => {
    expect(() => parseCargoAudit("nope")).toThrow(/not JSON/)
    expect(() => parseCargoAudit("[]")).toThrow(/report object/)
    expect(() => parseCargoAudit("{}")).toThrow(/vulnerabilities/)
    expect(() => parseCargoAudit("")).toThrow(/empty/)
  })
})
