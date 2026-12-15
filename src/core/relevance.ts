/**
 * The one relevance order, as a comparator rather than a score.
 *
 * FIRST warns that multiplying EPSS by CVSS is "score laundering": a made-up composite has no
 * interpretable meaning. So this is a documented lexicographic order, each key visible on the
 * finding itself:
 *
 *   severity (higher first) → confidence (higher first, absent last) →
 *   corroboration (more tools first) → fixable (true first) → new since baseline (true first)
 *
 * Full ties keep their input order (Array.prototype.sort is stable).
 */
import { SEVERITY_RANK } from "./glossary.ts"
import type { Finding } from "./findings.ts"

export type SortMode = "relevance" | "severity"

export function compareRelevance(a: Finding, b: Finding): number {
  const bySeverity = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]
  if (bySeverity !== 0) return bySeverity

  if (a.confidence !== b.confidence) {
    if (a.confidence === undefined) return 1
    if (b.confidence === undefined) return -1
    return b.confidence - a.confidence
  }

  const byCorroboration = (b.corroboration ?? 1) - (a.corroboration ?? 1)
  if (byCorroboration !== 0) return byCorroboration

  const fixableA = a.fixable === true ? 1 : 0
  const fixableB = b.fixable === true ? 1 : 0
  if (fixableA !== fixableB) return fixableB - fixableA

  const newA = a.newSinceBaseline === true ? 1 : 0
  const newB = b.newSinceBaseline === true ? 1 : 0
  return newB - newA
}

export function compareSeverity(a: Finding, b: Finding): number {
  const bySeverity = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]
  return bySeverity !== 0 ? bySeverity : a.id.localeCompare(b.id)
}

export function sortFindings(findings: Finding[], mode: SortMode = "relevance"): Finding[] {
  return [...findings].sort(mode === "severity" ? compareSeverity : compareRelevance)
}
