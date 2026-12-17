/**
 * patty `--json` → raw findings.
 *
 * Each finding carries the credential at `token` (already shortened by patty) and at
 * `locations`; the parser copies neither the token nor file snippets, only kind and location.
 */
import type { RawFinding } from "../plugin.ts"

interface PattyLocation {
  repo?: string
  path?: string
  line?: number
}

interface PattyFinding {
  provider?: string
  kind?: string
  checksum_verified?: boolean
  attribution?: string
  locations?: PattyLocation[]
}

interface PattyResult {
  findings?: PattyFinding[]
}

interface PattyReport {
  results?: PattyResult[]
}

export function parsePatty(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("patty-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("patty-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("patty-json: expected a report object")
  }
  const report = doc as PattyReport
  if (!Array.isArray(report.results)) throw new Error("patty-json: missing results[]")
  const findings: RawFinding[] = []
  for (const result of report.results) {
    if (result === null || typeof result !== "object") continue
    for (const finding of result.findings ?? []) {
      if (finding === null || typeof finding !== "object") continue
      const kind = finding.kind ?? "credential"
      const location = finding.locations?.[0]
      findings.push({
        rule: kind,
        title: `${finding.provider ?? "unknown"} ${kind}`,
        severity: "high",
        confidence: finding.checksum_verified === true ? 0.9 : 0.5,
        message: `potential credential (${finding.provider ?? "unknown"} ${kind}${
          finding.attribution !== undefined ? `, ${finding.attribution}` : ""
        }); the value is redacted here and kept only in raw evidence`,
        ...(location?.path !== undefined ? { file: location.path } : {}),
        ...(location?.line !== undefined ? { line: location.line } : {}),
      })
    }
  }
  return findings
}
