import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseHadolint } from "./hadolint.ts"

const fixture = JSON.stringify([
  { file: "Dockerfile", line: 1, code: "DL3008", level: "warning", message: "Pin versions in apt-get install" },
  { file: "Dockerfile", line: 4, code: "DL3025", level: "error", message: "Use JSON notation for CMD" },
  { file: "Dockerfile", line: 6, code: "DL3045", level: "style", message: "COPY destination required" },
])

describe("parseHadolint", () => {
  it("maps levels error/warning/info/style to high/medium/low/info", () => {
    const findings = parseOutput("hadolint-json", fixture, { plugin: "hadolint", evidence: [] })
    expect(findings).toHaveLength(3)
    expect(findings[0]).toMatchObject({ rule: "DL3008", severity: "medium", file: "Dockerfile", line: 1 })
    expect(findings[1]).toMatchObject({ rule: "DL3025", severity: "high", line: 4 })
    expect(findings[2]).toMatchObject({ rule: "DL3045", severity: "info", line: 6 })
  })

  it("rejects non-JSON and non-array input", () => {
    expect(() => parseHadolint("nope")).toThrow(/not JSON/)
    expect(() => parseHadolint("{}")).toThrow(/array/)
  })
})
