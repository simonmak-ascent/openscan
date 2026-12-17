import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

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
})
