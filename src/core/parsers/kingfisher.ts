/**
 * Kingfisher `--format json` → raw findings.
 *
 * Kingfisher writes JSONL: a report envelope with `findings[]` then a summary object. Each
 * finding carries the matched secret in `finding.snippet`; the parser never copies it into a
 * finding (the raw JSON stays in stdout evidence only).
 */
import type { RawFinding } from "../plugin.ts"

interface KingfisherRule {
  id?: string
  name?: string
  title?: string
  description?: string
}

interface KingfisherFinding {
  rule?: KingfisherRule
  finding?: {
    path?: string
    line?: number
    column_start?: number
    validation?: { outcome?: string }
  }
}

interface KingfisherReport {
  findings?: KingfisherFinding[]
}

export function parseKingfisher(text: string): RawFinding[] {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
  if (lines.length === 0) throw new Error("kingfisher-json: output is empty")
  const findings: RawFinding[] = []
  let reports = 0
  for (const line of lines) {
    let doc: unknown
    try {
      doc = JSON.parse(line)
    } catch {
      throw new Error("kingfisher-json: output is not JSON")
    }
    if (doc === null || typeof doc !== "object" || Array.isArray(doc)) continue
    const report = doc as KingfisherReport
    if (!Array.isArray(report.findings)) continue
    reports += 1
    for (const item of report.findings) {
      const rule = item.rule ?? {}
      const hit = item.finding ?? {}
      const outcome = hit.validation?.outcome ?? ""
      const verified = outcome === "validated" || outcome === "valid"
      const label = rule.description ?? rule.name ?? "secret"
      findings.push({
        rule: rule.id ?? rule.name ?? "kingfisher",
        ...(rule.title !== undefined ? { title: rule.title } : {}),
        severity: verified ? "critical" : "high",
        message: `potential secret (${label}); the value is redacted here and kept only in raw evidence`,
        ...(hit.path !== undefined ? { file: hit.path } : {}),
        ...(hit.line !== undefined ? { line: hit.line } : {}),
        ...(hit.column_start !== undefined ? { column: hit.column_start } : {}),
      })
    }
  }
  if (reports === 0) throw new Error("kingfisher-json: no report object with findings[]")
  return findings
}
