/**
 * KICS JSON report → IaC findings. One finding per result file entry; the query name is the rule.
 */
import { ParseError } from "./index.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface KicsFile {
  file_name?: string
  line?: number
  issue_type?: string
}

interface KicsResult {
  query_id?: string
  query_name?: string
  severity?: string
  description?: string
  cwe?: string
  files?: KicsFile[]
}

interface KicsJson {
  kics_version?: string
  results?: KicsResult[]
}

const SEVERITIES: Record<string, Severity> = {
  CRITICAL: "critical",
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
  INFO: "info",
  TRACE: "info",
}

export function parseKics(text: string): RawFinding[] {
  let doc: KicsJson
  try {
    doc = JSON.parse(text) as KicsJson
  } catch {
    throw new ParseError("kics-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object") throw new ParseError("kics-json: expected a JSON object")
  if (!Array.isArray(doc.results)) throw new ParseError("kics-json: no results[]")
  const findings: RawFinding[] = []
  for (const result of doc.results) {
    if (result === null || typeof result !== "object") throw new ParseError("kics-json: malformed result entry")
    const cwe =
      result.cwe !== undefined && /^CWE-\d+$/i.test(result.cwe) ? [result.cwe.toUpperCase()] : []
    const base = {
      rule: result.query_name ?? result.query_id ?? "kics",
      title: result.query_name,
      severity: SEVERITIES[(result.severity ?? "INFO").toUpperCase()] ?? "info",
      message: result.description ?? result.query_name ?? "KICS issue",
      ...(cwe.length > 0 ? { cwe } : {}),
    }
    for (const file of result.files ?? []) {
      if (file === null || typeof file !== "object") throw new ParseError("kics-json: malformed file entry")
      findings.push({
        ...base,
        ...(file.file_name !== undefined ? { file: file.file_name } : {}),
        ...(file.line !== undefined ? { line: file.line } : {}),
      })
    }
    if ((result.files ?? []).length === 0) findings.push(base)
  }
  return findings
}
