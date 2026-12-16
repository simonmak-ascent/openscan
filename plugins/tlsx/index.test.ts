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

describe("tlsx adapter", () => {
  it("targets a host and asks for JSONL", () => {
    expect(manifest.id).toBe("tlsx")
    expect(manifest.targets).toEqual(["host"])
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toEqual(["tlsx", "-u={host}", "-json", "-silent", "-duc"])
      expect(manifest.command.parser).toBe("tlsx-jsonl")
    }
  })

  it("wires the tlsx-jsonl parser", () => {
    const findings = parseOutput(
      "tlsx-jsonl",
      `${JSON.stringify({ host: "x.test", port: 443, tls_version: "tls13", expired: true })}\n`,
      { plugin: "tlsx", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "tlsx-expired", severity: "high" })
  })
})

describe("tlsx integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("tlsx"))("prints its version", () => {
    const result = spawnSync("tlsx", ["-version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
