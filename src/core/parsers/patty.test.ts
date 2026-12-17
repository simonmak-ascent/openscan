import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parsePatty } from "./patty.ts"

// Shape captured from patty (main, 2026-12-17) `--json --no-conversations` over a dir with one
// shape-matched Slack bot token; the token is patty-shortened, and a synthetic full value is
// added here to prove the parser never copies the token field.
const fixture = JSON.stringify({
  summary: { repositories: 1, files: 1, failed: 0, skipped: 0, tokens: 1, active: 0, objects: 1, bytes: 65 },
  results: [
    {
      target: "/tmp/opencode/fx/patty2",
      findings: [
        {
          provider: "Slack",
          kind: "slack-bot-token",
          fingerprint: "52f7c5d14021ea70",
          token: "xoxb-123\u2026UvWx",
          checksum_verified: false,
          attribution: "team 1234567890, bot 1234567890123",
          locations: [
            { repo: "/tmp/opencode/fx/patty2", object: "", object_type: "file", path: "bot.env", line: 1, orphaned: false },
          ],
          occurrences: 1,
        },
      ],
      stats: { objects: 1, scanned: 1 },
    },
  ],
})

describe("parsePatty", () => {
  it("maps kind, attribution and location without copying the token", () => {
    const findings = parseOutput("patty-json", fixture, { plugin: "patty", evidence: [] })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      rule: "slack-bot-token",
      title: "Slack slack-bot-token",
      severity: "high",
      confidence: 0.5,
      file: "bot.env",
      line: 1,
    })
    expect(findings[0]?.message).toContain("team 1234567890")
    expect(JSON.stringify(findings)).not.toContain("xoxb-123")
  })

  it("raises confidence when the checksum was verified", () => {
    const doc = JSON.parse(fixture) as { results: { findings: { checksum_verified: boolean }[] }[] }
    doc.results[0]!.findings[0]!.checksum_verified = true
    expect(parsePatty(JSON.stringify(doc))[0]?.confidence).toBe(0.9)
  })

  it("rejects non-JSON, non-object and a report without results[]", () => {
    expect(() => parsePatty("nope")).toThrow(/not JSON/)
    expect(() => parsePatty("[]")).toThrow(/report object/)
    expect(() => parsePatty("{}")).toThrow(/results/)
    expect(() => parsePatty("")).toThrow(/empty/)
  })
})
