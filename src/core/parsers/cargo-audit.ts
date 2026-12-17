/**
 * `cargo audit --json` → raw findings.
 *
 * Only `vulnerabilities.list[]` entries become findings; `warnings` (unmaintained, unsound,
 * yanked) are informational and stay out so a scan result is not buried.
 */
import type { RawFinding } from "../plugin.ts"

interface CargoAdvisory {
  id?: string
  package?: string
  title?: string
  url?: string
  aliases?: string[]
  cvss?: string | null
}

interface CargoVulnerability {
  advisory?: CargoAdvisory
  versions?: { patched?: string[] }
  package?: { name?: string; version?: string }
}

interface CargoAuditReport {
  vulnerabilities?: { found?: boolean; count?: number; list?: CargoVulnerability[] }
}

/** A CVSS vector's severity is not parsed: an advisory with one is at least high. */
function severityFromAdvisory(advisory: CargoAdvisory | undefined): RawFinding["severity"] {
  return advisory?.cvss !== undefined && advisory.cvss !== null ? "critical" : "high"
}

export function parseCargoAudit(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("cargo-audit-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("cargo-audit-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("cargo-audit-json: expected a report object")
  }
  const report = doc as CargoAuditReport
  const vulnerabilities = report.vulnerabilities
  if (
    vulnerabilities === undefined ||
    vulnerabilities === null ||
    typeof vulnerabilities !== "object" ||
    Array.isArray(vulnerabilities)
  ) {
    throw new Error("cargo-audit-json: missing vulnerabilities")
  }
  const list = vulnerabilities.list ?? []
  if (!Array.isArray(list)) throw new Error("cargo-audit-json: vulnerabilities.list is not an array")
  return list.filter((item) => item !== null && typeof item === "object").map((item) => {
    const advisory = item.advisory ?? {}
    const name = item.package?.name ?? advisory.package ?? "package"
    const version = item.package?.version ?? "?"
    const patched = item.versions?.patched ?? []
    return {
      rule: advisory.id ?? "cargo-audit",
      ...(advisory.title !== undefined ? { title: advisory.title } : {}),
      severity: severityFromAdvisory(advisory),
      message: `${name} ${version}: ${advisory.title ?? advisory.id ?? "RustSec advisory"}${
        patched.length > 0 ? ` (patched: ${patched.join(", ")})` : " (no patched version)"
      }`,
      ...(advisory.url !== undefined ? { url: advisory.url } : {}),
      ...(patched.length > 0 ? { fixable: true, remediation: `upgrade ${name} to ${patched.join(", ")}` } : {}),
    }
  })
}
