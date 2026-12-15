import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseZap } from "./zap.ts"

const report = JSON.stringify({
  "@programName": "ZAP",
  site: [
    {
      alerts: [
        {
          pluginid: "10021",
          alert: "X-Content-Type-Options Header Missing",
          riskcode: "1",
          cweid: "693",
          instances: [{ uri: "http://127.0.0.1:3000/" }],
        },
        {
          pluginid: "40012",
          alert: "Cross Site Scripting (Reflected)",
          riskcode: "3",
          cweid: "-1",
          instances: [{ uri: "http://127.0.0.1:3000/search?q=1" }],
        },
      ],
    },
  ],
})

describe("parseZap", () => {
  it("coerces string riskcode/cweid and maps risk 3..0", () => {
    const findings = parseOutput("zap-json", report, { plugin: "zap-baseline", evidence: [] })
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({
      rule: "10021",
      severity: "low",
      url: "http://127.0.0.1:3000/",
      cwe: ["CWE-693"],
    })
    expect(findings[1]).toMatchObject({ rule: "40012", severity: "high", url: "http://127.0.0.1:3000/search?q=1" })
    expect(findings[1]?.cwe).toBeUndefined()
  })

  it("tolerates non-JSON progress lines around the report", () => {
    const noisy = `2026-12-15 INFO scanning target\n${report}\n2026-12-15 INFO done\n`
    expect(parseZap(noisy)).toHaveLength(2)
  })

  it("throws when no ZAP report object is found", () => {
    expect(() => parseZap("not a report")).toThrow(/no ZAP report object/)
    expect(() => parseZap("{}")).toThrow(/no ZAP report object/)
  })
})
