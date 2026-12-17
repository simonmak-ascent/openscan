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

describe("cargo-deny adapter", () => {
  it("attaches the manifest path and accepts the bitset exit codes", () => {
    expect(manifest.id).toBe("cargo-deny")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("sarif")
      expect(manifest.command.argv).toContain("--manifest-path={target}/Cargo.toml")
      expect(manifest.command.argv).toContain("--format")
      expect(withTargetSeparator(manifest.command.argv)).toEqual(manifest.command.argv)
      expect(manifest.command.exitCodes?.findings).toEqual(
        expect.arrayContaining([0, 1, 2, 4, 8]),
      )
    }
  })

  it("parses a SARIF licence finding captured from cargo-deny 0.22.3", () => {
    const sarif = JSON.stringify({
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "cargo-deny", rules: [{ id: "l:rejected", shortDescription: { text: "rejected" } }] } },
          results: [
            {
              ruleId: "l:rejected",
              level: "error",
              message: { text: "license MIT is rejected" },
              locations: [{ physicalLocation: { artifactLocation: { uri: "Cargo.toml" }, region: { startLine: 1 } } }],
            },
          ],
        },
      ],
    })
    const findings = parseOutput("sarif", sarif, { plugin: "cargo-deny", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "l:rejected", severity: "high", file: "Cargo.toml" })
  })
})

describe("cargo-deny integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("cargo-deny"))("pins the installed binary's version command", () => {
    const result = spawnSync("cargo-deny", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
