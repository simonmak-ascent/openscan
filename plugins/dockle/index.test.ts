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

describe("dockle adapter", () => {
  it("scans a directory containing image.tar (a path target is a directory)", () => {
    expect(manifest.id).toBe("dockle")
    expect(manifest.targets).toEqual(["path"])
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("--input={target}/image.tar")
    }
    expect(manifest.description).toContain("image.tar")
  })

  it("wires the dockle-json parser", () => {
    const findings = parseOutput(
      "dockle-json",
      JSON.stringify([{ code: "CIS-DI-0001", title: "Create a user", level: "FATAL", alerts: ["root user"] }]),
      { plugin: "dockle", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "CIS-DI-0001", severity: "high" })
  })
})

describe("dockle integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("dockle"))("prints its version", () => {
    const result = spawnSync("dockle", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
