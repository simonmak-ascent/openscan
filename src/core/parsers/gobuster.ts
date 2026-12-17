/**
 * gobuster `dir` text output → raw findings, one per discovered path.
 * Lines look like `admin                (Status: 301) [Size: 0]`; its banner goes to stderr.
 */
import type { RawFinding, Severity } from "../plugin.ts"

const LINE = /^(\S+)\s+\(Status:\s*(\d+)\)(?:\s+\[Size:\s*(\d+)\])?/

function severityFromStatus(status: number): Severity {
  if (status === 401 || status === 403) return "low"
  if (status >= 500) return "low"
  return "info"
}

export function parseGobusterText(text: string): RawFinding[] {
  const findings: RawFinding[] = []
  for (const line of text.split("\n")) {
    const match = LINE.exec(line.trim())
    if (match === null) continue
    const [, foundPath, statusText, size] = match
    const status = Number(statusText)
    findings.push({
      rule: `http-${status}`,
      severity: severityFromStatus(status),
      message: `${foundPath} responded ${status}${size !== undefined ? ` (${size} bytes)` : ""}`,
      ...(foundPath !== undefined ? { file: foundPath } : {}),
    })
  }
  return findings
}
