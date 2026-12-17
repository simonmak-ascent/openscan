import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseGrant } from "./grant.ts"

// Shape captured from grant 0.8.0 `check -o json` against a CycloneDX SBOM with an MIT package.
const fixture = JSON.stringify({
  tool: "grant",
  version: "0.8.0",
  run: {
    targets: [
      {
        evaluation: {
          status: "noncompliant",
          findings: {
            packages: [
              {
                id: "UnknownPackage:demo@1.0.0",
                name: "demo",
                version: "1.0.0",
                decision: "deny",
                licenses: [{ id: "MIT", isOsiApproved: true }],
              },
            ],
          },
        },
      },
    ],
  },
})

describe("parseGrant", () => {
  it("turns denied packages into findings and ignores allowed ones", () => {
    const findings = parseOutput("grant-json", fixture, { plugin: "grant", evidence: [] })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "license-deny", severity: "medium" })
    expect(findings[0]?.message).toContain("demo@1.0.0")
    expect(findings[0]?.message).toContain("MIT")

    const allowed = JSON.stringify({
      run: { targets: [{ evaluation: { findings: { packages: [{ name: "x", version: "1", decision: "allow", licenses: [{ id: "MIT" }] }] } } }] },
    })
    expect(parseGrant(allowed)).toEqual([])
  })

  it("skips ignored packages and fails on an errored target evaluation", () => {
    const ignored = JSON.stringify({
      run: { targets: [{ evaluation: { status: "compliant", findings: { packages: [{ name: "x", version: "1", decision: "ignore", licenses: [{ id: "GPL-3.0" }] }] } } }] },
    })
    expect(parseGrant(ignored)).toEqual([])
    const errored = JSON.stringify({
      run: { targets: [{ evaluation: { status: "error", findings: { packages: [] } } }] },
    })
    expect(() => parseGrant(errored)).toThrow(/target evaluation failed/)
  })

  it("rejects non-JSON and a report without run.targets", () => {
    expect(() => parseGrant("nope")).toThrow(/not JSON/)
    expect(() => parseGrant("{}")).toThrow(/run.targets/)
  })
})
