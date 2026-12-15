/**
 * Gitleaks `--report-format json` → raw findings.
 *
 * The secret value is never copied into a finding: `Secret` and `Match` stay in the raw evidence
 * file, and the message says only what rule fired.
 */
import { severityFromGitleaks } from "../findings.ts"
import type { RawFinding } from "../plugin.ts"

interface GitleaksLeak {
  RuleID?: string
  Description?: string
  File?: string
  StartLine?: number
  EndLine?: number
  Secret?: string
  Match?: string
  Tags?: string[]
}

export function parseGitleaks(text: string): RawFinding[] {
  if (text.trim() === "" || text.trim() === "null") return []
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error(`gitleaks-json: output is not JSON`)
  }
  if (doc === null) return []
  if (!Array.isArray(doc)) throw new Error("gitleaks-json: expected an array of leaks")
  return (doc as GitleaksLeak[]).map((leak) => {
    const rule = leak.RuleID ?? "gitleaks"
    const description = leak.Description ?? rule
    // A tag `verified` (when a tool or plugin sets it) is the only route to critical.
    const verified = (leak.Tags ?? []).some((tag) => tag.toLowerCase() === "verified")
    return {
      rule,
      title: description,
      severity: severityFromGitleaks(verified),
      message: `potential secret (${description}); the value is redacted here and kept only in raw evidence`,
      ...(leak.File !== undefined ? { file: leak.File } : {}),
      ...(leak.StartLine !== undefined ? { line: leak.StartLine } : {}),
    }
  })
}
