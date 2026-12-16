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

const gitReport = JSON.stringify([
  {
    RuleID: "github-pat",
    Description: "Uncovered a GitHub Personal Access Token",
    StartLine: 1,
    EndLine: 1,
    StartColumn: 12,
    EndColumn: 51,
    Match: "REDACTED",
    Secret: "REDACTED",
    File: "leak.js",
  },
])

describe("gitleaks-git adapter", () => {
  it("is a second manifest on the existing gitleaks binary with --redact and a long timeout", () => {
    expect(manifest.id).toBe("gitleaks-git")
    expect(manifest.capabilities).toEqual(["secrets"])
    expect(manifest.requires?.binaries).toEqual(["gitleaks"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("gitleaks-json")
      expect(manifest.command.argv).toContain("git")
      expect(manifest.command.argv).toContain("--redact")
      expect(manifest.command.exitCodes?.findings).toEqual([0])
      expect(manifest.command.timeoutMs).toBe(300000)
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated[separated.length - 2]).toBe("--")
      expect(separated[separated.length - 1]).toBe("{target}")
    }
  })

  it("reuses the gitleaks-json parser and never echoes the secret", () => {
    const findings = parseOutput("gitleaks-json", gitReport, {
      plugin: "gitleaks-git",
      evidence: [],
    })
    expect(findings[0]).toMatchObject({ rule: "github-pat", severity: "high", file: "leak.js", line: 1 })
    expect(JSON.stringify(findings)).not.toContain("REDACTED")
  })
})

describe("gitleaks-git integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("gitleaks"))("pins the installed binary's version command", () => {
    const result = spawnSync("gitleaks", ["version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
