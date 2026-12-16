import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { parseZap } from "../../src/core/parsers/zap.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("zap-full adapter", () => {
  it("is an exclusive URL-only DAST code plugin requiring ZAP and Java", () => {
    expect(manifest.id).toBe("zap-full")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["url"])
    expect(manifest.exclusive).toBe(true)
    expect(manifest.kind).toBe("code")
    if (manifest.kind === "code") {
      expect(manifest.entry).toBe("./index.ts")
      expect(fs.existsSync(path.join(import.meta.dirname, "index.ts"))).toBe(true)
    }
    expect(manifest.requires?.binaries).toEqual(
      expect.arrayContaining(["zap-full-scan.py", "java"]),
    )
  })

  it("parses a ZAP JSON report through the shared parser", () => {
    const findings = parseZap(
      JSON.stringify({
        site: [
          {
            alerts: [
              {
                pluginid: "40012",
                alert: "Cross Site Scripting (Reflected)",
                riskcode: "3",
                cweid: "79",
                instances: [{ uri: "http://127.0.0.1:8099/?q=1" }],
              },
            ],
          },
        ],
      }),
    )
    expect(findings[0]).toMatchObject({
      rule: "40012",
      severity: "high",
      cwe: ["CWE-79"],
      url: "http://127.0.0.1:8099/?q=1",
    })
  })
})

describe("zap-full integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("zap-full-scan.py"))("prints help and exits 0", () => {
    const result = spawnSync("zap-full-scan.py", ["-h"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
