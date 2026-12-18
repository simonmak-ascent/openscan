/**
 * The canonical report: one document every other format renders from.
 *
 * Findings keep their normalised shape; the summary is derived, never hand-maintained.
 */
import { summariseFindings, type Finding, type FindingSummary } from "../findings.ts"
import { compareRelevance } from "../relevance.ts"
import type { ToolInfo } from "../tools.ts"
import type { RunResult } from "../runner.ts"
import { buildAsvsCoverage, type AsvsCoverage, type CoveragePlugin } from "./asvs.ts"
import { buildOverview } from "./overview.ts"
import type { PluginSummary, ScanReport } from "../model/report.ts"

export type { PluginSummary, ScanReport } from "../model/report.ts"

export function buildReport(result: RunResult, tools: ToolInfo[] = []): ScanReport {
  const target = result.target
  const overview = buildOverview({ runId: result.runId, findings: result.findings }, tools)
  const pluginOutcome = new Map(result.plugins.map((plugin) => [plugin.plugin, plugin.outcome]))
  const coveragePlugins: CoveragePlugin[] = tools.map((tool) => ({
    capabilities: tool.capabilities,
    outcome: pluginOutcome.get(tool.id),
  }))
  const scanReport: ScanReport = {
    runId: result.runId,
    target: {
      id: target.id,
      kind: target.kind,
      ...(target.path !== undefined ? { path: target.path } : {}),
      ...(target.url !== undefined ? { url: target.url } : {}),
      ...(target.host !== undefined ? { host: target.host } : {}),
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
      changes: overview.changes,
      suppressed: 0,
      outsideDiff: 0,
    },
    tools,
    findings: [...result.findings].sort(compareRelevance),
  }
  scanReport.asvsCoverage = buildAsvsCoverage(scanReport, coveragePlugins)
  return scanReport
}

export function renderJson(report: ScanReport): string {
  return `${JSON.stringify(report, null, 2)}\n`
}
