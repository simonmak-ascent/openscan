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
const report = JSON.stringify({
  schema_version: "1",
  findings: [
    {
      rule_id: "github-pat",
      description: "Uncovered a GitHub Personal Access Token",
      confidence: "high",
      match: { value: token },
      location: { path: "leak.js", start_line: 1, start_column: 12 },
    },
  ],
})

describe("betterleaks adapter", () => {
  it("pins --redact and passes the target inside the subcommand", () => {
    expect(manifest.id).toBe("betterleaks")
    expect(manifest.capabilities).toEqual(["secrets"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("betterleaks-json")
      expect(manifest.command.argv).toContain("--redact")
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated.slice(-2)).toEqual(["--", "{target}"])
      expect(separated.indexOf("--redact")).toBeLessThan(separated.indexOf("--"))
    }
  })

  it("wires the parser and never echoes the secret", () => {
    const findings = parseOutput("betterleaks-json", report, { plugin: "betterleaks", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "github-pat", severity: "high", file: "leak.js", line: 1 })
    expect(JSON.stringify(findings)).not.toContain(token)
  })
})

describe("betterleaks integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("betterleaks"))("pins the installed binary's version command", () => {
    const result = spawnSync("betterleaks", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
  })
})
