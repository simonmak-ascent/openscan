import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { spawnSync } from "node:child_process"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { withTargetSeparator } from "../../src/core/runner.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"
import { binaryAvailable } from "../../src/core/registry.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("guarddog adapter", () => {
  it("runs unsandboxed JSON scanning with flags before the separated target", () => {
    expect(manifest.capabilities).toEqual(["dependencies"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("guarddog-json")
      expect(manifest.command.argv).toContain("--no-sandbox")
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated.slice(-2)).toEqual(["--", "{target}"])
      expect(separated.indexOf("--output-format")).toBeLessThan(separated.indexOf("--"))
    }
  })

  it("wires the guarddog-json parser without leaking the code excerpt", () => {
    const findings = parseOutput(
      "guarddog-json",
      JSON.stringify({ results: { "threat-x": [{ location: "a.py:1", code: "secret()", message: "m" }] } }),
      { plugin: "guarddog", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "threat-x", severity: "high", file: "a.py", line: 1 })
    expect(JSON.stringify(findings)).not.toContain("secret()")
  })
})

describe("guarddog integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("guarddog"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("guarddog", ["--help"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
