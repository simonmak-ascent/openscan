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

describe("hadolint adapter", () => {
  it("runs in the target directory against its Dockerfile", () => {
    expect(manifest.id).toBe("hadolint")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.cwd).toBe("target")
      expect(manifest.command.argv).toEqual(["hadolint", "--format", "json", "Dockerfile"])
      expect(manifest.command.parser).toBe("hadolint-json")
    }
  })

  it("wires the hadolint-json parser", () => {
    const findings = parseOutput(
      "hadolint-json",
      JSON.stringify([{ file: "Dockerfile", line: 1, code: "DL3008", level: "warning", message: "Pin versions" }]),
      { plugin: "hadolint", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "DL3008", severity: "medium", line: 1 })
  })
})

describe("hadolint integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("hadolint"))("pins the installed binary's version command", () => {
    const result = spawnSync("hadolint", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared = manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
