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

describe("trivy adapter", () => {
  it("carries a valid manifest covering its capabilities", () => {
    expect(manifest.id).toBe("trivy")
    expect(manifest.capabilities).toEqual(["dependencies", "container", "iac", "secrets"])
    expect(manifest.requires?.binaries).toContain("trivy")
  })

  it("wires the trivy-json parser", () => {
    const findings = parseOutput(
      "trivy-json",
      JSON.stringify({
        Results: [{ Target: "a", Vulnerabilities: [{ VulnerabilityID: "CVE-1", Severity: "CRITICAL" }] }],
      }),
      { plugin: "trivy", evidence: [] },
    )
    expect(findings[0]?.rule).toBe("CVE-1")
    expect(findings[0]?.severity).toBe("critical")
  })
})

describe("trivy integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("trivy"))("pins the installed binary's version command", () => {
    const result = spawnSync("trivy", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared =
      manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
