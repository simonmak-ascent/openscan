/** Hadolint `--format json` → raw findings (a JSON array of lint issues). */
import type { RawFinding, Severity } from "../plugin.ts"

interface HadolintEntry {
  file?: string
  line?: number
  code?: string
  level?: string
  message?: string
}

const LEVELS: Record<string, Severity> = {
  error: "high",
  warning: "medium",
  info: "low",
  style: "info",
}

export function parseHadolint(text: string): RawFinding[] {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("hadolint-json: output is not JSON")
  }
  if (!Array.isArray(doc)) throw new Error("hadolint-json: expected an array of lint issues")
  return (doc as HadolintEntry[]).map((entry) => ({
    rule: entry.code ?? "hadolint",
    title: entry.code,
    severity: LEVELS[(entry.level ?? "info").toLowerCase()] ?? "info",
    message: entry.message ?? entry.code ?? "Dockerfile lint issue",
    ...(entry.file !== undefined ? { file: entry.file } : {}),
    ...(entry.line !== undefined ? { line: entry.line } : {}),
  }))
}
