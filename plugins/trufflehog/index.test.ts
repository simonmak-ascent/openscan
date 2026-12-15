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

describe("trufflehog adapter", () => {
  it("carries a valid manifest with --fail and exit codes [0, 183]", () => {
    expect(manifest.id).toBe("trufflehog")
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("--fail")
      expect(manifest.command.argv).toContain("--no-verification")
      expect(manifest.command.exitCodes?.findings).toEqual([0, 183])
      expect(manifest.command.parser).toBe("trufflehog-jsonl")
    }
  })

  it("wires the trufflehog-jsonl parser without echoing a raw secret", () => {
    const findings = parseOutput(
      "trufflehog-jsonl",
      `${JSON.stringify({ DetectorName: "Github", Verified: true, Raw: "ghp_VERYSECRETVALUE", Redacted: "ghp_***" })}\n`,
      { plugin: "trufflehog", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "Github", severity: "critical" })
    expect(JSON.stringify(findings)).not.toContain("ghp_VERYSECRETVALUE")
  })
})

describe("trufflehog integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("trufflehog"))("pins the installed binary's version command", () => {
    const result = spawnSync("trufflehog", ["--version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared = manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
