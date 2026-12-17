/**
 * Titus `--format json` → raw findings.
 *
 * Titus emits an array of findings; `Snippet`, `Groups` and `NamedGroups` carry the matched
 * value in clear or base64 and are never copied into a finding.
 */
import type { RawFinding } from "../plugin.ts"

interface TitusLocation {
  path?: string
  range?: { start?: { line?: number; column?: number } }
}

interface TitusFinding {
  RuleID?: string
  RuleName?: string
  Location?: { Source?: { Start?: { Line?: number; Column?: number } } }
  locations?: TitusLocation[]
}

export function parseTitus(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("titus-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("titus-json: output is not JSON")
  }
  if (!Array.isArray(doc)) throw new Error("titus-json: expected an array of findings")
  return (doc as TitusFinding[]).map((item) => {
    const rule = item.RuleID ?? "titus"
    const name = item.RuleName ?? rule
    const first = item.locations?.[0]
    const line = item.Location?.Source?.Start?.Line ?? first?.range?.start?.line
    const column = item.Location?.Source?.Start?.Column ?? first?.range?.start?.column
    const file = first?.path
    return {
      rule,
      title: name,
      severity: "high",
      message: `potential secret (${name}); the value is redacted here and kept only in raw evidence`,
      ...(file !== undefined ? { file } : {}),
      ...(line !== undefined ? { line } : {}),
      ...(column !== undefined ? { column } : {}),
    }
  })
}
