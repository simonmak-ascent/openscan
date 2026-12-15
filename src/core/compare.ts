/** Run-to-run comparison: new, fixed and unchanged findings keyed by fingerprint id. */

import type { Finding } from "./findings.ts"

export interface RunComparison {
  /** Present in the later run, absent from the earlier one. */
  new: Finding[]
  /** Present in the earlier run, absent from the later one. */
  fixed: Finding[]
  /** Present in both runs with the same fingerprint id. */
  unchanged: Finding[]
}

/**
 * Compare two runs by stable finding fingerprint. Order follows the input arrays so a report is
 * deterministic; metadata changes on the same fingerprint (for example a new tool version) still
 * count as unchanged.
 */
export function compareFindings(before: readonly Finding[], after: readonly Finding[]): RunComparison {
  const beforeIds = new Set(before.map((finding) => finding.id))
  const afterIds = new Set(after.map((finding) => finding.id))
  return {
    new: after.filter((finding) => !beforeIds.has(finding.id)),
    fixed: before.filter((finding) => !afterIds.has(finding.id)),
    unchanged: after.filter((finding) => beforeIds.has(finding.id)),
  }
}
