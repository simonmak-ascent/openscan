/**
 * Checkov `-o json` → raw findings.
 *
 * Checkov emits one object per framework, or an array of them; both shapes flatten to the same
 * `results.failed_checks[]` rows.
 */
import type { RawFinding, Severity } from "../plugin.ts"

interface CheckovCheck {
  check_id?: string
  check_name?: string
  file_path?: string
  file_line_range?: [number, number]
  severity?: string | null
  guideline?: string
}

interface CheckovResult {
  check_type?: string
  results?: { failed_checks?: CheckovCheck[] }
}

const LEVELS: Record<string, Severity> = {
  critical: "critical",
  high: "high",
  medium: "medium",
  low: "low",
  info: "info",
}

export function parseCheckov(text: string): RawFinding[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error("checkov-json: output is not JSON")
  }
  const documents = Array.isArray(parsed) ? parsed : [parsed]
  const findings: RawFinding[] = []
  let sawResults = false
  for (const document of documents) {
    if (document === null || typeof document !== "object") continue
    const failed = (document as CheckovResult).results?.failed_checks
    if (!Array.isArray(failed)) continue
    sawResults = true
    for (const check of failed) {
      const reported = check.severity?.toLowerCase()
      const severity = reported !== undefined && reported !== null ? (LEVELS[reported] ?? "medium") : "medium"
      findings.push({
        rule: check.check_id ?? "checkov",
        title: check.check_name,
        severity,
        message: check.check_name ?? check.check_id ?? "Checkov failed check",
        ...(check.file_path !== undefined ? { file: check.file_path } : {}),
        ...(check.file_line_range?.[0] !== undefined ? { line: check.file_line_range[0] } : {}),
        ...(check.guideline !== undefined ? { remediation: check.guideline } : {}),
      })
    }
  }
  if (!sawResults) throw new Error("checkov-json: no results.failed_checks[] found")
  return findings
}
