import { describe, expect, it } from "vitest"

import { parseYaraJson } from "./yara.ts"

// Shape captured from yara-x 1.25.0 `yr scan -o json <rules> <dir>`.
const fixture = JSON.stringify({
  version: "1.25.0",
  matches: [
    { rule: "openscan_pem_private_key", file: "/tmp/opencode/fx/yara/key.pem", strings: [{ identifier: "$rsa", offset: 0, match: "LS0tLS1CRUdJTiBSU0Eg" }] },
    { rule: "openscan_aws_access_key_id", file: "/tmp/opencode/fx/yara/aws.js" },
  ],
})

describe("parseYaraJson", () => {
  it("maps each match to a finding and never copies matched strings", () => {
    const findings = parseYaraJson(fixture)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "openscan_pem_private_key", severity: "medium", file: "/tmp/opencode/fx/yara/key.pem" })
    expect(JSON.stringify(findings)).not.toContain("LS0tLS1CRUdJTiBSU0Eg")
  })

  it("reads the yara-x summary-less empty report as no findings", () => {
    expect(parseYaraJson(JSON.stringify({ version: "1.25.0", matches: [] }))).toEqual([])
    expect(parseYaraJson("")).toEqual([])
  })

  it("rejects non-JSON, non-object and a report without matches[]", () => {
    expect(() => parseYaraJson("nope")).toThrow(/not JSON/)
    expect(() => parseYaraJson("[]")).toThrow(/report object/)
    expect(() => parseYaraJson("{}")).toThrow(/matches/)
    expect(() => parseYaraJson(JSON.stringify({ matches: null }))).toThrow(/matches/)
  })
})
