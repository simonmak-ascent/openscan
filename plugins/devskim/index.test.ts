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

describe("devskim adapter", () => {
  it("attaches the target to -I so the runner never inserts -- before it", () => {
    expect(manifest.id).toBe("devskim")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("sarif")
      expect(manifest.command.argv).toContain("-I{target}")
      expect(withTargetSeparator(manifest.command.argv)).toEqual(manifest.command.argv)
      expect(withTargetSeparator(manifest.command.argv).join(" ")).not.toContain("--")
    }
  })

  it("parses a SARIF finding captured from devskim 1.0.103", () => {
    const sarif = JSON.stringify({
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "devskim", rules: [{ id: "DS126858", shortDescription: { text: "Weak/Broken Hash Algorithm" } }] } },
          results: [
            {
              ruleId: "DS126858",
              level: "error",
              message: { text: "Weak/Broken Hash Algorithm" },
              locations: [{ physicalLocation: { artifactLocation: { uri: "a.cs" }, region: { startLine: 2, startColumn: 42 } } }],
            },
          ],
        },
      ],
    })
    const findings = parseOutput("sarif", sarif, { plugin: "devskim", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "DS126858", severity: "high", file: "a.cs", line: 2 })
  })
})

describe("devskim integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("devskim"))("pins the installed binary's version command", () => {
    const result = spawnSync("devskim", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
