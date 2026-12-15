import { describe, expect, it } from "vitest"

import { cvssV3BaseScore, parseOsv } from "./osv.ts"

const fixture = JSON.stringify({
  results: [
    {
      source: { path: "pnpm-lock.yaml" },
      packages: [
        {
          package: { name: "vite", version: "5.0.0", ecosystem: "npm" },
          vulnerabilities: [
            {
              id: "GHSA-aaaa-bbbb-cccc",
              aliases: ["CVE-2024-1111"],
              summary: "server.fs.deny bypass",
              database_specific: { severity: "HIGH" },
              affected: [{ ranges: [{ events: [{ fixed: "5.0.1" }] }] }],
            },
            { id: "GHSA-dddd", summary: "no severity" },
          ],
        },
      ],
    },
  ],
})

describe("parseOsv", () => {
  it("maps package, advisory, severity and fixed version", () => {
    const findings = parseOsv(fixture)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "GHSA-aaaa-bbbb-cccc", severity: "high", file: "pnpm-lock.yaml" })
    expect(findings[0]?.message).toContain("fix in 5.0.1")
    expect(findings[1]?.severity).toBe("info")
  })

  it("rejects non-JSON and a document without results", () => {
    expect(() => parseOsv("nope")).toThrow(/not JSON/)
    expect(() => parseOsv("{}")).toThrow(/results/)
  })

  it("computes the CVSS v3 base score from a vector and maps it to a severity", () => {
    expect(cvssV3BaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toBe(9.8)
    expect(cvssV3BaseScore("CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:N/A:N")).toBe(4.3)
    expect(cvssV3BaseScore("not a vector")).toBeUndefined()
    const findings = parseOsv(
      JSON.stringify({
        results: [
          {
            packages: [
              {
                package: { name: "x" },
                vulnerabilities: [
                  {
                    id: "GHSA-vector",
                    severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" }],
                  },
                ],
              },
            ],
          },
        ],
      }),
    )
    expect(findings[0]?.severity).toBe("critical")
  })
})
