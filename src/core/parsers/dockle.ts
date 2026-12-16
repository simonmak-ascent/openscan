/**
 * Dockle `-f json` → container findings. One finding per alert; the check code is the rule.
 */
import { ParseError } from "./index.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface DockleCheck {
  code?: string
  title?: string
  level?: string
  alerts?: string[]
}

const LEVELS: Record<string, Severity> = {
  FATAL: "high",
  WARN: "medium",
  INFO: "low",
  SKIP: "info",
}

export function parseDockle(text: string): RawFinding[] {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new ParseError("dockle-json: output is not JSON")
  }
  if (!Array.isArray(doc)) throw new ParseError("dockle-json: expected an array of checks")
  const findings: RawFinding[] = []
  for (const check of doc as DockleCheck[]) {
    const severity = LEVELS[(check.level ?? "INFO").toUpperCase()] ?? "info"
    const code = check.code ?? "dockle"
    const alerts = (check.alerts ?? []).filter((alert) => alert !== "")
    const title = check.title ?? code
    if (alerts.length === 0) {
      findings.push({ rule: code, title, severity, message: title })
    }
    for (const alert of alerts) {
      findings.push({
        rule: code,
        title,
        severity,
        message: `${title}: ${alert}`,
        remediation: alert,
      })
    }
  }
  return findings
}
