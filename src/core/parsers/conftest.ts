/**
 * conftest `-o json` → raw findings, one per policy failure.
 * Successes are counts only; a file with no failure contributes nothing.
 */
import type { RawFinding } from "../plugin.ts"

interface ConftestFailure {
  msg?: string
  metadata?: { query?: string }
}

interface ConftestFile {
  filename?: string
  failures?: ConftestFailure[]
  warnings?: ConftestFailure[]
}

export function parseConftest(text: string): RawFinding[] {
  if (text.trim() === "") {
    // conftest exits 1 for policy failures AND operational errors; stderr holds the cause and is
    // kept in the run evidence, so the message stays fixed and names where to look.
    throw new Error("conftest-json: no JSON report (exit 1 covers policy failures and errors; see stderr evidence)")
  }
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("conftest-json: output is not JSON")
  }
  if (!Array.isArray(doc)) throw new Error("conftest-json: expected an array of files")
  const findings: RawFinding[] = []
  for (const file of doc as ConftestFile[]) {
    if (file === null || typeof file !== "object") continue
    for (const [entries, severity] of [[file.failures, "medium"], [file.warnings, "low"]] as const) {
      for (const entry of entries ?? []) {
        if (entry === null || typeof entry !== "object") continue
        findings.push({
          rule: (entry.metadata?.query ?? "policy").replace(/^data\.main\./, ""),
          severity,
          message: entry.msg ?? "policy check failed",
          ...(file.filename !== undefined ? { file: file.filename } : {}),
        })
      }
    }
  }
  return findings
}
