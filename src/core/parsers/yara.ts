/**
 * yara-x `yr scan -o json` → raw findings, one per matched rule.
 *
 * Only the rule name and file are read: `strings[]` (present only with -s) can carry
 * sample bytes and is never copied.
 */
import type { RawFinding } from "../plugin.ts"

interface YaraMatch {
  rule?: string
  file?: string
  meta?: { description?: string }
}

interface YaraReport {
  version?: string
  matches?: YaraMatch[]
}

export function parseYaraJson(text: string): RawFinding[] {
  if (text.trim() === "") return []
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("yara-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("yara-json: expected a report object")
  }
  const report = doc as YaraReport
  if (!Array.isArray(report.matches)) throw new Error("yara-json: missing matches[]")
  const findings: RawFinding[] = []
  for (const match of report.matches) {
    if (match === null || typeof match !== "object") continue
    const rule = match.rule ?? "yara-match"
    findings.push({
      rule,
      severity: "medium",
      message: `matched YARA rule ${rule}${match.meta?.description !== undefined ? ` (${match.meta.description})` : ""}`,
      ...(match.file !== undefined ? { file: match.file } : {}),
    })
  }
  return findings
}
