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

describe("gobuster adapter", () => {
  it("is a URL DAST adapter with an attached target, a bundled wordlist and a finite long timeout", () => {
    expect(manifest.id).toBe("gobuster")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["url"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("gobuster-text")
      expect(manifest.command.argv).toContain("-u={target}")
      expect(manifest.command.argv).toContain("--delay")
      expect(manifest.command.argv).toContain("-t")
      expect(manifest.command.argv).toContain("{pluginDir}/assets/dirs.txt")
      expect(manifest.command.timeoutMs).toBe(7200000)
      expect(manifest.command.argv).toContain("--timeout")
    }
  })

  it("wires the gobuster-text parser", () => {
    const findings = parseOutput("gobuster-text", "debug                (Status: 403) [Size: 105]\n", {
      plugin: "gobuster",
      evidence: [],
    })
    expect(findings[0]).toMatchObject({ rule: "http-403", severity: "low", file: "debug" })
  })
})

describe("gobuster integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("gobuster"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("gobuster", ["version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
