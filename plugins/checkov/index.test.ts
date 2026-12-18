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

describe("checkov adapter", () => {
  it("declares the secrets capability because it runs the secrets framework", () => {
    expect(manifest.capabilities).toContain("secrets")
  })

  it("uses the flag-valued target form and no stray separator", () => {
    expect(manifest.id).toBe("checkov")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("--directory={target}")
      expect(withTargetSeparator(manifest.command.argv)).toEqual([
        "checkov",
        "--directory={target}",
        "-o",
        "json",
      ])
      expect(manifest.command.exitCodes?.findings).toEqual([0, 1])
    }
  })

  it("wires the checkov-json parser", () => {
    const findings = parseOutput(
      "checkov-json",
      JSON.stringify({ results: { failed_checks: [{ check_id: "CKV_1", check_name: "Open bucket", file_path: "a.tf" }] } }),
      { plugin: "checkov", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "CKV_1", severity: "medium", file: "a.tf" })
  })
})

describe("checkov integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("checkov"))("pins the installed binary's version command", () => {
    const result = spawnSync("checkov", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared = manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
