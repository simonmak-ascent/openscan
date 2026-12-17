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

const report = JSON.stringify({
  dependencies: [
    { name: "requests", version: "2.19.0", vulns: [{ id: "PYSEC-2018-28", fix_versions: ["2.20.0"] }] },
  ],
})

describe("pip-audit adapter", () => {
  it("audits the target project path with JSON output", () => {
    expect(manifest.id).toBe("pip-audit")
    expect(manifest.capabilities).toEqual(["dependencies"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("pip-audit-json")
      expect(manifest.command.argv).toEqual([
        "pip-audit",
        "--format",
        "json",
        "--progress-spinner",
        "off",
        "{target}",
      ])
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated[separated.length - 2]).toBe("--")
      expect(manifest.command.exitCodes?.findings).toEqual([0, 1])
    }
  })

  it("wires the pip-audit-json parser", () => {
    const findings = parseOutput("pip-audit-json", report, { plugin: "pip-audit", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "PYSEC-2018-28", severity: "high", fixable: true })
  })
})

describe("pip-audit integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("pip-audit"))("pins the installed binary's version command", () => {
    const result = spawnSync("pip-audit", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
