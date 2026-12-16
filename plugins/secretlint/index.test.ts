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

const fixture = JSON.stringify([
  {
    filePath: "src/config.js",
    messages: [
      {
        message: "found AWS Access Key(********): ************************",
        ruleId: "@secretlint/secretlint-rule-aws",
        severity: "warning",
        loc: { start: { line: 4, column: 2 } },
      },
    ],
  },
])

describe("secretlint adapter", () => {
  it("passes an inline JSON config so no target .secretlintrc is loaded", () => {
    expect(manifest.id).toBe("secretlint")
    expect(manifest.capabilities).toEqual(["secrets"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.cwd).toBeUndefined()
      expect(manifest.command.parser).toBe("secretlint-json")
      expect(manifest.command.argv).toContain("--secretlintrcJSON")
      expect(manifest.command.argv).toContain("--no-gitignore")
      expect(manifest.command.argv.some((arg) => arg.includes("secretlint-rule-preset-recommend"))).toBe(true)
      expect(manifest.command.argv).toContain("{target}/**/*")
      expect(withTargetSeparator(manifest.command.argv)).toEqual(manifest.command.argv)
    }
  })

  it("wires the secretlint-json parser with masked messages", () => {
    const findings = parseOutput("secretlint-json", fixture, { plugin: "secretlint", evidence: [] })
    expect(findings[0]).toMatchObject({
      rule: "@secretlint/secretlint-rule-aws",
      severity: "medium",
      file: "src/config.js",
      line: 4,
      column: 2,
    })
    expect(findings[0]?.message).toContain("********")
  })
})

describe("secretlint integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("secretlint"))("pins the installed binary's help command", () => {
    const result = spawnSync("secretlint", ["--help"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
  })
})
