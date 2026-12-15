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

describe("njsscan adapter", () => {
  it("carries a valid manifest with a safe argv", () => {
    expect(manifest.id).toBe("njsscan")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("njsscan-json")
      expect(withTargetSeparator(manifest.command.argv)).toEqual([
        "njsscan",
        "--json",
        "--",
        "{target}",
      ])
    }
  })

  it("wires the njsscan-json parser", () => {
    const findings = parseOutput(
      "njsscan-json",
      JSON.stringify({
        nodejs: {
          express_xss: {
            metadata: { severity: "ERROR", cwe: "CWE-79", description: "XSS" },
            files: [{ file_path: "a.js", match_lines: [3, 3] }],
          },
        },
        templates: {},
      }),
      { plugin: "njsscan", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "express_xss", severity: "high", line: 3 })
  })
})

describe("njsscan integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("njsscan"))("pins the installed binary's version command", () => {
    const result = spawnSync("njsscan", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared = manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
