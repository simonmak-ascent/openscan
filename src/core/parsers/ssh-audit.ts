/**
 * ssh-audit `-j` JSON → SSH configuration findings.
 *
 * ssh-audit reports a recommendation tree (critical / warning / info) of algorithms to remove
 * (`del`) or add (`add`) per category (kex, key, enc, mac). Each leaf becomes one finding.
 */
import { ParseError } from "./index.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface SshAuditJson {
  target?: string
  banner?: { raw?: string; software?: string }
  recommendations?: Record<string, Record<string, Record<string, string[]>>>
}

const LEVELS: Record<string, Severity> = { critical: "high", warning: "medium", info: "info" }

export function parseSshAudit(text: string): RawFinding[] {
  let doc: SshAuditJson
  try {
    doc = JSON.parse(text) as SshAuditJson
  } catch {
    throw new ParseError("ssh-audit-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object") throw new ParseError("ssh-audit-json: expected a JSON object")
  const findings: RawFinding[] = []
  for (const [level, actions] of Object.entries(doc.recommendations ?? {})) {
    for (const [action, categories] of Object.entries(actions ?? {})) {
      for (const [category, algorithms] of Object.entries(categories ?? {})) {
        const list = Array.isArray(algorithms)
          ? algorithms.filter((item): item is string => typeof item === "string")
          : []
        for (const algorithm of list) {
          findings.push({
            rule: `${category}-${action}`,
            title: `SSH ${category} ${action === "del" ? "should be removed" : "should be added"}`,
            severity: LEVELS[level] ?? "info",
            ...(action === "del" ? { cwe: ["CWE-327"] } : {}),
            message: `${level}: ${action === "del" ? "remove" : "add"} ${algorithm} (${category})${
              doc.banner?.software !== undefined ? ` on ${doc.banner.software}` : ""
            }`,
            ...(doc.target !== undefined ? { url: `ssh://${doc.target}` } : {}),
          })
        }
      }
    }
  }
  return findings
}
