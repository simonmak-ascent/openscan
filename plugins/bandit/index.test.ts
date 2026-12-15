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

describe("bandit adapter", () => {
  it("carries a valid manifest with its binary, argv, links and hint", () => {
    expect(manifest.id).toBe("bandit")
    expect(manifest.kind).toBe("command")
    expect(manifest.requires?.binaries).toContain("bandit")
    expect(manifest.links?.homepage).toBe("https://bandit.readthedocs.io")
    if (manifest.kind === "command") {
      expect(withTargetSeparator(manifest.command.argv)).toEqual([
        "bandit",
        "-r",
        "-f",
        "json",
        "-q",
        "--",
        "{target}",
      ])
      expect(manifest.command.exitCodes?.findings).toEqual([0, 1])
    }
  })

  it("wires the bandit-json parser without copying source code", () => {
    const findings = parseOutput(
      "bandit-json",
      JSON.stringify({
        results: [
          { test_id: "B602", issue_severity: "HIGH", issue_text: "shell=True", filename: "a.py", line_number: 2 },
        ],
      }),
      { plugin: "bandit", evidence: [] },
    )
    expect(findings[0]?.severity).toBe("high")
    expect(findings[0]?.rule).toBe("B602")
  })
})

describe("bandit integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("bandit"))("pins the installed binary's version command", () => {
    const result = spawnSync("bandit", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared = manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
