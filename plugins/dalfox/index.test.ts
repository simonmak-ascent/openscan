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

describe("dalfox adapter", () => {
  it("runs the url subcommand with an explicit -- and is not exclusive", () => {
    expect(manifest.id).toBe("dalfox")
    expect(manifest.exclusive).toBeUndefined()
    if (manifest.kind === "command") {
      expect(withTargetSeparator(manifest.command.argv)).toEqual(manifest.command.argv)
      expect(manifest.command.argv.slice(-2)).toEqual(["--", "{target}"])
      expect(manifest.command.argv).toContain("--format")
    }
  })

  it("wires the dalfox-json parser", () => {
    const findings = parseOutput(
      "dalfox-json",
      JSON.stringify({ findings: [{ type: "V", severity: "Medium", message: "XSS", param: "q" }] }),
      { plugin: "dalfox", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "dalfox-V", severity: "medium" })
  })
})

describe("dalfox integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("dalfox"))("prints its version", () => {
    const result = spawnSync("dalfox", ["version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
