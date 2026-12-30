/** The runner's public types, shared by the CLI, reports and the run modules. */
import type { ScanSettings } from "../config.ts"
import type { RunPaths } from "../evidence.ts"
import type { Finding } from "../findings.ts"
import type { Target } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import type { ToolInfo, VersionProbe } from "../tools.ts"
import type { CacheStore } from "../cache.ts"
import type { ChangedFile } from "../diff.ts"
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
  /** How long a timed-out code plugin may take to settle so its findings are kept (tests use a small value). */
  partialGraceMs?: number
  /** Validated extra argv per plugin id (from `plugins.args`). */
  pluginArgs?: Record<string, string[]>
  /** Whether active DAST was allowed; recorded in the scope trace. */
  allowActive?: boolean
  /** Whether secret references may be resolved (a separate consent from active DAST). */
  allowCredentialed?: boolean
  /** Operator-supplied scan scope, recorded in run.json. */
  scope?: { note?: string; owner?: string }
  /** A loaded authorization record: bounds the run, never widens it. */
  authorization?: LoadedScope
  /** Diff scope this run reports under; recorded in run.json so the web UI applies the same one. */
  changedOnly?: { range: string; files: ChangedFile[] }
  /** One evaluation time per run, injected by tests. */
  now?: Date
  /** Wall deadline (epoch ms) when a run budget is set; no plugin starts after it. */
  deadlineAt?: number
  /** False defers run-store pruning to the caller (batch mode prunes once). */
  prune?: boolean
  /** Bounded incremental cache; absent means the run never consults one. */
  cache?: CacheStore
  /** Content hash of a path target, the cache's target component. */
  targetHash?: string
  /** Manifest SHA-256 per plugin id, the cache's manifest component. */
  manifestHashes?: Record<string, string>
  /** A prebuilt tool inventory; otherwise the runner probes the selected plugins. */
  tools?: ToolInfo[]
  /** Injected version probe (tests never spawn). */
  probe?: VersionProbe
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
