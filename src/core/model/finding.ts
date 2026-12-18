/** The normalised finding vocabulary: one shape every adapter and report shares. */
import type { CodeFlow, Severity } from "../plugin.ts"

export type { Severity }

/** Highest first. Index is the rank used by `maxSeverity` and every sort. */
export const SEVERITIES: readonly Severity[] = ["critical", "high", "medium", "low", "info"]

export interface FindingLocation {
  file?: string
  line?: number
  column?: number
  url?: string
}

export interface Finding {
  /** SHA-256 fingerprint, 64 hex characters. */
  id: string
  plugin: string
  rule: string
  title: string
  severity: Severity
  message: string
  location: FindingLocation
  /** `A05:2025` / `LLM01:2025`, when a CWE or a plugin override supplies one. */
  owasp?: string
  cwe: string[]
  /** Run-relative paths. */
  evidence: string[]
  remediation?: string
  confidence?: number
  fixable?: boolean
  /** How many merged findings share this fingerprint (1 when not merged). */
  corroboration: number
  /** False when the fingerprint appeared in the previous run for this target. */
  newSinceBaseline?: boolean
  /** ISO time this fingerprint was first seen for this target, from the run store. */
  firstSeen?: string
  /** The tool's trace of how the finding was reached, when it reports one. */
  codeFlows?: CodeFlow[]
  /** Canonical OWASP ASVS 5.0.0 requirement ids this finding is reported against. */
  asvs?: string[]
}
