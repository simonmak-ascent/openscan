import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseCheckov } from "./checkov.ts"

const fixture = JSON.stringify({
  check_type: "terraform",
  results: {
    failed_checks: [
      {
        check_id: "CKV_AWS_20",
        check_name: "S3 bucket should not be public",
        file_path: "main.tf",
        file_line_range: [5, 9],
        severity: "HIGH",
        guideline: "https://docs.example.test/ckv_aws_20",
      },
      {
        check_id: "CKV_AWS_21",
        check_name: "Versioning missing",
        file_path: "main.tf",
        file_line_range: [5, 9],
        severity: null,
      },
    ],
  },
})

describe("parseCheckov", () => {
  it("flattens failed_checks, line range start and severity", () => {
    const findings = parseOutput("checkov-json", fixture, { plugin: "checkov", evidence: [] })
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({
      rule: "CKV_AWS_20",
      severity: "high",
      file: "main.tf",
      line: 5,
      remediation: "https://docs.example.test/ckv_aws_20",
    })
    expect(findings[1]).toMatchObject({ rule: "CKV_AWS_21", severity: "medium", line: 5 })
  })

  it("accepts an array of framework results and throws when no checkov shape exists", () => {
    expect(parseCheckov(`[${fixture}]`)).toHaveLength(2)
    expect(() => parseCheckov("{}")).toThrow(/failed_checks/)
    expect(() => parseCheckov("nope")).toThrow(/not JSON/)
  })
})
