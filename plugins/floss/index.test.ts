import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { spawnSync } from "node:child_process"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { withTargetSeparator } from "../../src/core/runner.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("floss adapter", () => {
  it("is a binary-capability JSON adapter with a separated target", () => {
    expect(manifest.id).toBe("floss")
    expect(manifest.capabilities).toEqual(["binary"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("floss-json")
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated.slice(-2)).toEqual(["--", "{target}"])
    }
  })

  it("wires the floss-json parser to a count-only summary", () => {
    const findings = parseOutput(
      "floss-json",
      JSON.stringify({ strings: { static_strings: [{}], decoded_strings: [{ string: "secret" }] } }),
      { plugin: "floss", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "extracted-strings", severity: "info" })
    expect(JSON.stringify(findings)).not.toContain("secret")
  })
})

describe("floss integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("floss"))("pins the installed binary's version command", () => {
    const result = spawnSync("floss", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
  })
})
