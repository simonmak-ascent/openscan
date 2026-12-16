import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { withTargetSeparator } from "../../src/core/runner.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("httpx adapter", () => {
  it("uses the attached target form, so no separator is inserted", () => {
    expect(manifest.id).toBe("httpx")
    expect(manifest.kind).toBe("command")
    expect(manifest.requires?.binaries).toContain("httpx")
    expect(manifest.install?.hint).toContain("Python httpx")
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("-u={target}")
      expect(withTargetSeparator(manifest.command.argv)).toEqual(manifest.command.argv)
    }
  })

  it("wires the httpx-jsonl parser", () => {
    const findings = parseOutput(
      "httpx-jsonl",
      JSON.stringify({ url: "https://x.test/", status_code: 200, title: "T", tech: ["nginx"] }),
      { plugin: "httpx", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "httpx", severity: "info", url: "https://x.test/" })
  })
})

describe("httpx integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("httpx"))("probes the Go tool's own version flag", () => {
    const result = spawnSync("httpx", ["-version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
