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

describe("grype adapter", () => {
  it("carries a valid manifest with its flag-valued target", () => {
    expect(manifest.id).toBe("grype")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("dir:{target}")
      expect(manifest.command.parser).toBe("grype-json")
      expect(manifest.command.exitCodes?.findings).toEqual([0])
    }
    expect(manifest.capabilities).toContain("container")
  })

  it("wires the grype-json parser", () => {
    const findings = parseOutput(
      "grype-json",
      JSON.stringify({
        matches: [
          {
            vulnerability: { id: "CVE-1", severity: "Critical", fix: { versions: ["2.0.0"] } },
            artifact: { name: "pkg", version: "1.0.0" },
          },
        ],
      }),
      { plugin: "grype", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "CVE-1", severity: "critical", fixable: true })
  })
})

describe("grype integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("grype"))("pins the installed binary's version command", () => {
    const result = spawnSync("grype", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared = manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
