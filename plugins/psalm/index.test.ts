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

describe("psalm adapter", () => {
  it("runs in the target directory and emits SARIF for the shared parser", () => {
    expect(manifest.id).toBe("psalm")
    expect(manifest.capabilities).toEqual(["sast"])
    expect(manifest.targets).toEqual(["path"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.cwd).toBe("target")
      expect(manifest.command.parser).toBe("sarif")
      expect(manifest.command.argv).toContain("--output-format=sarif")
      expect(withTargetSeparator(manifest.command.argv)).toEqual(manifest.command.argv)
    }
  })

  it("parses a SARIF finding captured from Psalm 7.42.0", () => {
    const sarif = JSON.stringify({
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "Psalm", rules: [{ id: "TaintedSql", shortDescription: { text: "Tainted SQL" } }] } },
          results: [
            {
              ruleId: "TaintedSql",
              level: "error",
              message: { text: "[...] SQL injection" },
              locations: [{ physicalLocation: { artifactLocation: { uri: "src/a.php" }, region: { startLine: 4 } } }],
            },
          ],
        },
      ],
    })
    const findings = parseOutput("sarif", sarif, { plugin: "psalm", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "TaintedSql", severity: "high", file: "src/a.php", line: 4 })
  })
})

describe("psalm integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("psalm"))("pins the installed binary's version command", () => {
    const result = spawnSync("psalm", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
