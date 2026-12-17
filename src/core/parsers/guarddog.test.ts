import { describe, expect, it } from "vitest"

import { parseGuarddog } from "./guarddog.ts"

// Shape captured from guarddog 3.2.0 `pypi scan <dir> --output-format json --no-sandbox`.
const fixture = JSON.stringify({
  package: "/tmp/opencode/fx/gdsus",
  results: {
    "capability-process-spawn": [
      { location: "sus_module.py:6", code: "exec(payload)\nsubprocess.run(\"echo hi\", shell=True)", match: "subprocess.run", message: "Detects process execution and spawning" },
    ],
    "threat-runtime-obfuscation-base64exec": [
      { location: "sus_module.py:4", code: "payload = base64.b64decode(\"cHJpbnQoMSk=\")\nexec(payload)", match: "base64.b64decode(", message: "Detects base64 decoding followed by code execution" },
    ],
    "capability-network-outbound": {},
  },
  errors: {},
  issues: 5,
  risk_score: { score: 7.3, label: "high_risk", findings_count: 2 },
})

describe("parseGuarddog", () => {
  it("maps rule, location and message and never copies the code excerpt", () => {
    const findings = parseGuarddog(fixture)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "capability-process-spawn", severity: "medium", file: "sus_module.py", line: 6 })
    expect(findings[1]).toMatchObject({ rule: "threat-runtime-obfuscation-base64exec", severity: "high", line: 4 })
    expect(JSON.stringify(findings)).not.toContain("subprocess.run")
    expect(JSON.stringify(findings)).not.toContain("cHJpbnQoMSk=")
  })

  it("returns nothing when no rule matched", () => {
    expect(parseGuarddog(JSON.stringify({ results: { "capability-network-outbound": {} } }))).toEqual([])
  })

  it("fails the parse when a rule errored, naming only the rule ids", () => {
    const errored = JSON.stringify({ results: {}, errors: { "threat-x": "failed to run rule: Traceback ghp_SYNTHETIC" } })
    expect(() => parseGuarddog(errored)).toThrow(/rules failed to run: threat-x/)
    try { parseGuarddog(errored) } catch (e) { expect(String(e)).not.toContain("ghp_") }
    expect(() => parseGuarddog(JSON.stringify({ results: {}, errors: { odd_key: "x" } }))).toThrow(/1 unidentified/)
  })

  it("rejects non-JSON, non-object and a report without results{}", () => {
    expect(() => parseGuarddog("nope")).toThrow(/not JSON/)
    expect(() => parseGuarddog("[]")).toThrow(/report object/)
    expect(() => parseGuarddog("{}")).toThrow(/results/)
    expect(() => parseGuarddog("")).toThrow(/empty/)
  })
})
