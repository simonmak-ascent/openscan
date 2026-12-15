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

describe("gitleaks adapter", () => {
  it("carries a valid command manifest that reads the report from stdout, redacted", () => {
    expect(manifest.id).toBe("gitleaks")
    expect(manifest.kind).toBe("command")
    expect(manifest.requires?.binaries).toContain("gitleaks")
    expect(manifest.links?.homepage).toBe("https://gitleaks.io")
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("--source={target}")
      expect(manifest.command.argv).toContain("/dev/stdout")
      expect(manifest.command.argv).toContain("--redact")
    }
  })

  it("wires the gitleaks-json parser without echoing the secret", () => {
    const findings = parseOutput(
      "gitleaks-json",
      JSON.stringify([{ RuleID: "aws-access-token", Description: "AWS", File: "a.ts", StartLine: 2, Secret: "AKIAXXXXXXXXXXXX" }]),
      { plugin: "gitleaks", evidence: [] },
    )
    expect(findings[0]?.rule).toBe("aws-access-token")
    expect(findings[0]?.severity).toBe("high")
    expect(JSON.stringify(findings)).not.toContain("AKIAXXXXXXXXXXXX")
  })
})

describe("gitleaks integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("gitleaks"))("pins the installed binary's version command", () => {
    const result = spawnSync("gitleaks", ["version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared =
      manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
