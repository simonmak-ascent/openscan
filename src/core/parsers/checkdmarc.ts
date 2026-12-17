/** checkdmarc `-f json` → findings for an invalid SPF or DMARC record. */
import type { RawFinding } from "../plugin.ts"

interface DmarcRecord {
  valid?: boolean
  record?: string | null
  error?: string
  warnings?: string[]
}

interface CheckdmarcReport {
  domain?: string
  spf?: DmarcRecord
  dmarc?: DmarcRecord
}

export function parseCheckdmarc(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("checkdmarc-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("checkdmarc-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("checkdmarc-json: expected a report object")
  }
  const report = doc as CheckdmarcReport
  const domain = report.domain ?? "domain"
  const findings: RawFinding[] = []
  for (const [name, record] of [["SPF", report.spf], ["DMARC", report.dmarc]] as const) {
    if (record === undefined) {
      findings.push({
        rule: `missing-${name.toLowerCase()}`,
        severity: "medium",
        message: `${domain} has no ${name} record`,
      })
      continue
    }
    if (record.valid === false && (record.record ?? null) === null) {
      findings.push({
        rule: `missing-${name.toLowerCase()}`,
        severity: "medium",
        message: `${domain} has no ${name} record${record.error !== undefined ? `: ${record.error}` : ""}`,
      })
      continue
    }
    if (record.valid === false) {
      const detail = record.error ?? (record.warnings ?? []).join("; ")
      findings.push({
        rule: `invalid-${name.toLowerCase()}`,
        severity: "medium",
        message: `${domain} has an invalid ${name} record${detail !== "" ? `: ${detail}` : ""}`,
      })
    }
  }
  return findings
}
