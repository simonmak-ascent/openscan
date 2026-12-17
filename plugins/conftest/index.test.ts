import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { spawnSync } from "node:child_process"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"
import { binaryAvailable } from "../../src/core/registry.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("conftest adapter", () => {
  it("declares an iac path adapter with bundled assets", () => {
    expect(manifest.id).toBe("conftest")
    expect(manifest.capabilities).toEqual(["iac"])
    expect(manifest.targets).toEqual(["path"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("conftest-json")
      expect(manifest.command.argv.some((arg) => arg.includes("{pluginDir}/assets/"))).toBe(true)
      expect(manifest.command.argv).toContain("-p")
    }
  })

  it("parses a captured policy failure through the conftest-json parser", () => {
    const findings = parseOutput(
      "conftest-json",
      JSON.stringify([{ filename: "pod.yaml", failures: [{ msg: "no limits", metadata: { query: "data.main.deny" } }] }]),
      { plugin: "conftest", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "deny", severity: "medium" })
  })
})

describe("conftest integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("conftest"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("conftest", ["--version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
