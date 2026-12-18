/**
 * The normalised finding model: severity vocabulary, OWASP mapping, fingerprint and dedupe.
 *
 * The severity table for every adapter lives here, once. An adapter parser passes its tool's own
 * label to the matching `severityFrom*` function instead of re-implementing the scale.
 */
import crypto from "node:crypto"

import { asvsForCwe, asvsForRule } from "../asvs.ts"
import { mapOwasp } from "../owasp.ts"
import type { RawFinding, Severity } from "../plugin.ts"
import { SEVERITIES, type Finding } from "./finding.ts"

/** Every `CWE-<n>` mentioned anywhere in a tool's tag/metadata structure, normalised. */
export function cwesFrom(value: unknown): string[] {
  const found = new Set<string>()
  const visit = (item: unknown): void => {
    if (typeof item === "string") {
      for (const match of item.matchAll(/CWE[-_ ]?(\d+)/gi)) found.add(`CWE-${Number(match[1])}`)
    } else if (Array.isArray(item)) {
      for (const child of item) visit(child)
    } else if (item !== null && typeof item === "object") {
      for (const child of Object.values(item)) visit(child)
    }
  }
  visit(value)
  return [...found]
}

const SEVERITY_WORDS: Record<string, Severity> = {
  critical: "critical",
  high: "high",
  medium: "medium",
  moderate: "medium",
  low: "low",
  info: "info",
}

/** A tool's own severity word on the shared scale, or undefined when it is unknown. */
export function severityFromWord(word: string): Severity | undefined {
  const key = word.toLowerCase()
  return Object.hasOwn(SEVERITY_WORDS, key) ? SEVERITY_WORDS[key] : undefined
}

export function severityRank(severity: Severity): number {
  return SEVERITIES.indexOf(severity)
}

export function maxSeverity(a: Severity, b: Severity): Severity {
  return severityRank(a) <= severityRank(b) ? a : b
}

// --- the documented severity table (docs/openscan-design.md) -------------------------------

export function severityFromSemgrep(level: string): Severity {
  switch (level.toUpperCase()) {
    case "ERROR":
      return "high"
    case "WARNING":
      return "medium"
    case "INFO":
      return "low"
    default:
      return "info"
  }
}

export function severityFromGitleaks(verified = false): Severity {
  return verified ? "critical" : "high"
}

export function severityFromTrivy(level: string): Severity {
  switch (level.toUpperCase()) {
    case "CRITICAL":
      return "critical"
    case "HIGH":
      return "high"
    case "MEDIUM":
      return "medium"
    case "LOW":
      return "low"
    default:
      return "info"
  }
}

export function severityFromCvss(score: number | undefined): Severity {
  if (score === undefined || Number.isNaN(score)) return "info"
  if (score >= 9) return "critical"
  if (score >= 7) return "high"
  if (score >= 4) return "medium"
  if (score > 0) return "low"
  return "info"
}

export function severityFromPnpmAudit(level: string): Severity {
  switch (level.toLowerCase()) {
    case "critical":
      return "critical"
    case "high":
      return "high"
    case "moderate":
      return "medium"
    case "low":
      return "low"
    default:
      return "info"
  }
}

export function severityFromNuclei(level: string): Severity {
  return (SEVERITIES as readonly string[]).includes(level.toLowerCase())
    ? (level.toLowerCase() as Severity)
    : "info"
}

/** A confirmed exploit is high; an expected exploit that did not reproduce is info. */
export function severityFromLab(reproduced: boolean): Severity {
  return reproduced ? "high" : "info"
}

// --- normalisation -------------------------------------------------------------------------

/** The plugin's own fingerprint if supplied, else sha256 of the stable location fields. */
export function fingerprint(raw: RawFinding, plugin: string): string {
  if (raw.fingerprint !== undefined && raw.fingerprint !== "") return raw.fingerprint
  return crypto
    .createHash("sha256")
    .update([plugin, raw.rule, raw.file ?? "", String(raw.line ?? 0), raw.url ?? ""].join("\0"))
    .digest("hex")
}

export interface NormaliseOptions {
  /** Fingerprints of the previous completed run for the same target. */
  baseline?: ReadonlySet<string>
}

export function normaliseFinding(
  raw: RawFinding,
  plugin: string,
  options: NormaliseOptions = {},
): Finding {
  const cwe = raw.cwe ?? []
  // A plugin may write either the bare id (`A05`) or the year-qualified form (`A05:2025`).
  const owaspId = mapOwasp(cwe, raw.owasp?.replace(/:2025$/, ""))
  const id = fingerprint(raw, plugin)
  const asvs = new Set<string>(raw.asvs ?? [])
  for (const entry of cwe) for (const req of asvsForCwe(entry)) asvs.add(req)
  for (const req of asvsForRule(`${plugin}:${raw.rule}`)) asvs.add(req)
  const asvsList = [...asvs].sort()
  return {
    id,
    plugin,
    rule: raw.rule,
    title: raw.title ?? raw.rule,
    severity: raw.severity,
    message: raw.message,
    location: {
      ...(raw.file !== undefined ? { file: raw.file } : {}),
      ...(raw.line !== undefined ? { line: raw.line } : {}),
      ...(raw.column !== undefined ? { column: raw.column } : {}),
      ...(raw.url !== undefined ? { url: raw.url } : {}),
    },
    ...(owaspId !== undefined ? { owasp: `${owaspId}:2025` } : {}),
    cwe,
    evidence: raw.evidence !== undefined ? [raw.evidence] : [],
    corroboration: 1,
    ...(raw.remediation !== undefined ? { remediation: raw.remediation } : {}),
    ...(raw.codeFlows !== undefined ? { codeFlows: raw.codeFlows } : {}),
    ...(raw.confidence !== undefined ? { confidence: raw.confidence } : {}),
    ...(raw.fixable !== undefined ? { fixable: raw.fixable } : {}),
    ...(options.baseline !== undefined ? { newSinceBaseline: !options.baseline.has(id) } : {}),
    ...(asvsList.length > 0 ? { asvs: asvsList } : {}),
  }
}

export function normaliseFindings(
  raws: RawFinding[],
  plugin: string,
  options: NormaliseOptions = {},
): Finding[] {
  return raws.map((raw) => normaliseFinding(raw, plugin, options))
}

/**
 * Equal fingerprints merge: highest severity wins, `cwe` and `evidence` are unioned, the first
 * message and title are kept. Insertion order is preserved.
 */
export function dedupeFindings(findings: Finding[]): Finding[] {
  const merged = new Map<string, Finding>()
  for (const finding of findings) {
    const previous = merged.get(finding.id)
    if (previous === undefined) {
      merged.set(finding.id, finding)
      continue
    }
    merged.set(finding.id, {
      ...previous,
      severity: maxSeverity(previous.severity, finding.severity),
      cwe: [...new Set([...previous.cwe, ...finding.cwe])],
      evidence: [...new Set([...previous.evidence, ...finding.evidence])],
      ...(previous.asvs !== undefined || finding.asvs !== undefined
        ? { asvs: [...new Set([...(previous.asvs ?? []), ...(finding.asvs ?? [])])].sort() }
        : {}),
      corroboration: previous.corroboration + finding.corroboration,
      ...(previous.remediation === undefined && finding.remediation !== undefined
        ? { remediation: finding.remediation }
        : {}),
      ...(finding.confidence !== undefined &&
      (previous.confidence === undefined || finding.confidence > previous.confidence)
        ? { confidence: finding.confidence }
        : {}),
      ...(previous.fixable === true || finding.fixable === true ? { fixable: true } : {}),
      ...(previous.codeFlows === undefined && finding.codeFlows !== undefined
        ? { codeFlows: finding.codeFlows }
        : {}),
    })
  }
  return [...merged.values()]
}
