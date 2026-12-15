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

describe("pnpm-audit adapter", () => {
  it("runs in the target directory and needs no new binary", () => {
    expect(manifest.id).toBe("pnpm-audit")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") expect(manifest.command.cwd).toBe("target")
    expect(manifest.requires?.binaries).toEqual(["pnpm"])
  })

  it("wires the pnpm-audit-json parser", () => {
    const findings = parseOutput(
      "pnpm-audit-json",
      JSON.stringify({ advisories: { 1: { module_name: "x", severity: "high", title: "t" } } }),
      { plugin: "pnpm-audit", evidence: [] },
    )
    expect(findings[0]?.severity).toBe("high")
  })
})

describe("pnpm-audit integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("pnpm"))("pins the installed binary's version command", () => {
    const result = spawnSync("pnpm", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared =
      manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
