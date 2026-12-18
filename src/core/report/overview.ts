/**
 * The plain-English overview: what ran, what was found, and what to do first.
 *
 * One builder feeds the PDF executive summary, the JSON `summary` and the web overview route, so
 * the wording exists once.
 */
import { GLOSSARY, atOrAbove } from "../glossary.ts"
import { summariseFindings, type Finding } from "../findings.ts"
import type { ChangeSummary } from "../model/report.ts"
import type { Severity } from "../plugin.ts"
import { compareRelevance } from "../relevance.ts"
import type { ToolInfo } from "../tools.ts"

export interface Overview {
  runId: string
  headline: string
  counts: Record<Severity, number> & { unmapped: number }
  topActions: string[]
  tools: ToolInfo[]
  explanation: string
  changes: ChangeSummary
}

/**
 * What changed since the last completed run for this target.
 *
 * `baseline` is true only when at least one finding carries `newSinceBaseline`, which
 * normalisation sets when a matching previous run exists. Findings that never carried the flag
 * (operational stubs) are excluded from both counts, and without a baseline nothing was
 * compared, so both counts stay 0 rather than presenting the total as "known".
 */
export function changesOf(findings: Finding[]): ChangeSummary {
  const compared = findings.filter((finding) => finding.newSinceBaseline !== undefined)
  if (compared.length === 0) return { baseline: false, new: 0, known: 0 }
  const fresh = compared.filter((finding) => finding.newSinceBaseline === true).length
  return { baseline: true, new: fresh, known: compared.length - fresh }
}

const ORDER: Severity[] = ["critical", "high", "medium", "low", "info"]

export interface OverviewInput {
  runId: string
  findings: Finding[]
}

export function buildOverview(
  input: OverviewInput,
  tools: ToolInfo[] = [],
): Overview {
  const summary = summariseFindings(input.findings)
  const counts = { ...summary.bySeverity, unmapped: summary.unmapped }
  const total = summary.total
  const headline =
    total === 0
      ? "No findings: nothing to fix from this run."
      : `${total} finding(s): ${ORDER.map((severity) => `${counts[severity]} ${GLOSSARY[severity].plain.toLowerCase()}`).join(", ")}.`

  const topActions: string[] = []
  for (const finding of [...input.findings].sort(compareRelevance)) {
    if (topActions.length >= 3) break
    const action = finding.remediation ?? GLOSSARY[finding.severity].nextStep
    if (!topActions.includes(action)) topActions.push(action)
  }

  const highest = ORDER.find((severity) => counts[severity] > 0)
  const explanation =
    total === 0
      ? "Nothing was found by the tools that ran. Check the run's tool list: a tool that could not run is reported, not silently skipped."
      : `Severity says how bad a finding is if someone exploits it; it is not a risk score for your setup. ${
          highest !== undefined ? GLOSSARY[highest].meaning : ""
        } Start with the first action below.`

  return { runId: input.runId, headline, counts, topActions, tools, explanation, changes: changesOf(input.findings) }
}

/** Findings at or above a threshold, for `--explain` and the UI filter. */
export function findingsAtOrAbove(findings: Finding[], threshold: Severity): Finding[] {
  return findings.filter((finding) => atOrAbove(finding.severity, threshold))
}
