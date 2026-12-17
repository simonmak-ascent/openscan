/**
 * njsscan `--json` → raw findings.
 *
 * njsscan dumps its result as `{ nodejs: { <rule>: { metadata, files[] } }, templates: {...} }`:
 * the rule id is the map key and each file entry is one location for that rule.
 */
import { cwesFrom, severityFromSemgrep } from "../findings.ts"
import type { RawFinding } from "../plugin.ts"

interface NjsscanEntry {
  metadata?: { severity?: string; cwe?: string; description?: string }
  files?: { file_path?: string; match_lines?: [number, number] }[]
}

interface NjsscanJson {
  nodejs?: Record<string, NjsscanEntry>
  templates?: Record<string, NjsscanEntry>
  errors?: unknown[]
}

export function parseNjsscan(text: string): RawFinding[] {
  let doc: NjsscanJson
  try {
    doc = JSON.parse(text) as NjsscanJson
  } catch {
    throw new Error("njsscan-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object") throw new Error("njsscan-json: expected a JSON object")
  const collections = [doc.nodejs, doc.templates].filter(
    (value): value is Record<string, NjsscanEntry> =>
      value !== null && typeof value === "object" && !Array.isArray(value),
  )
  if (collections.length === 0) {
    throw new Error("njsscan-json: no nodejs or templates results")
  }
  const findings: RawFinding[] = []
  for (const collection of collections) {
    for (const [rule, entry] of Object.entries(collection)) {
      if (entry === null || typeof entry !== "object") throw new Error("njsscan-json: malformed rule entry")
      const cwe = cwesFrom(entry.metadata?.cwe)
      const severity = severityFromSemgrep(entry.metadata?.severity ?? "INFO")
      const message = entry.metadata?.description ?? rule
      for (const file of entry.files ?? []) {
        if (file === null || typeof file !== "object") throw new Error("njsscan-json: malformed file entry")
        findings.push({
          rule,
          title: rule,
          severity,
          message,
          ...(file.file_path !== undefined ? { file: file.file_path } : {}),
          ...(file.match_lines?.[0] !== undefined ? { line: file.match_lines[0] } : {}),
          ...(cwe.length > 0 ? { cwe } : {}),
        })
      }
      if ((entry.files ?? []).length === 0) {
        findings.push({
          rule,
          title: rule,
          severity,
          message,
          ...(cwe.length > 0 ? { cwe } : {}),
        })
      }
    }
  }
  return findings
}
