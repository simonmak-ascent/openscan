/**
 * The tool inventory: who produced a finding, at what version, and where the tool lives.
 *
 * Version resolution probes the binary's version flag (5 s, the runner's allowlisted environment,
 * a neutral working directory); it searches stdout then stderr for the first ANSI-stripped line
 * carrying a `major.minor` version (capped at 120 chars). When the binary is absent it never
 * spawns and falls back to the manifest's own version. The probe is injectable so tests never
 * start a process.
 */
import { spawnSync } from "node:child_process"
import os from "node:os"

import type { Capability, PluginManifest } from "./plugin.ts"
import { binaryAvailable, type RegisteredPlugin } from "./registry.ts"
import { childEnv } from "./run/exec.ts"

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

const PROBE_TIMEOUT_MS = 5_000
const VERSION_MAX = 120
const ANSI = /\u001b(?:\[[0-9;?]*[A-Za-z]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g
const VERSION_LIKE = /\b\d+\.\d+/

/** Binaries whose version flag is not `--version` (measured against the installed tool). */
export const VERSION_PROBE_ARGS: Record<string, string[]> = {
  ffuf: ["-V"],
  kics: ["version"],
  "kube-score": ["version"],
  kubeconform: ["-v"],
  kubescape: ["version"],
  naabu: ["-version"],
  nikto: ["-Version"],
}

/** The argv for one binary's version probe. */
export function probeArgs(binary: string): string[] {
  return VERSION_PROBE_ARGS[binary] ?? ["--version"]
}

/** The probe's environment: the runner's allowlist plus the semgrep version-check opt-out. */
export function probeEnv(): Record<string, string> {
  return { ...childEnv(), SEMGREP_ENABLE_VERSION_CHECK: "0" }
}

/** The first version-looking line in stdout then stderr, ANSI-stripped and capped. */
export function parseProbeVersion(stdout: string, stderr: string): string | undefined {
  for (const stream of [stdout, stderr]) {
    for (const raw of stream.split(/\r?\n/)) {
      const line = raw.replace(ANSI, "").trim()
      if (line !== "" && VERSION_LIKE.test(line)) return line.slice(0, VERSION_MAX)
    }
  }
  return undefined
}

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

/** Default probe: one spawn per binary per process, allowlisted env, neutral cwd, no shell. */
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
  const result = spawnSync(binary, probeArgs(binary), {
    timeout: PROBE_TIMEOUT_MS,
    encoding: "utf8",
    cwd: os.tmpdir(),
    env: probeEnv(),
  })
  if (result.error !== undefined || result.status !== 0) return undefined
  return parseProbeVersion(`${result.stdout ?? ""}`, `${result.stderr ?? ""}`)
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
