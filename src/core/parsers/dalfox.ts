/**
 * dalfox JSON → XSS findings.
 *
 * Accepts the `{ findings: [...] }` envelope, a bare array, or JSONL of finding objects.
 * Its own severity words map onto the shared scale (default medium); a payload excerpt is
 * truncated and never carries the whole response.
 */
import { ParseError } from "./index.ts"
import type { RawFinding } from "../plugin.ts"
import { severityFromWord } from "../findings.ts"

interface DalfoxFinding {
  type?: string
  severity?: string
  message?: string
  param?: string
  evidence?: string
  payload?: string
  url?: string
  cwe?: string[] | string
}


const MAX_EXCERPT = 200

function items(text: string): DalfoxFinding[] {
  const trimmed = text.trim()
  if (trimmed === "") return []
  try {
    const doc: unknown = JSON.parse(trimmed)
    if (Array.isArray(doc)) return doc as DalfoxFinding[]
    if (doc !== null && typeof doc === "object") {
      const findings = (doc as { findings?: unknown }).findings
      if (Array.isArray(findings)) return findings as DalfoxFinding[]
    }
    throw new ParseError("dalfox-json: unexpected document shape")
  } catch (error) {
    if (error instanceof ParseError) throw error
    // JSONL fallback
    const rows: DalfoxFinding[] = []
    for (const line of trimmed.split("\n")) {
      if (line.trim() === "") continue
      try {
        rows.push(JSON.parse(line) as DalfoxFinding)
      } catch {
        throw new ParseError("dalfox-json: a line is not JSON")
      }
    }
    return rows
  }
}

export function parseDalfox(text: string): RawFinding[] {
  const rows = items(text)
  return rows.map((row) => {
    const cwe = Array.isArray(row.cwe) ? row.cwe : row.cwe !== undefined ? [row.cwe] : []
    const excerpt = (row.evidence ?? row.payload ?? "").slice(0, MAX_EXCERPT)
    return {
      rule: row.type !== undefined ? `dalfox-${row.type}` : "dalfox",
      title: "Cross-site scripting",
      severity: severityFromWord(row.severity ?? "medium") ?? "medium",
      message: `${row.message ?? "XSS"}${
        row.param !== undefined ? ` (parameter ${row.param})` : ""
      }${excerpt !== "" ? `: ${excerpt}` : ""}`,
      ...(row.url !== undefined ? { url: row.url } : {}),
      ...(cwe.length > 0 ? { cwe } : {}),
    }
  })
}
