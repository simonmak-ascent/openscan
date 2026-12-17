/**
 * guarddog `--output-format json` → raw findings.
 *
 * Each rule result carries `code` (a source excerpt) and `match`; the parser copies
 * neither, only the rule id, the location and the tool's own message.
 */
import type { RawFinding, Severity } from "../plugin.ts"

interface GuarddogFinding {
  location?: string
  message?: string
}

interface GuarddogReport {
  package?: string
  results?: Record<string, GuarddogFinding[] | null>
  errors?: Record<string, unknown>
}

function severityFromRule(rule: string): Severity {
  if (rule.startsWith("threat-")) return "high"
  if (rule.startsWith("capability-")) return "medium"
  return "low"
}

export function parseGuarddog(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("guarddog-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("guarddog-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("guarddog-json: expected a report object")
  }
  const report = doc as GuarddogReport
  if (report.results === undefined || report.results === null) {
    throw new Error("guarddog-json: missing results{}")
  }
  const erroredKeys = Object.keys(report.errors ?? {})
  if (erroredKeys.length > 0) {
    // guarddog records per-rule exceptions in `errors` and still exits 0; a clean parse would
    // hide a rule that never ran. Rule ids only, never the raw error text.
    const failedRules = erroredKeys.filter((rule) => /^[a-z0-9-]+$/.test(rule)).sort()
    throw new Error(
      `guarddog-json: rules failed to run: ${
        failedRules.length > 0 ? failedRules.join(", ") : `${erroredKeys.length} unidentified`
      }`,
    )
  }
  const findings: RawFinding[] = []
  for (const [rule, hits] of Object.entries(report.results)) {
    // A rule with no match is an empty object in guarddog's report, not an empty array.
    for (const hit of Array.isArray(hits) ? hits : []) {
      if (hit === null || typeof hit !== "object") continue
      const [file, line] = (hit.location ?? "").split(":")
      findings.push({
        rule,
        severity: severityFromRule(rule),
        message: hit.message ?? `guarddog rule ${rule} matched`,
        ...(file !== undefined && file !== "" ? { file } : {}),
        ...(line !== undefined && /^\d+$/.test(line) ? { line: Number(line) } : {}),
      })
    }
  }
  return findings
}
