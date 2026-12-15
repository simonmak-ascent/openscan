import { describe, expect, it } from "vitest"

import { buildDoctorReport, formatDoctorTable } from "./doctor.ts"
import type { RegisteredPlugin } from "./registry.ts"
import { PluginManifestSchema } from "./schema.ts"

function plugin(
  id: string,
  state: RegisteredPlugin["state"],
  extra: Record<string, unknown> = {},
): RegisteredPlugin {
  const manifest = PluginManifestSchema.parse({
    schemaVersion: 1,
    id,
    name: `Tool ${id}`,
    version: "1.2.3",
    description: "fixture",
    kind: "command",
    capabilities: ["sast"],
    targets: ["path"],
    requires: { binaries: [id] },
    install: { hint: `install ${id}` },
    links: { homepage: "https://example.test", license: "MIT" },
    command: { argv: [id, "{target}"], parser: "sarif" },
    ...extra,
  })
  return {
    manifest,
    dir: `/tmp/${id}`,
    state,
    missingBinaries: state === "unavailable" ? [id] : [],
  }
}

describe("buildDoctorReport", () => {
  it("sorts rows by id and carries state, version, binaries and the install hint", () => {
    const rows = buildDoctorReport(
      [
        plugin("z-tool", "available", { requires: { binaries: ["node"] } }),
        plugin("a-tool", "disabled"),
      ],
      () => "9.9.9",
    )
    expect(rows.map((row) => row.id)).toEqual(["a-tool", "z-tool"])
    expect(rows[0]).toMatchObject({ state: "disabled", enabled: false, installHint: "install a-tool" })
    expect(rows[1]).toMatchObject({ state: "available", enabled: true, version: "9.9.9", versionSource: "binary" })
    expect(rows[1]?.binaries).toEqual(["node"])
    expect(rows[1]?.homepage).toBe("https://example.test")
  })

  it("never probes an absent binary", () => {
    let calls = 0
    const rows = buildDoctorReport([plugin("ghost-tool", "unavailable")], () => {
      calls += 1
      return "should-not-happen"
    })
    expect(calls).toBe(0)
    expect(rows[0]).toMatchObject({ state: "unavailable", version: "1.2.3", versionSource: "manifest", missingBinaries: ["ghost-tool"] })
  })

  it("formats a table with a header naming plugin, state, version and binaries", () => {
    const text = formatDoctorTable(buildDoctorReport([plugin("demo", "available")], () => "1.0"))
    expect(text.split("\n")[0]).toContain("plugin")
    expect(text).toContain("state")
    expect(text).toContain("version")
    expect(text).toContain("binaries")
  })
})
