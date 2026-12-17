import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { spawnSync } from "node:child_process"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"
import { binaryAvailable } from "../../src/core/registry.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("kubeconform adapter", () => {
  it("declares an iac path adapter with bundled assets", () => {
    expect(manifest.id).toBe("kubeconform")
    expect(manifest.capabilities).toEqual(["iac"])
    expect(manifest.targets).toEqual(["path"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("kubeconform-json")
      expect(manifest.command.argv.some((arg) => arg.includes("{pluginDir}/assets/"))).toBe(true)
      expect(manifest.command.argv).toContain("-strict")
    }
  })

  it("parses a captured invalid resource through the kubeconform-json parser", () => {
    const findings = parseOutput(
      "kubeconform-json",
      JSON.stringify({ resources: [{ filename: "bad.yaml", kind: "Pod", name: "bad", status: "statusInvalid", msg: "schema" }], summary: {} }),
      { plugin: "kubeconform", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "k8s-invalid", severity: "medium", file: "bad.yaml" })
  })
})

describe("kubeconform integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("kubeconform"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("kubeconform", ["-v"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
