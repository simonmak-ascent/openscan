/**
 * The tool inventory: who produced a finding, at what version, and where the tool lives.
 *
 * Version resolution probes `<binary> --version` (3 s, PATH-only environment, first line capped
 * at 120 chars); when the binary is absent it never spawns and falls back to the manifest's own
 * version. The probe is injectable so tests never start a process.
 */
import { spawnSync } from "node:child_process"

import type { Capability, PluginManifest } from "./plugin.ts"
import { binaryAvailable, type RegisteredPlugin } from "./registry.ts"

export interface ToolInfo {
  id: string
  name: string
  version: string
  versionSource: "binary" | "manifest"
  homepage?: string
  repository?: string
  license?: string
  capabilities: Capability[]
  installUrl?: string
  valueAdd?: string
}

export type VersionProbe = (binary: string) => string | undefined

const PROBE_TIMEOUT_MS = 3_000
const VERSION_MAX = 120

const probeCache = new Map<string, string | undefined>()
const probeStats = { hits: 0, misses: 0 }

/** The default probe's cache counters (process lifetime; an injected probe is never cached). */
export function probeCacheStats(): { hits: number; misses: number } {
  return { ...probeStats }
}

export function clearProbeCache(): void {
  probeCache.clear()
  probeStats.hits = 0
  probeStats.misses = 0
}

/** Default probe: one spawn per binary per process, PATH only, no shell. */
export const probeVersion: VersionProbe = (binary) => {
  if (probeCache.has(binary)) {
    probeStats.hits += 1
    return probeCache.get(binary)
  }
  probeStats.misses += 1
  const value = probeUncached(binary)
  probeCache.set(binary, value)
  return value
}

function probeUncached(binary: string): string | undefined {
  if (!binaryAvailable(binary)) return undefined
  const result = spawnSync(binary, ["--version"], {
    timeout: PROBE_TIMEOUT_MS,
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "" },
  })
  if (result.error !== undefined || result.status !== 0) return undefined
  const first = `${result.stdout ?? ""}`.split("\n")[0]?.trim() ?? ""
  return first === "" ? undefined : first.slice(0, VERSION_MAX)
}

export function resolveToolVersion(
  binary: string | undefined,
  manifestVersion: string,
  probe: VersionProbe = probeVersion,
): { version: string; versionSource: "binary" | "manifest" } {
  if (binary === undefined || !binaryAvailable(binary)) {
    return { version: manifestVersion, versionSource: "manifest" }
  }
  const probed = probe(binary)
  return probed === undefined
    ? { version: manifestVersion, versionSource: "manifest" }
    : { version: probed, versionSource: "binary" }
}

export function toolInfoOf(plugin: RegisteredPlugin, probe: VersionProbe = probeVersion): ToolInfo {
  const manifest: PluginManifest = plugin.manifest
  const binary = manifest.requires?.binaries?.[0]
  const { version, versionSource } = resolveToolVersion(binary, manifest.version, probe)
  const links = manifest.links
  return {
    id: manifest.id,
    name: manifest.name,
    version,
    versionSource,
    ...(links?.homepage !== undefined ? { homepage: links.homepage } : {}),
    ...(links?.repository !== undefined ? { repository: links.repository } : {}),
    ...(links?.license !== undefined ? { license: links.license } : {}),
    capabilities: [...manifest.capabilities],
    ...(manifest.install?.url !== undefined ? { installUrl: manifest.install.url } : {}),
    ...(manifest.valueAdd !== undefined
      ? { valueAdd: manifest.valueAdd }
      : { valueAdd: manifest.description }),
  }
}

/** Sorted by id so the same plugins always produce the same report section. */
export function buildToolInventory(
  plugins: RegisteredPlugin[],
  probe: VersionProbe = probeVersion,
): ToolInfo[] {
  return plugins
    .map((plugin) => toolInfoOf(plugin, probe))
    .sort((a, b) => a.id.localeCompare(b.id))
}
