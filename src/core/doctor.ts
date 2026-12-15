/**
 * The `doctor` report: every known plugin, whether its binary is installed, and what version it
 * is — on top of the registry state and the tool inventory.
 *
 * It never installs anything and never executes an install hint; an absent binary is reported
 * with the hint text, and no version probe is started for it.
 */
import fs from "node:fs"
import path from "node:path"

import type { Capability, PluginManifest } from "./plugin.ts"
import type { PluginState, RegisteredPlugin } from "./registry.ts"
import { resolveToolVersion, type VersionProbe } from "./tools.ts"

export interface DataAge {
  file: string
  dataDate: string
  days: number
}

/** Plugin ids whose local data can age (vulnerability databases, templates). */
export const DATA_AGE_PLUGINS = ["trivy", "grype", "nuclei"] as const

function dataRoot(pluginId: string, env: NodeJS.ProcessEnv): string | undefined {
  const explicit =
    pluginId === "trivy"
      ? env.TRIVY_CACHE_DIR
      : pluginId === "grype"
        ? env.GRYPE_DB_CACHE_DIR
        : env.NUCLEI_TEMPLATES_DIR
  if (explicit !== undefined && explicit !== "") return explicit
  const xdg = env.XDG_CACHE_HOME
  if (xdg !== undefined && xdg !== "") return path.join(xdg, pluginId)
  const home = env.HOME
  return home !== undefined && home !== "" ? path.join(home, ".cache", pluginId) : undefined
}

/**
 * Best-effort age of a tool's local data, from the mtime of a named candidate file.
 * Never spawns anything; an unexpected layout returns null rather than an error.
 */
export function dataFreshnessFor(
  pluginId: string,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): DataAge | null {
  if (!(DATA_AGE_PLUGINS as readonly string[]).includes(pluginId)) return null
  const root = dataRoot(pluginId, env)
  if (root === undefined) return null
  const candidates: string[] = []
  if (pluginId === "trivy") {
    candidates.push(path.join(root, "db", "metadata.json"), path.join(root, "db", "trivy.db"))
  } else if (pluginId === "grype") {
    candidates.push(path.join(root, "db", "metadata.json"))
    try {
      for (const entry of fs.readdirSync(path.join(root, "db"), { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        candidates.push(
          path.join(root, "db", entry.name, "metadata.json"),
          path.join(root, "db", entry.name, "vulnerability.db"),
        )
      }
    } catch {
      // no db directory: fall through to the candidate list we have
    }
  } else {
    // The image writes the pinned templates tag beside the templates.
    candidates.push(path.join(root, ".openscan-template-version"))
  }
  for (const file of candidates) {
    try {
      const stat = fs.statSync(file)
      if (!stat.isFile()) continue
      const days = Math.max(0, Math.floor((now.getTime() - stat.mtimeMs) / 86_400_000))
      return { file, dataDate: stat.mtime.toISOString(), days }
    } catch {
      continue
    }
  }
  return null
}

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
  /** Age of the tool's local data (trivy, grype, nuclei only), or null when absent. */
  dataAge?: DataAge | null
}

export interface DoctorOptions {
  env?: NodeJS.ProcessEnv
  now?: Date
}

export function buildDoctorReport(
  plugins: RegisteredPlugin[],
  probe?: VersionProbe,
  options: DoctorOptions = {},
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
        ...((DATA_AGE_PLUGINS as readonly string[]).includes(manifest.id)
          ? {
              dataAge: dataFreshnessFor(
                manifest.id,
                options.env ?? process.env,
                options.now ?? new Date(),
              ),
            }
          : {}),
      }
    })
    .sort((a, b) => a.id.localeCompare(b.id))
}

export function formatDoctorTable(rows: DoctorRow[]): string {
  const header = ["plugin", "state", "version", "binaries", "data age", "install hint"]
  const lines = rows.map((row) => [
    row.id,
    row.state,
    `${row.version} (${row.versionSource})`,
    row.binaries.length > 0 ? row.binaries.join(", ") : "-",
    row.dataAge !== undefined && row.dataAge !== null ? `${row.dataAge.days}d` : "-",
    row.installHint ?? "-",
  ])
  const widths = header.map((title, index) =>
    Math.max(title.length, ...lines.map((line) => line[index]?.length ?? 0)),
  )
  const render = (cells: string[]): string =>
    cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ").trimEnd()
  return [render(header), ...lines.map(render)].join("\n")
}
