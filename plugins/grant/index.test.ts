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

const report = JSON.stringify({
  run: {
    targets: [
      {
        evaluation: {
          findings: {
            packages: [
              { name: "demo", version: "1.0.0", decision: "deny", licenses: [{ id: "MIT" }] },
            ],
          },
        },
      },
    ],
  },
})

describe("grant adapter", () => {
  it("runs `grant check -o json` with the target after the separator", () => {
    expect(manifest.id).toBe("grant")
    expect(manifest.capabilities).toEqual(["dependencies"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("grant-json")
      expect(manifest.command.argv).toEqual(["grant", "check", "-o", "json", "{target}"])
      expect(withTargetSeparator(manifest.command.argv)).toContain("--")
      expect(manifest.command.exitCodes?.findings).toEqual([0, 1])
    }
  })

  it("wires the grant-json parser", () => {
    const findings = parseOutput("grant-json", report, { plugin: "grant", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "license-deny", severity: "medium" })
  })
})

describe("grant integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("grant"))("pins the installed binary's version command", () => {
    const result = spawnSync("grant", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
