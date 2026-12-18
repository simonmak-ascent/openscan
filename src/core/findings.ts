/**
 * The finding summary, and the re-export surface of the normalised-finding model.
 *
 * `src/core/model/` owns the vocabulary and the normalisation; this module keeps the summary so
 * existing imports (`./findings.ts`) keep working.
 */
import { SEVERITIES, type Finding } from "./model/finding.ts"
import type { Severity } from "./plugin.ts"

export { SEVERITIES, type Finding, type FindingLocation } from "./model/finding.ts"
export * from "./model/normalize.ts"

export interface FindingSummary {
  total: number
  bySeverity: Record<Severity, number>
  byOwasp: Record<string, number>
  unmapped: number
}

/** Counts by severity, by OWASP id, and how many mapped to nothing. */
export function summariseFindings(findings: Finding[]): FindingSummary {
  const bySeverity = Object.fromEntries(SEVERITIES.map((severity) => [severity, 0])) as Record<
    Severity,
    number
  >
  const byOwasp: Record<string, number> = {}
  let unmapped = 0
  for (const finding of findings) {
    bySeverity[finding.severity] += 1
    if (finding.owasp === undefined) unmapped += 1
    else byOwasp[finding.owasp] = (byOwasp[finding.owasp] ?? 0) + 1
  }
  return { total: findings.length, bySeverity, byOwasp, unmapped }
}
