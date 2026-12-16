/**
 * Nikto JSON report → web findings.
 *
 * Nikto's JSON shape changed across releases (2.6.0 was breaking), so the parser is tolerant:
 * it accepts an array of entries or a host object carrying `vulnerabilities`, and reads the id,
 * message, URI and OSVDB fields by their documented names. Nikto reports no severity, so a
 * finding is `medium` unless the message names a level.
 */
import { ParseError } from "./index.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface NiktoEntry {
  id?: string
  osvdbid?: string
  msg?: string
  message?: string
  uri?: string
  url?: string
  method?: string
}

const LEVEL_WORDS: [RegExp, Severity][] = [
  [/\bCVE-\d{4}-\d+\b/i, "high"],
  [/\b(remote code execution|command execution|sql injection|os command|xss|cross-site scripting)\b/i, "high"],
  [/\bcritical\b/i, "critical"],
  [/\bhigh\b/i, "high"],
  [/\bmedium\b/i, "medium"],
  [/\blow\b/i, "low"],
  [/\binfo\b/i, "info"],
]

const MAX_MESSAGE = 200

function severityOf(message: string): Severity {
  for (const [pattern, severity] of LEVEL_WORDS) if (pattern.test(message)) return severity
  return "medium"
}

function entriesOf(doc: unknown): NiktoEntry[] {
  if (Array.isArray(doc)) {
    const rows: NiktoEntry[] = []
    for (const item of doc) {
      if (item !== null && typeof item === "object" && Array.isArray((item as { vulnerabilities?: unknown }).vulnerabilities)) {
        rows.push(...((item as { vulnerabilities: NiktoEntry[] }).vulnerabilities))
      } else if (item !== null && typeof item === "object") {
        rows.push(item as NiktoEntry)
      }
    }
    return rows
  }
  if (doc !== null && typeof doc === "object") {
    const vulnerabilities = (doc as { vulnerabilities?: unknown }).vulnerabilities
    if (Array.isArray(vulnerabilities)) return vulnerabilities as NiktoEntry[]
  }
  throw new ParseError("nikto-json: no vulnerability entries in the report")
}

export function parseNikto(text: string): RawFinding[] {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new ParseError("nikto-json: output is not JSON")
  }
  return entriesOf(doc).map((entry) => {
    const message = (entry.msg ?? entry.message ?? "Nikto finding").slice(0, MAX_MESSAGE)
    const location = entry.uri ?? entry.url
    return {
      rule: entry.id ?? entry.osvdbid ?? "nikto",
      title: "Nikto finding",
      severity: severityOf(message),
      message,
      ...(location !== undefined ? { url: location } : {}),
    }
  })
}
