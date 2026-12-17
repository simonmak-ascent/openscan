import { describe, expect, it } from "vitest"

import { parseConftest } from "./conftest.ts"

// Shape captured from conftest 0.71.1 (OPA 1.21.1) `test -o json` with the bundled policy.
const fixture = JSON.stringify([
  {
    filename: "/tmp/opencode/fx2/pod2.yaml",
    namespace: "main",
    successes: 1,
    failures: [{ msg: 'container "app" has no resource limits', metadata: { query: "data.main.deny" } }],
  },
])

describe("parseConftest", () => {
  it("maps each failure to a finding carrying the query as its rule", () => {
    const findings = parseConftest(fixture)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "deny", severity: "medium", file: "/tmp/opencode/fx2/pod2.yaml" })
    expect(findings[0]?.message).toContain("no resource limits")
  })

  it("maps warnings to low severity and ignores a clean file", () => {
    expect(
      parseConftest(JSON.stringify([{ filename: "a.yaml", warnings: [{ msg: "w", metadata: { query: "data.main.warn" } }] }]))[0]?.severity,
    ).toBe("low")
    expect(parseConftest(JSON.stringify([{ filename: "a.yaml", successes: 3, failures: [] }]))).toEqual([])
  })

  it("rejects non-JSON, non-array input and empty output", () => {
    expect(() => parseConftest("nope")).toThrow(/not JSON/)
    expect(() => parseConftest("{}")).toThrow(/array/)
    expect(() => parseConftest("")).toThrow(/no JSON report/)
  })
})
