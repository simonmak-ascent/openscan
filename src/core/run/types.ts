/** The runner's public types, shared by the CLI, reports and the run modules. */
import type { ScanSettings } from "../config.ts"
import type { RunPaths } from "../evidence.ts"
import type { Finding } from "../findings.ts"
import type { Target } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import type { LoadedScope } from "../scope.ts"

export interface RunnerOptions {
  root: string
  target: Target
  plugins: RegisteredPlugin[]
  settings: ScanSettings
  runId?: string
  keepRuns?: number
  /** Report formats the caller will render, recorded in run.json. */
  reportFormats?: string[]
  /** Plugins the caller chose to skip (e.g. DAST without --allow-active), traced for transparency. */
  skipped?: { plugin: string; reason: string }[]
  /** Override the parser time budget (default 5 s); tests use a tiny value. */
  parseTimeoutMs?: number
  /** Validated extra argv per plugin id (from `plugins.args`). */
  pluginArgs?: Record<string, string[]>
  /** Whether active DAST was allowed; recorded in the scope trace. */
  allowActive?: boolean
  /** Operator-supplied scan scope, recorded in run.json. */
  scope?: { note?: string; owner?: string }
  /** A loaded authorization record: bounds the run, never widens it. */
  authorization?: LoadedScope
  /** One evaluation time per run, injected by tests. */
  now?: Date
  signal?: AbortSignal
  log?: (message: string) => void
}

export type PluginOutcome =
  | "ok"
  | "findings"
  | "error"
  | "timeout"
  | "unavailable"
  | "parse-error"
  | "scope-refused"

export interface PluginRunResult {
  plugin: string
  outcome: PluginOutcome
  exitCode: number | null
  signal: NodeJS.Signals | null
  durationMs: number
  timedOut: boolean
  truncated: boolean
  findings: Finding[]
}

export interface RunResult {
  runId: string
  paths: RunPaths
  target: Target
  plugins: PluginRunResult[]
  findings: Finding[]
}
