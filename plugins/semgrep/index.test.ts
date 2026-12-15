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

describe("semgrep adapter", () => {
  it("carries a valid manifest with its binary and install hint", () => {
    expect(manifest.id).toBe("semgrep")
    expect(manifest.kind).toBe("command")
    expect(manifest.requires?.binaries).toContain("semgrep")
    expect(manifest.install?.hint).toBeTruthy()
  })

  it("wires the semgrep-json parser", () => {
    const findings = parseOutput(
      "semgrep-json",
      JSON.stringify({
        results: [
          {
            check_id: "r",
            path: "a.ts",
            start: { line: 1 },
            extra: { severity: "ERROR", message: "m", metadata: { cwe: ["CWE-79"] } },
          },
        ],
      }),
      { plugin: "semgrep", evidence: [] },
    )
    expect(findings[0]?.severity).toBe("high")
    expect(findings[0]?.cwe).toEqual(["CWE-79"])
  })
})

describe("semgrep integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("semgrep"))("pins the installed binary's version command", () => {
    const result = spawnSync("semgrep", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared =
      manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
