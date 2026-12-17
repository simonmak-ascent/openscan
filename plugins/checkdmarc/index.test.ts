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

describe("checkdmarc adapter", () => {
  it("is a host DAST adapter emitting JSON", () => {
    expect(manifest.id).toBe("checkdmarc")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["host"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("checkdmarc-json")
      expect(manifest.command.argv).toContain("-f")
    }
  })

  it("wires the checkdmarc-json parser", () => {
    const findings = parseOutput(
      "checkdmarc-json",
      JSON.stringify({ domain: "a.test", spf: { valid: true, record: "v=spf1 -all" }, dmarc: { valid: false, record: "v=DMARC1; p=none" } }),
      { plugin: "checkdmarc", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "invalid-dmarc", severity: "medium" })
  })
})

describe("checkdmarc integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("checkdmarc"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("checkdmarc", ["-h"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
