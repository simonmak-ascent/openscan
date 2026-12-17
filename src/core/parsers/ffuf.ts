/**
 * ffuf `-json` (NDJSON on stdout) → raw findings, one per matching response.
 */
import type { RawFinding, Severity } from "../plugin.ts"

interface FfufRecord {
  url?: string
  status?: number
  length?: number
  input?: Record<string, string>
}

function severityFromStatus(status: number | undefined): Severity {
  if (status === undefined) return "info"
  if (status === 401 || status === 403) return "low"
  if (status >= 500) return "low"
  if (status >= 300 && status < 400) return "info"
  return "info"
}

export function parseFfufJsonl(text: string): RawFinding[] {
  const findings: RawFinding[] = []
  let lines = 0
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    let record: FfufRecord
    try {
      record = JSON.parse(line) as FfufRecord
    } catch {
      throw new Error("ffuf-jsonl: a line is not JSON")
    }
    lines += 1
    if (record === null || typeof record !== "object") continue
    const url = record.url
    if (url === undefined) continue
    const status = record.status
    const word = record.input?.FUZZ
    findings.push({
      rule: `http-${String(status ?? 0)}`,
      severity: severityFromStatus(status),
      message: `${url} responded ${String(status ?? "?")}${
        record.length !== undefined ? ` (${record.length} bytes)` : ""
      }${word !== undefined ? ` for the fuzzed value` : ""}`,
      url,
    })
  }
  // ffuf -json prints one line per match: zero matches is a clean scan, not a parse failure.
  void lines
  return findings
}
