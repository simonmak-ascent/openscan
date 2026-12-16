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

const token = "ghp_SYNTHETICTOKEN0123456789abcdefghijklmn"
const report = JSON.stringify([
  {
    RuleID: "kingfisher.github.1",
    RuleName: "GitHub Personal Access Token",
    Location: { Source: { Start: { Line: 1, Column: 12 } } },
    Snippet: { Matching: token },
    locations: [{ path: "leak.js" }],
  },
])

describe("titus adapter", () => {
  it("scans with JSON output, an in-memory datastore and a separated target", () => {
    expect(manifest.id).toBe("titus")
    expect(manifest.capabilities).toEqual(["secrets"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("titus-json")
      expect(manifest.command.argv).toEqual([
        "titus",
        "scan",
        "--format",
        "json",
        "--output",
        ":memory:",
        "{target}",
      ])
      expect(manifest.command.argv).not.toContain("--validate")
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated.slice(-2)).toEqual(["--", "{target}"])
    }
  })

  it("wires the titus-json parser and drops the snippet", () => {
    const findings = parseOutput("titus-json", report, { plugin: "titus", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "kingfisher.github.1", severity: "high", file: "leak.js", line: 1 })
    expect(JSON.stringify(findings)).not.toContain(token)
  })
})

describe("titus integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("titus"))("pins the installed binary's help command", () => {
    const result = spawnSync("titus", ["--help"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
