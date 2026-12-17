import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { withTargetSeparator } from "../../src/core/runner.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

const sarif = JSON.stringify({
  $schema: "https://json.schemastore.org/sarif-2.1.0.json",
  runs: [
    {
      tool: { driver: { name: "kubera", rules: [{ id: "github-pat", shortDescription: { text: "GitHub PAT" } }] } },
      results: [
        {
          ruleId: "github-pat",
          level: "error",
          message: { text: "GitHub Personal Access Token found (redacted)" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "leak.js" }, region: { startLine: 1 } } }],
        },
      ],
    },
  ],
})

describe("kubera adapter", () => {
  it("scans a path as SARIF with the target after the separator and no --verify", () => {
    expect(manifest.id).toBe("kubera")
    expect(manifest.capabilities).toEqual(["secrets"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("sarif")
      expect(manifest.command.argv).not.toContain("--verify")
      expect(manifest.command.argv).not.toContain("--only-verified")
      const separated = withTargetSeparator(manifest.command.argv)
      expect(separated.slice(-2)).toEqual(["--", "{target}"])
    }
  })

  it("parses a Kubera SARIF finding", () => {
    const findings = parseOutput("sarif", sarif, { plugin: "kubera", evidence: [] })
    expect(findings[0]).toMatchObject({ rule: "github-pat", severity: "high", file: "leak.js", line: 1 })
  })
})

describe("kubera integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("kubera"))("pins the installed binary's help command", () => {
    const result = spawnSync("kubera", ["--help"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })

  it.skipIf(!binaryAvailable("kubera"))("redacts the secret from a real SARIF run", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-kubera-int-"))
    const token = `ghp_${"A".repeat(36)}`
    fs.writeFileSync(path.join(dir, "leak.js"), `const k = "${token}"\n`)
    const result = spawnSync("kubera", ["scan", "fs", "-f", "sarif", dir], {
      encoding: "utf8",
      timeout: 120_000,
    })
    fs.rmSync(dir, { recursive: true, force: true })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    const findings = parseOutput("sarif", result.stdout, { plugin: "kubera", evidence: [] })
    expect(JSON.stringify(findings)).not.toContain(token)
  })
})
