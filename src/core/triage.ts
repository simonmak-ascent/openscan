/** Triage policy: which findings an operator has accepted, and why. Pure, no I/O. */
import path from "node:path"

import type { Finding } from "./findings.ts"

/** One accepted finding: an exact fingerprint, or a rule optionally narrowed by a path glob. */
export interface Suppression {
  fingerprint?: string
  rule?: string
  path?: string
  /** Target id this entry is scoped to; absent means every target. */
  target?: string
  reason?: string
}

export interface TriageContext {
  /** The run's target id, matched against an entry's optional `target`. */
  targetId?: string
  /** Absolute target root, used to relativise absolute finding paths before glob matching. */
  root?: string
}

export interface TriageResult {
  /** Findings the policy does not cover; these are what the report and the exit code see. */
  kept: Finding[]
  /** Findings the policy covers; kept out of the report but never out of the raw run store. */
  suppressed: Finding[]
}

function posix(value: string): string {
  return value.split(/[\\/]/).join("/")
}

/**
 * Glob to an anchored regular expression: `*` stays inside one path segment, `**` crosses
 * segments, and a double star followed by a slash also matches no directory at all. Everything
 * else is literal.
 */
export function matchesPath(file: string, pattern: string): boolean {
  const glob = posix(pattern)
  let source = ""
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i]!
    if (char === "*" && glob[i + 1] === "*") {
      i += 1
      if (glob[i + 1] === "/") {
        i += 1
        source += "(?:.*/)?"
      } else {
        source += ".*"
      }
    } else if (char === "*") {
      source += "[^/]*"
    } else {
      source += char.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    }
  }
  return new RegExp(`^${source}$`).test(posix(file))
}

/**
 * True when the pattern matches the path as reported or the same path relative to the target
 * root. Tools disagree on whether they print absolute, relative or `../` paths, so both forms
 * are tried rather than trusting one producer's convention.
 */
function pathMatches(file: string, pattern: string, root: string | undefined): boolean {
  if (matchesPath(file, pattern)) return true
  if (root === undefined) return false
  const absolute = path.isAbsolute(file) ? file : path.resolve(root, file)
  return matchesPath(path.relative(root, absolute), pattern)
}

function matches(finding: Finding, entry: Suppression, context: TriageContext): boolean {
  if (entry.target !== undefined && entry.target !== context.targetId) return false
  if (entry.fingerprint !== undefined && finding.id === entry.fingerprint) return true
  if (entry.rule === undefined || finding.rule !== entry.rule) return false
  if (entry.path === undefined) return true
  const file = finding.location.file
  return file !== undefined && pathMatches(file, entry.path, context.root)
}

/** Split findings by the policy; a finding covered by several entries is suppressed once. */
export function applySuppressions(
  findings: Finding[],
  entries: readonly Suppression[] = [],
  context: TriageContext = {},
): TriageResult {
  if (entries.length === 0) return { kept: findings, suppressed: [] }
  const kept: Finding[] = []
  const suppressed: Finding[] = []
  for (const finding of findings) {
    if (entries.some((entry) => matches(finding, entry, context))) suppressed.push(finding)
    else kept.push(finding)
  }
  return { kept, suppressed }
}
