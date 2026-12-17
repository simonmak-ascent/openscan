import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseOutput } from "../../src/core/parsers/index.ts"

import { parseZap } from "../../src/core/parsers/zap.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("zap-baseline adapter", () => {
  it("is an exclusive URL-only DAST code plugin", () => {
    expect(manifest.id).toBe("zap-baseline")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["url"])
    expect(manifest.exclusive).toBe(true)
    expect(manifest.kind).toBe("code")
    if (manifest.kind === "code") {
      expect(manifest.entry).toBe("./index.ts")
      expect(fs.existsSync(path.join(import.meta.dirname, "index.ts"))).toBe(true)
    }
  })

  it("parses a ZAP JSON report with string riskcode/cweid", () => {
    const findings = parseZap(
      JSON.stringify({
        site: [
          {
            alerts: [
              {
                pluginid: "1",
                alert: "Header missing",
                riskcode: "1",
                cweid: "693",
                instances: [{ uri: "http://127.0.0.1/" }],
              },
            ],
          },
        ],
      }),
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
  })
})

describe("zap-baseline parser wiring", () => {
  it("parses a ZAP alert through the registered zap-json parser", () => {
    const findings = parseOutput(
      "zap-json",
      JSON.stringify({ site: [{ alerts: [{ pluginid: "10038", alert: "CSP header not set", riskcode: "2", cweid: "693", instances: [{ uri: "http://127.0.0.1:8099/" }] }] }] }),
      { plugin: "zap-baseline", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "10038", severity: "medium", cwe: ["CWE-693"] })
  })
})
