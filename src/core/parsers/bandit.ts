/**
 * Bandit `-f json` → raw findings.
 *
 * `results[].code` carries source lines, so it is never copied into a finding; only the issue
 * text, location, CWE and test id are kept.
 */
import { cwesFrom } from "../findings.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface BanditResult {
  filename?: string
  line_number?: number
  test_id?: string
  test_name?: string
  issue_severity?: string
  issue_text?: string
  issue_cwe?: { id?: number }
}

interface BanditJson {
  results?: BanditResult[]
}

const LEVELS: Record<string, Severity> = { HIGH: "high", MEDIUM: "medium", LOW: "low" }

/** Bandit's hardcoded-password checks put the literal value into `issue_text`. */
const HARDCODED_PASSWORD_RULES = new Set(["B105", "B106", "B107"])

export function parseBandit(text: string): RawFinding[] {
  let doc: BanditJson
  try {
    doc = JSON.parse(text) as BanditJson
  } catch {
    throw new Error("bandit-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object") throw new Error("bandit-json: expected a JSON object")
  if (!Array.isArray(doc.results)) throw new Error("bandit-json: no results[]")
  return doc.results.map((result) => {
    if (result === null || typeof result !== "object") throw new Error("bandit-json: malformed result entry")
    const severity = LEVELS[(result.issue_severity ?? "").toUpperCase()] ?? "info"
    const cwe =
      result.issue_cwe?.id !== undefined ? [`CWE-${result.issue_cwe.id}`] : cwesFrom(result.issue_cwe)
    const rule = result.test_id ?? "bandit"
    const testName = result.test_name ?? "Bandit issue"
    const sensitive =
      HARDCODED_PASSWORD_RULES.has(rule) || testName.toLowerCase().includes("hardcoded_password")
    return {
      rule,
      title: result.test_name,
      severity,
      message: sensitive ? `${testName} (value redacted)` : (result.issue_text ?? testName),
      ...(result.filename !== undefined ? { file: result.filename } : {}),
      ...(result.line_number !== undefined ? { line: result.line_number } : {}),
      ...(cwe.length > 0 ? { cwe } : {}),
    }
  })
}
