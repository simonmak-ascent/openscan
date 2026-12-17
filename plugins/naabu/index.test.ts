import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("naabu adapter", () => {
  it("is a host DAST adapter with a connect scan and a bounded rate", () => {
    expect(manifest.id).toBe("naabu")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["host"])
    expect(manifest.kind).toBe("command")
    if (manifest.kind === "command") {
      expect(manifest.command.parser).toBe("naabu-jsonl")
      expect(manifest.command.argv).toContain("-scan-type")
      expect(manifest.command.argv).toContain("-rate")
      expect(manifest.command.argv).toContain("-host={host}")
      expect(manifest.command.argv).toContain("-duc")
    }
  })

  it("wires the naabu-jsonl parser", () => {
    const findings = parseOutput(
      "naabu-jsonl",
      JSON.stringify({ ip: "127.0.0.1", port: 3000, protocol: "tcp", tls: false }),
      { plugin: "naabu", evidence: [] },
    )
    expect(findings[0]).toMatchObject({ rule: "open-port-3000", severity: "info" })
  })
})
