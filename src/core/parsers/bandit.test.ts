import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseBandit } from "./bandit.ts"

const fixture = JSON.stringify({
  errors: [],
  results: [
    {
      filename: "app.py",
      line_number: 2,
      test_id: "B602",
      test_name: "subprocess_popen_with_shell_equals_true",
      issue_severity: "HIGH",
      issue_text: "subprocess call with shell=True",
      issue_cwe: { id: 78, link: "https://cwe.mitre.org/data/definitions/78.html" },
      code: '2 subprocess.call("ls", shell=True)\n',
    },
    {
      filename: "app.py",
      line_number: 3,
      test_id: "B105",
      test_name: "hardcoded_password_string",
      issue_severity: "LOW",
      issue_text: "Possible hardcoded password",
    },
  ],
})

describe("parseBandit", () => {
  it("maps results, severity and CWE, and never copies the source code field", () => {
    const findings = parseOutput("bandit-json", fixture, { plugin: "bandit", evidence: [] })
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({
      rule: "B602",
      severity: "high",
      file: "app.py",
      line: 2,
      cwe: ["CWE-78"],
    })
    expect(findings[1]).toMatchObject({ rule: "B105", severity: "low" })
    expect(JSON.stringify(findings)).not.toContain('subprocess.call("ls", shell=True)')
  })

  it("redacts the literal value in hardcoded-password issue_text", () => {
    const fixtureWithSecret = JSON.stringify({
      results: [
        {
          filename: "app.py",
          line_number: 3,
          test_id: "B105",
          test_name: "hardcoded_password_string",
          issue_severity: "LOW",
          issue_text: "Possible hardcoded password: 'hunter2-secret'",
        },
      ],
    })
    const findings = parseBandit(fixtureWithSecret)
    expect(findings[0]?.message).toContain("redacted")
    expect(JSON.stringify(findings)).not.toContain("hunter2-secret")
  })

  it("maps MEDIUM to medium and rejects malformed input", () => {
    expect(
      parseBandit(
        JSON.stringify({
          results: [{ test_id: "B1", issue_severity: "MEDIUM", issue_text: "x" }],
        }),
      )[0]?.severity,
    ).toBe("medium")
    expect(() => parseBandit("nope")).toThrow(/not JSON/)
    expect(() => parseBandit("{}")).toThrow(/results/)
  })
})
