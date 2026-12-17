/**
 * Semgrep `--json` → raw findings.
 *
 * Semgrep's own `metadata.owasp` tags are 2021 categories, so they are ignored: OpenScan maps
 * the CWE metadata into the 2025 catalogue itself (one mapping, one owner).
 */
import { cwesFrom, severityFromSemgrep } from "../findings.ts"
import type { RawFinding } from "../plugin.ts"

interface SemgrepResult {
  check_id?: string
  path?: string
  start?: { line?: number; col?: number }
  extra?: {
    message?: string
    severity?: string
    metadata?: Record<string, unknown>
  }
}

interface SemgrepJson {
  results?: SemgrepResult[]
}

export function parseSemgrep(text: string): RawFinding[] {
  let doc: SemgrepJson
  try {
    doc = JSON.parse(text) as SemgrepJson
  } catch (error) {
    throw new Error(`semgrep-json: output is not JSON`)
  }
  if (doc === null || typeof doc !== "object") throw new Error("semgrep-json: expected a JSON object")
  if (!Array.isArray(doc.results)) throw new Error("semgrep-json: no results[]")
  return doc.results.map((result) => {
    if (result === null || typeof result !== "object") throw new Error("semgrep-json: malformed result entry")
    const cwe = cwesFrom(result.extra?.metadata?.cwe)
    return {
      rule: result.check_id ?? "semgrep",
      title: result.check_id,
      severity: severityFromSemgrep(result.extra?.severity ?? "INFO"),
      message: result.extra?.message ?? "",
      ...(result.path !== undefined ? { file: result.path } : {}),
      ...(result.start?.line !== undefined ? { line: result.start.line } : {}),
      ...(result.start?.col !== undefined ? { column: result.start.col } : {}),
      ...(cwe.length > 0 ? { cwe } : {}),
    }
  })
}
