/** The canonical report shape: one document every format renders from. */
import type { Finding, FindingSummary } from "../findings.ts"
import type { AsvsCoverage } from "../report/asvs.ts"
import type { ToolInfo } from "../tools.ts"

export interface PluginSummary {
  plugin: string
  outcome: string
  exitCode: number | null
  timedOut: boolean
  truncated: boolean
  durationMs: number
  findings: number
}

/**
 * What changed since the last completed run for the same target.
 *
 * Counts are 0 when `baseline` is false: no previous run was compared.
 */
export interface ChangeSummary {
  baseline: boolean
  new: number
  known: number
}

export interface ScanReport {
  runId: string
  target: { id: string; kind: string; path?: string; url?: string; host?: string }
  plugins: PluginSummary[]
  /** Counts, plus the plain-language overview built from the same findings. */
  summary: FindingSummary & {
    headline: string
    topActions: string[]
    explanation: string
    changes: ChangeSummary
    /** Findings an operator's triage policy suppressed; they stay in the raw run store. */
    suppressed: number
    /** Findings outside the `--changed-only` range; 0 when the flag was not used. */
    outsideDiff: number
  }
  tools?: ToolInfo[]
  /** OWASP ASVS 5.0.0 Level 1/2 coverage (optional; built by `buildReport`). */
  asvsCoverage?: AsvsCoverage
  findings: Finding[]
}
