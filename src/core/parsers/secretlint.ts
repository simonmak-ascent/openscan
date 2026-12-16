/**
 * secretlint `--format json` → raw findings. secretlint masks the secret inside `message` by
 * default; the parser copies only the mask, never the matched value.
 */
import path from "node:path"

import type { RawFinding, Severity } from "../plugin.ts"

interface SecretlintMessage {
  message?: string
  ruleId?: string
  severity?: string
  loc?: { start?: { line?: number; column?: number } }
}

interface SecretlintFile {
  filePath?: string
  messages?: SecretlintMessage[]
}

function severityFromSecretlint(level: string | undefined): Severity {
  switch ((level ?? "").toLowerCase()) {
    case "error":
      return "high"
    case "warning":
      return "medium"
    case "info":
      return "low"
    default:
      return "info"
  }
}

/** secretlint reports absolute paths; make them relative to the target when it is known. */
function relativeTo(target: string | undefined, file: string | undefined): string | undefined {
  if (file === undefined || target === undefined || !path.isAbsolute(file)) return file
  return path.relative(target, file).split(/[\\/]/).join("/")
}

export function parseSecretlint(text: string, target?: string): RawFinding[] {
  if (text.trim() === "") throw new Error("secretlint-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("secretlint-json: output is not JSON")
  }
  if (!Array.isArray(doc)) throw new Error("secretlint-json: expected an array of files")
  const findings: RawFinding[] = []
  for (const file of doc as SecretlintFile[]) {
    for (const message of file.messages ?? []) {
      findings.push({
        rule: message.ruleId ?? "secretlint",
        severity: severityFromSecretlint(message.severity),
        message: message.message ?? "secretlint finding",
        ...(file.filePath !== undefined ? { file: relativeTo(target, file.filePath) } : {}),
        ...(message.loc?.start?.line !== undefined ? { line: message.loc.start.line } : {}),
        ...(message.loc?.start?.column !== undefined ? { column: message.loc.start.column } : {}),
      })
    }
  }
  return findings
}
