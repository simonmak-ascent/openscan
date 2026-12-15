import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { describe, expect, it } from "vitest"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("osv-scanner adapter", () => {
  it("carries a valid manifest with its binary and install hint", () => {
    expect(manifest.id).toBe("osv-scanner")
    expect(manifest.requires?.binaries).toContain("osv-scanner")
    expect(manifest.install?.hint).toBeTruthy()
  })

  it("wires the osv-json parser", () => {
    const findings = parseOutput(
      "osv-json",
      JSON.stringify({
        results: [{ packages: [{ package: { name: "x" }, vulnerabilities: [{ id: "GHSA-1", database_specific: { severity: "CRITICAL" } }] }] }],
      }),
      { plugin: "osv-scanner", evidence: [] },
    )
    expect(findings[0]?.rule).toBe("GHSA-1")
    expect(findings[0]?.severity).toBe("critical")
  })
})

describe("osv-scanner integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("osv-scanner"))("pins the installed binary's version command", () => {
    const result = spawnSync("osv-scanner", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared =
      manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
