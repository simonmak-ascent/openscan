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

describe("katana adapter", () => {
  it("is a URL DAST adapter with a bounded rate and attached target", () => {
    expect(manifest.id).toBe("katana")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["url"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("katana-jsonl")
      expect(manifest.command.argv).toContain("-rl")
      expect(manifest.command.argv).toContain("-u={target}")
    }
  })

  it("wires the katana-jsonl parser to one inventory finding", () => {
    const findings = parseOutput(
      "katana-jsonl",
      JSON.stringify({ request: { method: "GET", endpoint: "http://127.0.0.1/" } }),
      { plugin: "katana", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "endpoint-inventory", severity: "info" })
  })
})

describe("katana integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("katana"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("katana", ["-version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
