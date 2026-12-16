import { describe, expect, it } from "vitest"

import { parseDockle } from "./dockle.ts"

const fixture = JSON.stringify([
  { code: "CIS-DI-0001", title: "Create a user for the container", level: "FATAL", alerts: ["Last user should not be root"] },
  { code: "CIS-DI-0006", title: "Add HEALTHCHECK instruction", level: "WARN", alerts: ["not found HEALTHCHECK"] },
  { code: "DKL-DI-0006", title: "Avoid apt-get upgrade", level: "INFO", alerts: [] },
  { code: "CIS-DI-0009", title: "Use COPY instead of ADD", level: "SKIP", alerts: [] },
])

describe("parseDockle", () => {
  it("maps FATAL/WARN/INFO/SKIP to high/medium/low/info with the code as rule", () => {
    const findings = parseDockle(fixture)
    expect(findings).toHaveLength(4)
    expect(findings[0]).toMatchObject({ rule: "CIS-DI-0001", severity: "high", remediation: "Last user should not be root" })
    expect(findings[0]?.message).toContain("Create a user for the container")
    expect(findings[1]?.severity).toBe("medium")
    expect(findings[2]?.severity).toBe("low")
    expect(findings[3]?.severity).toBe("info")
  })

  it("throws on a non-array or non-JSON document", () => {
    expect(() => parseDockle("{}")).toThrow(/array/)
    expect(() => parseDockle("nope")).toThrow(/not JSON/)
  })
})
