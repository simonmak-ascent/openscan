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

describe("ssh-audit adapter", () => {
  it("targets a host and passes it as an argv element", () => {
    expect(manifest.id).toBe("ssh-audit")
    expect(manifest.targets).toEqual(["host"])
    expect(manifest.requires?.binaries).toContain("ssh-audit")
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toEqual(["ssh-audit", "-j", "{host}"])
    }
  })

  it("wires the ssh-audit-json parser", () => {
    const findings = parseOutput(
      "ssh-audit-json",
      JSON.stringify({ recommendations: { critical: { del: { enc: ["3des-cbc"] } } } }),
      { plugin: "ssh-audit", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "enc-del", severity: "high" })
  })
})

describe("ssh-audit integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("ssh-audit"))("prints its version", () => {
    const result = spawnSync("ssh-audit", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
