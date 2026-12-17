/**
 * `pnpm audit --json` → raw findings. Two shapes exist in the wild: the npm v6-style
 * `advisories{}` map and the newer `vulnerabilities{}` map; both are accepted.
 */
import { severityFromPnpmAudit } from "../findings.ts"
import type { RawFinding } from "../plugin.ts"

interface AuditAdvisory {
  module_name?: string
  severity?: string
  title?: string
  url?: string
  cwe?: string[]
  patched_versions?: string
  vulnerable_versions?: string
}

interface AuditVulnerability {
  name?: string
  severity?: string
  via?: (string | { title?: string; url?: string })[]
  fixAvailable?: boolean | { name?: string; version?: string }
}

interface AuditJson {
  advisories?: Record<string, AuditAdvisory>
  vulnerabilities?: Record<string, AuditVulnerability>
}

function cweList(values: string[] | undefined): string[] {
  return (values ?? []).map((value) => (/^CWE-\d+$/i.test(value) ? value.toUpperCase() : `CWE-${value}`))
}

export function parsePnpmAudit(text: string): RawFinding[] {
  let doc: AuditJson
  try {
    doc = JSON.parse(text) as AuditJson
  } catch (error) {
    throw new Error(`pnpm-audit-json: output is not JSON`)
  }
  if (doc === null || typeof doc !== "object") throw new Error("pnpm-audit-json: expected a JSON object")
  const findings: RawFinding[] = []
  if (doc.advisories !== undefined && doc.advisories !== null) {
    for (const [id, advisory] of Object.entries(doc.advisories)) {
      if (advisory === null || typeof advisory !== "object") throw new Error("pnpm-audit-json: malformed advisory entry")
      const cwe = cweList(advisory.cwe)
      findings.push({
        rule: advisory.title !== undefined ? `npm-audit-${id}` : id,
        title: advisory.title,
        severity: severityFromPnpmAudit(advisory.severity ?? "info"),
        message: `${advisory.module_name ?? "package"}: ${advisory.title ?? "advisory"}${
          advisory.patched_versions !== undefined ? ` (patched: ${advisory.patched_versions})` : ""
        }`,
        ...(advisory.url !== undefined ? { url: advisory.url } : {}),
        ...(cwe.length > 0 ? { cwe } : {}),
      })
    }
    return findings
  }
  if (doc.vulnerabilities !== undefined && doc.vulnerabilities !== null) {
    for (const [name, vulnerability] of Object.entries(doc.vulnerabilities)) {
      if (vulnerability === null || typeof vulnerability !== "object") throw new Error("pnpm-audit-json: malformed vulnerability entry")
      const via = (vulnerability.via ?? []).find((entry) => entry !== null && typeof entry === "object")
      const title = typeof via === "object" ? via.title : undefined
      const url = typeof via === "object" ? via.url : undefined
      findings.push({
        rule: name,
        title,
        severity: severityFromPnpmAudit(vulnerability.severity ?? "info"),
        message: `${name}: ${title ?? "advisory"}${
          vulnerability.fixAvailable === false ? " (no fix available)" : ""
        }`,
        ...(url !== undefined ? { url } : {}),
      })
    }
    return findings
  }
  throw new Error("pnpm-audit-json: no advisories{} or vulnerabilities{}")
}
