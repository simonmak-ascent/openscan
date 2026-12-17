/**
 * FLOSS `-j` JSON → one informational summary finding.
 *
 * Every `strings.*` entry carries plaintext extracted from the sample, so the
 * parser reads only the category lengths and never a string value.
 */
import type { RawFinding } from "../plugin.ts"

interface FlossStrings {
  static_strings?: unknown[]
  decoded_strings?: unknown[]
  stack_strings?: unknown[]
  tight_strings?: unknown[]
  language_strings?: unknown[]
}

interface FlossReport {
  strings?: FlossStrings
}

const CATEGORIES = [
  ["static", "static_strings"],
  ["decoded", "decoded_strings"],
  ["stack", "stack_strings"],
  ["tight", "tight_strings"],
  ["language", "language_strings"],
] as const

export function parseFloss(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("floss-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("floss-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("floss-json: expected a report object")
  }
  const strings = (doc as FlossReport).strings
  if (strings === undefined || strings === null) throw new Error("floss-json: missing strings{}")
  const counts: string[] = []
  let total = 0
  for (const [label, key] of CATEGORIES) {
    const count = Array.isArray(strings[key]) ? strings[key].length : 0
    total += count
    if (count > 0) counts.push(`${label} ${count}`)
  }
  if (total === 0) return []
  return [
    {
      rule: "extracted-strings",
      severity: "info",
      message: `${total} string(s) extracted (${counts.join(", ")}); the values are kept in raw evidence only`,
    },
  ]
}
