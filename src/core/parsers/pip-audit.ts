/**
 * `pip-audit -f json` → raw findings. pip-audit reports `dependencies[].vulns[]` with an
 * advisory id, fix versions, aliases and a description; there is no severity or CVSS field, so
 * a known vulnerability id is reported as high.
 */
import type { RawFinding } from "../plugin.ts"

interface PipVuln {
  id?: string
  fix_versions?: string[]
  aliases?: string[]
  description?: string
}

interface PipDependency {
  name?: string
  version?: string
  vulns?: PipVuln[]
}

interface PipAuditReport {
  dependencies?: PipDependency[]
}

export function parsePipAudit(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("pip-audit-json: output is empty")
  let doc: PipAuditReport
  try {
    doc = JSON.parse(text) as PipAuditReport
  } catch {
    throw new Error("pip-audit-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("pip-audit-json: expected a report object")
  }
  if (!Array.isArray(doc.dependencies)) throw new Error("pip-audit-json: missing dependencies[]")
  const findings: RawFinding[] = []
  for (const dependency of doc.dependencies) {
    for (const vuln of dependency.vulns ?? []) {
      const fixes = vuln.fix_versions ?? []
      findings.push({
        rule: vuln.id ?? "pip-audit",
        severity: "high",
        message: `${dependency.name ?? "package"} ${dependency.version ?? "?"}: ${
          vuln.id ?? "vulnerability"
        }${fixes.length > 0 ? ` (fixed in ${fixes.join(", ")})` : ""}`,
        ...(fixes.length > 0 ? { fixable: true, remediation: `upgrade to ${fixes.join(", ")}` } : {}),
      })
    }
  }
  return findings
}
