/**
 * OSV-Scanner `--format json` → raw findings.
 *
 * Severity comes from the advisory's own `database_specific.severity` when present, else from a
 * CVSS vector's score when one is published; a package with no severity stays `info`.
 */
import { severityFromCvss } from "../findings.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface OsvSeverity {
  type?: string
  score?: string
}

interface OsvVulnerability {
  id?: string
  aliases?: string[]
  summary?: string
  details?: string
  severity?: OsvSeverity[]
  database_specific?: { severity?: string }
  affected?: { ranges?: { events?: { fixed?: string }[] }[] }[]
}

interface OsvPackage {
  package?: { name?: string; version?: string; ecosystem?: string }
  vulnerabilities?: OsvVulnerability[]
}

interface OsvResult {
  source?: { path?: string }
  packages?: OsvPackage[]
}

interface OsvJson {
  results?: OsvResult[]
}

const LEVELS: Record<string, Severity> = {
  critical: "critical",
  high: "high",
  moderate: "medium",
  medium: "medium",
  low: "low",
}

/** CVSS v3.x base score from a vector string (CVSS:3.x/AV:.../AC:.../PR:.../UI:.../S:.../C:.../I:.../A:...). */
export function cvssV3BaseScore(vector: string | undefined): number | undefined {
  if (vector === undefined) return undefined
  const metric = (key: string): string | undefined =>
    new RegExp(`(?:^|/)${key}:([A-Z])`).exec(vector)?.[1]
  const weights = (table: Record<string, number>, key: string | undefined): number | undefined =>
    key !== undefined && Object.hasOwn(table, key) ? table[key] : undefined
  const av = weights({ N: 0.85, A: 0.62, L: 0.55, P: 0.2 }, metric("AV"))
  const ac = weights({ L: 0.77, H: 0.44 }, metric("AC"))
  const ui = weights({ N: 0.85, R: 0.62 }, metric("UI"))
  const scope = metric("S")
  const prTable: Record<string, number> =
    scope === "C" ? { N: 0.85, L: 0.68, H: 0.5 } : { N: 0.85, L: 0.62, H: 0.27 }
  const pr = weights(prTable, metric("PR"))
  const cia: Record<string, number> = { H: 0.56, L: 0.22, N: 0 }
  const c = weights(cia, metric("C"))
  const i = weights(cia, metric("I"))
  const a = weights(cia, metric("A"))
  if (
    av === undefined ||
    ac === undefined ||
    ui === undefined ||
    pr === undefined ||
    c === undefined ||
    i === undefined ||
    a === undefined ||
    (scope !== "U" && scope !== "C")
  ) {
    return undefined
  }
  const iss = 1 - (1 - c) * (1 - i) * (1 - a)
  const impact =
    scope === "C" ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15) : 6.42 * iss
  if (impact <= 0) return 0
  const exploitability = 8.22 * av * ac * pr * ui
  const raw = scope === "C" ? Math.min(1.08 * (impact + exploitability), 10) : Math.min(impact + exploitability, 10)
  return Math.ceil(raw * 10) / 10
}

function severityOf(vuln: OsvVulnerability): Severity {
  const named = vuln.database_specific?.severity?.toLowerCase()
  if (named !== undefined && LEVELS[named] !== undefined) return LEVELS[named]
  for (const entry of vuln.severity ?? []) {
    if (entry === null || typeof entry !== "object") continue
    const score = Number(entry.score)
    if (Number.isFinite(score)) return severityFromCvss(score)
    const fromVector = cvssV3BaseScore(entry.score)
    if (fromVector !== undefined) return severityFromCvss(fromVector)
  }
  return "info"
}

function fixedVersion(vuln: OsvVulnerability): string | undefined {
  for (const affected of vuln.affected ?? []) {
    if (affected === null || typeof affected !== "object") continue
    for (const range of affected.ranges ?? []) {
      if (range === null || typeof range !== "object") continue
      for (const event of range.events ?? []) if (event !== null && event.fixed !== undefined) return event.fixed
    }
  }
  return undefined
}

export function parseOsv(text: string): RawFinding[] {
  let doc: OsvJson
  try {
    doc = JSON.parse(text) as OsvJson
  } catch (error) {
    throw new Error(`osv-json: output is not JSON`)
  }
  if (doc === null || typeof doc !== "object") throw new Error("osv-json: expected a JSON object")
  if (!Array.isArray(doc.results)) throw new Error("osv-json: no results[]")
  const findings: RawFinding[] = []
  for (const result of doc.results) {
    if (result === null || typeof result !== "object") throw new Error("osv-json: malformed result entry")
    for (const pkg of result.packages ?? []) {
      if (pkg === null || typeof pkg !== "object") throw new Error("osv-json: malformed package entry")
      for (const vuln of pkg.vulnerabilities ?? []) {
        if (vuln === null || typeof vuln !== "object") throw new Error("osv-json: malformed vulnerability entry")
        const fixed = fixedVersion(vuln)
        const id = vuln.aliases?.[0] ?? vuln.id ?? "osv"
        findings.push({
          rule: vuln.id ?? id,
          title: vuln.summary,
          severity: severityOf(vuln),
          message: `${pkg.package?.name ?? "package"} ${pkg.package?.version ?? "?"}${
            fixed !== undefined ? ` → fix in ${fixed}` : ""
          }: ${vuln.summary ?? vuln.details ?? id}`,
          ...(result.source?.path !== undefined ? { file: result.source.path } : {}),
        })
      }
    }
  }
  return findings
}
