/**
 * Loads and validates `openscan.config.json`.
 *
 * A missing file is the documented default, not an error; a malformed one names the file and the
 * offending keys. Runtime defaults that the schema leaves open are resolved here, once.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { z } from "zod"

import { OpenscanConfigSchema, type OpenscanConfig } from "./schema.ts"

export const CONFIG_FILENAME = "openscan.config.json"

/** Defaults the design fixes; a config field overrides them. */
export const DEFAULTS = {
  concurrency: Math.min(4, Math.max(1, os.cpus().length)),
  commandTimeoutMs: 120_000,
  codeTimeoutMs: 300_000,
  maxStdoutBytes: 10 * 1024 * 1024,
  maxStderrBytes: 1024 * 1024,
  keepRuns: 10,
  budgetMs: 0,
  cache: false,
} as const

export interface ScanSettings {
  concurrency: number
  commandTimeoutMs: number
  /** True when the operator set `scan.timeoutMs`; it is then an upper bound on a manifest timeout. */
  commandTimeoutMsExplicit?: boolean
  codeTimeoutMs: number
  maxStdoutBytes: number
  maxStderrBytes: number
  keepRuns: number
  /** Whole-run wall budget in ms; 0 means no deadline. */
  budgetMs: number
  /** Reuse cached plugin output across runs (deterministic path adapters only). */
  cache: boolean
}

export interface LoadedConfig {
  config: OpenscanConfig
  /** Directory the config was read from (or would have been): relative entries resolve here. */
  root: string
  settings: ScanSettings
}

export class ConfigError extends Error {}

export function configPath(root: string): string {
  return path.join(root, CONFIG_FILENAME)
}

/** Missing file → all defaults. Present but invalid → `ConfigError` with prettified issues. */
export function loadConfig(root: string = process.cwd()): LoadedConfig {
  const file = configPath(root)
  let raw: unknown = {}
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, "utf8"))
    } catch (error) {
      throw new ConfigError(`${file}: not valid JSON (${String(error)})`)
    }
  }
  const parsed = OpenscanConfigSchema.safeParse(raw)
  if (!parsed.success) {
    throw new ConfigError(`${file}: ${z.prettifyError(parsed.error)}`)
  }
  return { config: parsed.data, root, settings: resolveSettings(parsed.data) }
}

export function resolveSettings(config: OpenscanConfig): ScanSettings {
  return {
    concurrency: config.scan.concurrency ?? DEFAULTS.concurrency,
    commandTimeoutMs: config.scan.timeoutMs ?? DEFAULTS.commandTimeoutMs,
    commandTimeoutMsExplicit: config.scan.timeoutMs !== undefined,
    codeTimeoutMs: config.scan.codeTimeoutMs ?? DEFAULTS.codeTimeoutMs,
    maxStdoutBytes: config.scan.maxStdoutBytes ?? DEFAULTS.maxStdoutBytes,
    maxStderrBytes: config.scan.maxStderrBytes ?? DEFAULTS.maxStderrBytes,
    keepRuns: config.scan.keepRuns ?? DEFAULTS.keepRuns,
    budgetMs: config.scan.budgetMs ?? DEFAULTS.budgetMs,
    cache: config.scan.cache ?? DEFAULTS.cache,
  }
}

/** Absolute plugin directories, in discovery order (built-in first). */
export function pluginDirs(loaded: LoadedConfig): string[] {
  return loaded.config.pluginDirs.map((dir) => path.resolve(loaded.root, dir))
}

/**
 * The plugins shipped with this build: `plugins/` in a checkout, `dist/plugins/` in the package.
 * Both resolve from `src/core` (source) or `dist/src/core` (compiled) with two `..` steps.
 */
export function builtinPluginsDir(): string {
  return path.resolve(import.meta.dirname, "..", "..", "plugins")
}
