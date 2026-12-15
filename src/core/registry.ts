/**
 * Discovers plugins, validates their manifests and decides availability.
 *
 * A plugin is a directory containing `plugin.json`. Nothing is installed and nothing is spawned
 * here: a missing binary marks the plugin `unavailable` (the runner later reports it), and a
 * plugin that is not enabled is `disabled` and never run.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"

import type { LoadedConfig } from "./config.ts"
import { builtinPluginsDir, pluginDirs } from "./config.ts"
import type { PluginManifest } from "./plugin.ts"
import { PluginManifestSchema } from "./schema.ts"

export const MANIFEST_FILENAME = "plugin.json"

/** What the design calls `available | unavailable | disabled`. */
export type PluginState = "available" | "unavailable" | "disabled"

export interface RegisteredPlugin {
  manifest: PluginManifest
  /** Absolute plugin directory. */
  dir: string
  state: PluginState
  /** Binaries named by `requires.binaries` that are not on PATH. */
  missingBinaries: string[]
  /** `entry` of a code plugin that does not exist on disk. */
  missingEntry?: string
}

export interface RegistryOptions {
  dirs: string[]
  enable: string[]
  disable: string[]
  /** plugin id → directory that wins a duplicate. */
  override?: Record<string, string>
  /** PATH used for the binary check; defaults to `process.env.PATH`. */
  pathEnv?: string
}

export interface Registry {
  plugins: RegisteredPlugin[]
  byId(id: string): RegisteredPlugin | undefined
  /** Available plugins, in discovery order. */
  runnable(): RegisteredPlugin[]
}

export class RegistryError extends Error {}

export function binaryAvailable(binary: string, pathEnv = process.env.PATH ?? ""): boolean {
  if (binary.includes("/")) return executable(binary)
  return pathEnv.split(path.delimiter).some((dir) => dir !== "" && executable(path.join(dir, binary)))
}

function executable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

function readManifest(file: string): PluginManifest {
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch (error) {
    throw new RegistryError(`${file}: cannot read manifest (${String(error)})`)
  }
  const declared =
    raw !== null && typeof raw === "object" ? (raw as { schemaVersion?: unknown }).schemaVersion : undefined
  if (declared !== 1) {
    const id = (raw as { id?: unknown } | null)?.id ?? path.basename(path.dirname(file))
    throw new RegistryError(
      `${file}: plugin ${String(id)} declares schemaVersion ${String(declared)}; core supports exactly 1`,
    )
  }
  const parsed = PluginManifestSchema.safeParse(raw)
  if (!parsed.success) throw new RegistryError(`${file}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

/** Every `plugin.json` directly under each directory, in stable order. */
export function discoverManifests(dirs: string[]): { manifest: PluginManifest; dir: string }[] {
  const found: { manifest: PluginManifest; dir: string }[] = []
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(dir, entry.name))
      .sort()
    for (const pluginDir of entries) {
      const file = path.join(pluginDir, MANIFEST_FILENAME)
      if (!fs.existsSync(file)) continue
      found.push({ manifest: readManifest(file), dir: pluginDir })
    }
  }
  return found
}

/**
 * Which plugin directories to search: the bundled plugins are prepended unless the configured
 * dirs already include them. A compiled build's bundled dir (`<repo>/dist/plugins`) is treated as
 * the same plugins as its source sibling (`<repo>/plugins`), so the built CLI running inside a
 * checkout does not discover every plugin twice.
 */
export function resolvePluginDirs(configured: string[], bundled: string): string[] {
  const normalized = path.resolve(bundled)
  const sourceSibling =
    path.basename(path.dirname(normalized)) === "dist"
      ? path.resolve(path.dirname(path.dirname(normalized)), "plugins")
      : undefined
  const isBundled = (dir: string): boolean => {
    const resolved = path.resolve(dir)
    return resolved === normalized || (sourceSibling !== undefined && resolved === sourceSibling)
  }
  return configured.some(isBundled) ? configured : [bundled, ...configured]
}

/** Registry from a loaded config, with optional enable/disable overrides (e.g. `--plugin`). */
export function registryFromConfig(
  loaded: LoadedConfig,
  overrides: { enable?: string[]; disable?: string[] } = {},
): Registry {
  const dirs = resolvePluginDirs(pluginDirs(loaded), builtinPluginsDir())
  const override = Object.fromEntries(
    Object.entries(loaded.config.plugins.override).map(([id, dir]) => [
      id,
      path.resolve(loaded.root, dir),
    ]),
  )
  return buildRegistry({
    dirs,
    enable: overrides.enable ?? loaded.config.plugins.enable,
    disable: overrides.disable ?? loaded.config.plugins.disable,
    override,
  })
}

export function buildRegistry(options: RegistryOptions): Registry {
  const discovered = discoverManifests(options.dirs)
  const byDir = new Map(discovered.map((item) => [path.resolve(item.dir), item]))
  const chosen = new Map<string, { manifest: PluginManifest; dir: string }>()
  for (const item of discovered) {
    const existing = chosen.get(item.manifest.id)
    if (!existing) {
      chosen.set(item.manifest.id, item)
      continue
    }
    const overrideDir = options.override?.[item.manifest.id]
    if (overrideDir === undefined) {
      throw new RegistryError(
        `duplicate plugin id ${item.manifest.id}: ${existing.dir} and ${item.dir} (name one in plugins.override)`,
      )
    }
    const winner = byDir.get(path.resolve(options.override?.[item.manifest.id] ?? ""))
    if (!winner) {
      throw new RegistryError(
        `plugins.override for ${item.manifest.id} names ${overrideDir}, which holds no plugin`,
      )
    }
    chosen.set(item.manifest.id, winner)
  }

  const plugins = [...chosen.values()]
    .sort((a, b) => a.manifest.id.localeCompare(b.manifest.id))
    .map((item): RegisteredPlugin => {
      const enabled =
        options.enable.includes(item.manifest.id) && !options.disable.includes(item.manifest.id)
      const missingBinaries = enabled
        ? (item.manifest.requires?.binaries ?? []).filter(
            (binary) => !binaryAvailable(binary, options.pathEnv),
          )
        : []
      const entry =
        item.manifest.kind === "code"
          ? path.resolve(item.dir, item.manifest.entry ?? "")
          : undefined
      const missingEntry =
        enabled && entry !== undefined && !fs.existsSync(entry) ? entry : undefined
      const state: PluginState = !enabled
        ? "disabled"
        : missingBinaries.length > 0 || missingEntry !== undefined
          ? "unavailable"
          : "available"
      return { manifest: item.manifest, dir: item.dir, state, missingBinaries, missingEntry }
    })

  const map = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin]))
  return {
    plugins,
    byId: (id) => map.get(id),
    runnable: () => plugins.filter((plugin) => plugin.state === "available"),
  }
}
