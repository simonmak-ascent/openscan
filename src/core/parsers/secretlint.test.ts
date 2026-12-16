import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseSecretlint } from "./secretlint.ts"

// Shape captured from secretlint 14.1.0 `--format json`: the message is masked by default.
const fixture = JSON.stringify([
  {
    filePath: "/work/leak.js",
    messages: [
      {
        message: "found GitHub Token(*****************************): ****************************************",
        ruleId: "@secretlint/secretlint-rule-github",
        severity: "error",
        loc: { start: { line: 1, column: 15 } },
      },
    ],
  },
])

describe("parseSecretlint", () => {
  it("maps severity and location and keeps the masked message", () => {
    const findings = parseOutput("secretlint-json", fixture, {
      plugin: "secretlint",
      evidence: [],
      target: "/work",
    })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      rule: "@secretlint/secretlint-rule-github",
      severity: "high",
      file: "leak.js",
      line: 1,
      column: 15,
    })
    expect(findings[0]?.message).toContain("********")
  })

  it("keeps an absolute path when no target is known", () => {
    const findings = parseOutput("secretlint-json", fixture, { plugin: "secretlint", evidence: [] })
    expect(findings[0]?.file).toBe("/work/leak.js")
  })

  it("rejects non-JSON and non-array input", () => {
    expect(() => parseSecretlint("nope")).toThrow(/not JSON/)
    expect(() => parseSecretlint("{}")).toThrow(/array/)
  })
})
