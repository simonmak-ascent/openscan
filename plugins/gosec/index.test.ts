import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("gosec adapter", () => {
  it("reuses the shared sarif parser and runs in the target directory", () => {
    expect(manifest.id).toBe("gosec")
    expect(manifest.kind).toBe("command")
    expect(manifest.requires?.binaries).toContain("gosec")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("sarif")
      expect(manifest.command.cwd).toBe("target")
      expect(manifest.command.argv).toEqual(["gosec", "-fmt=sarif", "./..."])
    }
  })

  it("wires the shared sarif fixture", () => {
    const findings = parseOutput(
      "sarif",
      JSON.stringify({
        version: "2.1.0",
        runs: [
          {
            tool: { driver: { name: "gosec", rules: [] } },
            results: [{ ruleId: "G204", level: "error", message: { text: "subprocess with variable" } }],
          },
        ],
      }),
      { plugin: "gosec", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "G204", severity: "high" })
  })
})

describe("gosec integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("gosec"))("pins the installed binary's version command", () => {
    const result = spawnSync("gosec", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared = manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
