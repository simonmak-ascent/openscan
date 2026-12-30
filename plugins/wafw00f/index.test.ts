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

describe("wafw00f adapter", () => {
  it("puts every flag before the explicit -- target and writes JSON to stdout", () => {
    expect(manifest.id).toBe("wafw00f")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      const argv = manifest.command.argv
      expect(argv.indexOf("-o")).toBeLessThan(argv.indexOf("--"))
      expect(argv[argv.indexOf("--") + 1]).toBe("{target}")
      expect(argv[argv.indexOf("-o") + 1]).toBe("-")
      expect(argv).not.toContain("/dev/stdout")
    }
  })

  it("wires the wafw00f-json parser", () => {
    const findings = parseOutput(
      "wafw00f-json",
      JSON.stringify([{ url: "https://x.test", detected: true, firewall: "Cloudflare" }]),
      { plugin: "wafw00f", evidence: [] },
    )
    expect(findings[0]?.rule).toBe("wafw00f-detected")
  })

  it("parses the JSON array followed by a trailing newline", () => {
    const findings = parseOutput(
      "wafw00f-json",
      `${JSON.stringify([{ url: "https://x.test", detected: true, firewall: "Cloudflare" }])}\n`,
      { plugin: "wafw00f", evidence: [] },
    )
    expect(findings).toHaveLength(1)
    expect(findings[0]?.rule).toBe("wafw00f-detected")
  })
})

describe("wafw00f integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("wafw00f"))("prints its help", () => {
    const result = spawnSync("wafw00f", ["-h"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
