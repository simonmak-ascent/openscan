import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { withTargetSeparator } from "../../src/core/runner.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

const report = JSON.stringify({
  results: [
    {
      findings: [
        {
          provider: "Slack",
          kind: "slack-bot-token",
          token: "xoxb-123\u2026UvWx",
          locations: [{ path: "bot.env", line: 1 }],
        },
      ],
    },
  ],
})

describe("patty adapter", () => {
  it("disables conversations and separates the target", () => {
    expect(manifest.id).toBe("patty")
    expect(manifest.capabilities).toEqual(["secrets"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("patty-json")
      expect(manifest.command.argv).toContain("--no-conversations")
      expect(manifest.command.argv).not.toContain("--verify")
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated.slice(-2)).toEqual(["--", "{target}"])
    }
  })

  it("wires the parser without echoing the token", () => {
    const findings = parseOutput("patty-json", report, { plugin: "patty", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "slack-bot-token", severity: "high", file: "bot.env", line: 1 })
    expect(JSON.stringify(findings)).not.toContain("xoxb-123")
  })
})

describe("patty integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("patty"))("pins the installed binary's version command", () => {
    const result = spawnSync("patty", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
  })
})
