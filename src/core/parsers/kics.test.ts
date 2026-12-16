import { describe, expect, it } from "vitest"

import { parseKics } from "./kics.ts"

const fixture = JSON.stringify({
  kics_version: ":v2.2.3",
  results: [
    {
      query_id: "q1",
      query_name: "S3 Bucket Allows Public ACL",
      severity: "HIGH",
      description: "S3 bucket allows public ACL",
      cwe: "CWE-284",
      files: [
        { file_name: "main.tf", line: 12, issue_type: "IncorrectValue" },
        { file_name: "other.tf", line: 3, issue_type: "IncorrectValue" },
      ],
    },
    { query_id: "q2", query_name: "Missing description", severity: "LOW", files: [] },
  ],
})

describe("parseKics", () => {
  it("emits one finding per file with the query name as rule and mapped severity", () => {
    const findings = parseKics(fixture)
    expect(findings).toHaveLength(3)
    expect(findings[0]).toMatchObject({
      rule: "S3 Bucket Allows Public ACL",
      severity: "high",
      file: "main.tf",
      line: 12,
      cwe: ["CWE-284"],
    })
    expect(findings[1]?.file).toBe("other.tf")
    expect(findings[2]).toMatchObject({ severity: "low" })
  })

  it("throws on non-JSON and a document without results", () => {
    expect(() => parseKics("nope")).toThrow(/not JSON/)
    expect(() => parseKics("{}")).toThrow(/results/)
  })
})
