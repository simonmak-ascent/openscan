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

describe("govulncheck adapter", () => {
  it("runs ./... in the target directory and emits SARIF for the shared parser", () => {
    expect(manifest.id).toBe("govulncheck")
    expect(manifest.capabilities).toEqual(["dependencies"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.cwd).toBe("target")
      expect(manifest.command.parser).toBe("sarif")
      expect(manifest.command.argv).toEqual(["govulncheck", "-format", "sarif", "./..."])
      expect(withTargetSeparator(manifest.command.argv)).toEqual(manifest.command.argv)
      expect(manifest.command.exitCodes?.findings).toEqual(expect.arrayContaining([0, 3]))
    }
  })

  it("parses a SARIF module finding captured from govulncheck v1.11.0", () => {
    const sarif = JSON.stringify({
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "govulncheck", rules: [{ id: "GO-2020-0015", shortDescription: { text: "vulnerable dependency" } }] } },
          results: [
            {
              ruleId: "GO-2020-0015",
              level: "note",
              message: { text: "Your code depends on 1 vulnerable module" },
              locations: [{ physicalLocation: { artifactLocation: { uri: "go.mod" }, region: { startLine: 1 } } }],
            },
          ],
        },
      ],
    })
    const findings = parseOutput("sarif", sarif, { plugin: "govulncheck", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "GO-2020-0015", file: "go.mod", line: 1 })
  })
})

describe("govulncheck integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("govulncheck"))("pins the installed binary's version command", () => {
    const result = spawnSync("govulncheck", ["-version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
