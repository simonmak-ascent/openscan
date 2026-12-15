/**
 * The canonical report: one document every other format renders from.
 *
 * Findings keep their normalised shape; the summary is derived, never hand-maintained.
 */
import { summariseFindings, type Finding, type FindingSummary } from "../findings.ts"
import { compareRelevance } from "../relevance.ts"
import type { ToolInfo } from "../tools.ts"
import type { RunResult } from "../runner.ts"
import { buildOverview } from "./overview.ts"

export interface PluginSummary {
  plugin: string
  outcome: string
  exitCode: number | null
  timedOut: boolean
  truncated: boolean
  durationMs: number
  findings: number
}

export interface ScanReport {
  runId: string
  target: { id: string; kind: string; path?: string; url?: string }
  plugins: PluginSummary[]
  /** Counts, plus the plain-language overview built from the same findings. */
  summary: FindingSummary & {
    headline: string
    topActions: string[]
    explanation: string
  }
  tools?: ToolInfo[]
  findings: Finding[]
}

export function buildReport(result: RunResult, tools: ToolInfo[] = []): ScanReport {
  const target = result.target
  const overview = buildOverview({ runId: result.runId, findings: result.findings }, tools)
  return {
    runId: result.runId,
    target: {
      id: target.id,
      kind: target.kind,
      ...(target.path !== undefined ? { path: target.path } : {}),
      ...(target.url !== undefined ? { url: target.url } : {}),
    },
    plugins: result.plugins.map((plugin) => ({
      plugin: plugin.plugin,
      outcome: plugin.outcome,
      exitCode: plugin.exitCode,
      timedOut: plugin.timedOut,
      truncated: plugin.truncated,
      durationMs: plugin.durationMs,
      findings: plugin.findings.length,
    })),
    summary: {
      ...summariseFindings(result.findings),
      headline: overview.headline,
      topActions: overview.topActions,
      explanation: overview.explanation,
    },
    tools,
    findings: [...result.findings].sort(compareRelevance),
  }
}

export function renderJson(report: ScanReport): string {
  return `${JSON.stringify(report, null, 2)}\n`
}
