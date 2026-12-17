/**
 * Betterleaks `--output -` JSON → raw findings.
 *
 * The report carries the matched value at `findings[].match.*`; the parser never reads it,
 * so a value stays in the raw evidence only. Confidence is mapped onto the severity scale.
 */
import type { RawFinding, Severity } from "../plugin.ts"

interface BetterleaksLocation {
  path?: string
  start_line?: number
  start_column?: number
}

interface BetterleaksFinding {
  rule_id?: string
  description?: string
  confidence?: string
  location?: BetterleaksLocation
}

interface BetterleaksReport {
  schema_version?: string
  findings?: BetterleaksFinding[]
}

function severityFromConfidence(confidence: string | undefined): Severity {
  switch ((confidence ?? "").toLowerCase()) {
    case "high":
      return "high"
    case "medium":
      return "medium"
    case "low":
      return "low"
    default:
      return "high"
  }
}

export function parseBetterleaks(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("betterleaks-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("betterleaks-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("betterleaks-json: expected a report object")
  }
  const report = doc as BetterleaksReport
  if (!Array.isArray(report.findings)) throw new Error("betterleaks-json: missing findings[]")
  return report.findings
    .filter((finding) => finding !== null && typeof finding === "object")
    .map((finding) => {
    const label = finding.description ?? finding.rule_id ?? "secret"
    const location = finding.location ?? {}
    return {
      rule: finding.rule_id ?? "betterleaks",
      title: finding.rule_id,
      severity: severityFromConfidence(finding.confidence),
      message: `potential secret (${label}); the value is redacted here and kept only in raw evidence`,
      ...(location.path !== undefined ? { file: location.path } : {}),
      ...(location.start_line !== undefined ? { line: location.start_line } : {}),
      ...(location.start_column !== undefined ? { column: location.start_column } : {}),
    }
  })
}
