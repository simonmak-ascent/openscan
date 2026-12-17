/**
 * Grype `-o json` → raw findings.
 *
 * `matches[].vulnerability` carries severity, description and fix versions; `artifact` names the
 * package and its location.
 */
import type { RawFinding, Severity } from "../plugin.ts"

interface GrypeMatch {
  vulnerability?: {
    id?: string
    severity?: string
    description?: string
    fix?: { versions?: string[] }
  }
  artifact?: {
    name?: string
    version?: string
    type?: string
    locations?: { path?: string }[]
  }
}

interface GrypeJson {
  matches?: GrypeMatch[]
}

const LEVELS: Record<string, Severity> = {
  critical: "critical",
  high: "high",
  medium: "medium",
  low: "low",
  negligible: "info",
  unknown: "info",
}

export function parseGrype(text: string): RawFinding[] {
  let doc: GrypeJson
  try {
    doc = JSON.parse(text) as GrypeJson
  } catch {
    throw new Error("grype-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object") throw new Error("grype-json: expected a JSON object")
  if (!Array.isArray(doc.matches)) throw new Error("grype-json: no matches[]")
  return doc.matches.map((match) => {
    if (match === null || typeof match !== "object") throw new Error("grype-json: malformed match entry")
    const vuln = match.vulnerability ?? {}
    const artifact = match.artifact ?? {}
    const fixed = vuln.fix?.versions ?? []
    const path = artifact.locations?.[0]?.path
    return {
      rule: vuln.id ?? "grype",
      title: vuln.id,
      severity: LEVELS[(vuln.severity ?? "unknown").toLowerCase()] ?? "info",
      message: `${artifact.name ?? "package"} ${artifact.version ?? "?"}: ${vuln.description ?? vuln.id ?? "vulnerability"}`,
      ...(path !== undefined ? { file: path } : {}),
      ...(fixed.length > 0
        ? { fixable: true, remediation: `Upgrade to version ${fixed[0]}` }
        : {}),
    }
  })
}
