const SARIF = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "tflint", rules: [{ id: "terraform_required_version", shortDescription: { text: "terraform_required_version" } }] } },
      results: [
        {
          ruleId: "terraform_required_version",
          level: "error",
          message: { text: "terraform_required_version" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "main.tf" }, region: { startLine: 7 } } }],
        },
      ],
    },
  ],
})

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

describe("tflint adapter", () => {
    it("parses a captured SARIF finding through the shared parser", () => {
    const findings = parseOutput("sarif", SARIF, { plugin: "tflint", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "terraform_required_version", severity: "high", file: "main.tf", line: 7 })
  })
it("declares a command manifest parsed as shared SARIF", () => {
    expect(manifest.id).toBe("tflint")
    expect(manifest.kind).toBe("command")
    expect(manifest.targets).toEqual(["path"])
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("sarif")
      expect(manifest.requires?.binaries?.length).toBeGreaterThan(0)
      expect(manifest.command.argv).toContain("--chdir={target}")
      expect(withTargetSeparator(manifest.command.argv)).toEqual(manifest.command.argv)
    }
  })
})

describe("tflint integration (skipped when the binary is absent)", () => {
  const binary = manifest.requires?.binaries?.[0] ?? "tflint"
  it.skipIf(!binaryAvailable(binary))("pins the installed binary's help command", () => {
    const result = spawnSync(binary, ["--help"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
  })
})
