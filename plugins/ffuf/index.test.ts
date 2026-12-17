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

describe("ffuf adapter", () => {
  it("is a URL DAST adapter with a rate limit, a match filter and a bundled wordlist", () => {
    expect(manifest.id).toBe("ffuf")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["url"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("-rate")
      expect(manifest.command.argv).toContain("-mc")
      expect(manifest.command.argv).toContain("{pluginDir}/assets/params.txt")
      expect(fs.existsSync(path.join(import.meta.dirname, "assets", "params.txt"))).toBe(true)
    }
  })

  it("wires the ffuf-jsonl parser", () => {
    const findings = parseOutput(
      "ffuf-jsonl",
      JSON.stringify({ input: { FUZZ: "YWRtaW4=" }, status: 403, length: 12, url: "http://127.0.0.1/admin" }),
      { plugin: "ffuf", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "http-403", severity: "low", url: "http://127.0.0.1/admin" })
  })
})

describe("ffuf integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("ffuf"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("ffuf", ["-V"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
