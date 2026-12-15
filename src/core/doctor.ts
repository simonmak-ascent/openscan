/**
 * The `doctor` report: every known plugin, whether its binary is installed, and what version it
 * is — on top of the registry state and the tool inventory.
 *
 * It never installs anything and never executes an install hint; an absent binary is reported
 * with the hint text, and no version probe is started for it.
 */
import type { Capability, PluginManifest } from "./plugin.ts"
import type { PluginState, RegisteredPlugin } from "./registry.ts"
import { resolveToolVersion, type VersionProbe } from "./tools.ts"

export interface DoctorRow {
  id: string
  name: string
  kind: PluginManifest["kind"]
  state: PluginState
  enabled: boolean
  capabilities: Capability[]
  binaries: string[]
  missingBinaries: string[]
  version: string
  versionSource: "binary" | "manifest"
  installHint?: string
  homepage?: string
}

export function buildDoctorReport(
  plugins: RegisteredPlugin[],
  probe?: VersionProbe,
): DoctorRow[] {
  return plugins
    .map((plugin): DoctorRow => {
      const manifest = plugin.manifest
      const binaries = manifest.requires?.binaries ?? []
      const { version, versionSource } = resolveToolVersion(
        binaries[0],
        manifest.version,
        probe,
      )
      return {
        id: manifest.id,
        name: manifest.name,
        kind: manifest.kind,
        state: plugin.state,
        enabled: plugin.state !== "disabled",
        capabilities: [...manifest.capabilities],
        binaries: [...binaries],
        missingBinaries: [...plugin.missingBinaries],
        version,
        versionSource,
        ...(manifest.install?.hint !== undefined ? { installHint: manifest.install.hint } : {}),
        ...(manifest.links?.homepage !== undefined ? { homepage: manifest.links.homepage } : {}),
      }
    })
    .sort((a, b) => a.id.localeCompare(b.id))
}

export function formatDoctorTable(rows: DoctorRow[]): string {
  const header = ["plugin", "state", "version", "binaries", "install hint"]
  const lines = rows.map((row) => [
    row.id,
    row.state,
    `${row.version} (${row.versionSource})`,
    row.binaries.length > 0 ? row.binaries.join(", ") : "-",
    row.installHint ?? "-",
  ])
  const widths = header.map((title, index) =>
    Math.max(title.length, ...lines.map((line) => line[index]?.length ?? 0)),
  )
  const render = (cells: string[]): string =>
    cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ").trimEnd()
  return [render(header), ...lines.map(render)].join("\n")
}
