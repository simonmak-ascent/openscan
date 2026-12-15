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

describe("zap-baseline adapter", () => {
  it("is an exclusive URL-only DAST adapter with the attached-target argv", () => {
    expect(manifest.id).toBe("zap-baseline")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["url"])
    expect(manifest.exclusive).toBe(true)
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("-t{target}")
      expect(withTargetSeparator(manifest.command.argv)).toEqual([
        "zap-baseline.py",
        "-J",
        "/dev/stdout",
        "-t{target}",
      ])
      expect(manifest.command.exitCodes?.findings).toEqual([0, 1, 2])
    }
  })

  it("wires the zap-json parser with string riskcode/cweid", () => {
    const findings = parseOutput(
      "zap-json",
      JSON.stringify({
        site: [{ alerts: [{ pluginid: "1", alert: "Header missing", riskcode: "1", cweid: "693", instances: [{ uri: "http://127.0.0.1/" }] }] }],
      }),
      { plugin: "zap-baseline", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "1", severity: "low", cwe: ["CWE-693"] })
  })
})

describe("zap-baseline integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("zap-baseline.py"))("pins the installed script's help command", () => {
    // zap-baseline.py does not implement --version; -h exits 0.
    const result = spawnSync("zap-baseline.py", ["-h"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared = manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
