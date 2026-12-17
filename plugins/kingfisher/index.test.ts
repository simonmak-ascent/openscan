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
  findings: [
    {
      rule: { id: "betterleaks.github-pat", name: "github-pat", title: "GITHUB-PAT", description: "GitHub PAT" },
      finding: { snippet: token, line: 1, column_start: 11, path: "leak.js", validation: { outcome: "not_attempted" } },
    },
  ],
})

describe("kingfisher adapter", () => {
  it("scans with --no-validate, JSON output and flags before a separated target", () => {
    expect(manifest.id).toBe("kingfisher")
    expect(manifest.capabilities).toEqual(["secrets"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("kingfisher-json")
      expect(manifest.command.argv).toContain("--no-validate")
      expect(manifest.command.exitCodes?.findings).toEqual([0, 200])
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated.slice(-2)).toEqual(["--", "{target}"])
      expect(separated.indexOf("--no-validate")).toBeLessThan(separated.indexOf("--"))
    }
  })

  it("wires the kingfisher-json parser and drops the snippet", () => {
    const findings = parseOutput("kingfisher-json", `${report}\n{"findings":1}\n`, {
      plugin: "kingfisher",
      evidence: [],
    })
    expect(findings[0]).toMatchObject({ rule: "betterleaks.github-pat", severity: "high", file: "leak.js" })
    expect(JSON.stringify(findings)).not.toContain(token)
  })
})

describe("kingfisher integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("kingfisher"))("pins the installed binary's version command", () => {
    const result = spawnSync("kingfisher", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
