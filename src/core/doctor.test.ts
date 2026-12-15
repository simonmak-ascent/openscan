import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { buildDoctorReport, dataFreshnessFor, formatDoctorTable } from "./doctor.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-doctor-data-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("data age", () => {
  const now = new Date("2026-12-15T12:00:00Z")
  const ago = (days: number): Date => new Date(now.getTime() - days * 86_400_000)

  it("data age: reads the trivy metadata mtime, clamped and floored", () => {
    const dir = tempDir()
    const file = path.join(dir, "db", "metadata.json")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "{}")
    fs.utimesSync(file, ago(3.7), ago(3.7))
    const age = dataFreshnessFor("trivy", { TRIVY_CACHE_DIR: dir }, now)
    expect(age?.file).toBe(file)
    expect(age?.days).toBe(3)
    expect(dataFreshnessFor("trivy", { XDG_CACHE_HOME: dir }, now)).toBeNull()
  })

  it("data age: falls back to a grype database inside a versioned subdirectory", () => {
    const dir = tempDir()
    const file = path.join(dir, "db", "v6", "vulnerability.db")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "db")
    fs.utimesSync(file, ago(1), ago(1))
    expect(dataFreshnessFor("grype", { GRYPE_DB_CACHE_DIR: dir }, now)?.days).toBe(1)
  })

  it("data age: reads the nuclei templates marker", () => {
    const dir = tempDir()
    const file = path.join(dir, ".openscan-template-version")
    fs.writeFileSync(file, "v10.5.4\n")
    fs.utimesSync(file, ago(0.2), ago(0.2))
    expect(dataFreshnessFor("nuclei", { NUCLEI_TEMPLATES_DIR: dir }, now)?.days).toBe(0)
  })

  it("data age: absent layouts return null and a future mtime clamps to 0", () => {
    const dir = tempDir()
    expect(dataFreshnessFor("trivy", { TRIVY_CACHE_DIR: dir }, now)).toBeNull()
    const file = path.join(dir, "db", "metadata.json")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "{}")
    fs.utimesSync(file, new Date(now.getTime() + 86_400_000), new Date(now.getTime() + 86_400_000))
    expect(dataFreshnessFor("trivy", { TRIVY_CACHE_DIR: dir }, now)?.days).toBe(0)
    expect(dataFreshnessFor("semgrep", { TRIVY_CACHE_DIR: dir }, now)).toBeNull()
  })

  it("data age: an explicitly set variable wins with no fallback", () => {
    const dir = tempDir()
    const fallback = tempDir()
    const file = path.join(fallback, "db", "metadata.json")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "{}")
    expect(dataFreshnessFor("trivy", { TRIVY_CACHE_DIR: dir, XDG_CACHE_HOME: fallback }, now)).toBeNull()
  })

  it("data age: rows carry the field and the table prints it, without spawning a probe", () => {
    const dir = tempDir()
    const file = path.join(dir, "db", "metadata.json")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "{}")
    fs.utimesSync(file, ago(5), ago(5))
    const rows = buildDoctorReport([plugin("trivy", "available")], () => "1", {
      env: { TRIVY_CACHE_DIR: dir },
      now,
    })
    expect(rows[0]?.dataAge?.days).toBe(5)
    expect(formatDoctorTable(rows)).toContain("data age")
    expect(formatDoctorTable(rows)).toContain("5d")
    const other = buildDoctorReport([plugin("semgrep", "available")], () => "1", { env: {}, now })
    expect(other[0]?.dataAge).toBeUndefined()
  })
})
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
