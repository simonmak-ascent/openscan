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

const report = JSON.stringify({
  vulnerabilities: {
    found: true,
    count: 1,
    list: [{ advisory: { id: "RUSTSEC-2020-0071", title: "time" }, versions: { patched: [">=0.2.23"] }, package: { name: "time", version: "0.1.44" } }],
  },
})

describe("cargo-audit adapter", () => {
  it("reads the explicit lockfile with JSON output and accepts the bitset-free exit codes", () => {
    expect(manifest.id).toBe("cargo-audit")
    expect(manifest.capabilities).toEqual(["dependencies"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("cargo-audit-json")
      expect(manifest.command.argv).toContain("--file={target}/Cargo.lock")
      expect(manifest.command.argv).toContain("--json")
      expect(manifest.command.exitCodes?.findings).toEqual([0, 1])
      expect(manifest.command.exitCodes?.fatal).toEqual([2])
    }
  })

  it("wires the cargo-audit-json parser", () => {
    const findings = parseOutput("cargo-audit-json", report, { plugin: "cargo-audit", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "RUSTSEC-2020-0071", severity: "high", fixable: true })
  })
})

describe("cargo-audit integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("cargo-audit"))("pins the installed binary's version command", () => {
    const result = spawnSync("cargo-audit", ["--version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
