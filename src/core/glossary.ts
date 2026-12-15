/**
 * Plain-language layer: what a severity means, what to do next, and how a finding reads
 * to someone who is not a security specialist.
 *
 * Severity is "how bad if exploited", not a risk score for a particular deployment; the wording
 * keeps that distinction visible.
 */
import type { Finding } from "./findings.ts"
import type { Severity } from "./plugin.ts"

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  info: 0,
}

export function atOrAbove(severity: Severity, threshold: Severity): boolean {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[threshold]
}

export interface SeverityGlossary {
  plain: string
  meaning: string
  nextStep: string
}

export const GLOSSARY: Record<Severity, SeverityGlossary> = {
  critical: {
    plain: "Critical",
    meaning: "An attacker could take over the system or destroy data with little effort.",
    nextStep: "Fix this before anything else ships.",
  },
  high: {
    plain: "High",
    meaning: "A real attacker could exploit this without unusual conditions.",
    nextStep: "Fix it in this release.",
  },
  medium: {
    plain: "Medium",
    meaning: "It is a real weakness, but it needs a specific condition to be exploited.",
    nextStep: "Plan a fix soon.",
  },
  low: {
    plain: "Low",
    meaning: "A small weakness or a hardening gap.",
    nextStep: "Fix it when you next touch that code.",
  },
  info: {
    plain: "Info",
    meaning: "Nothing is broken: this is context, or a tool that could not run.",
    nextStep: "Read it; no action required.",
  },
}

/** The documented relevance sort keys, in order. */
export const RELEVANCE_KEYS = [
  "severity",
  "confidence",
  "corroboration",
  "fixable",
  "newSinceBaseline",
] as const

export interface ToolCredit {
  name: string
  homepage?: string
}

export function explainFinding(finding: Finding, tool?: ToolCredit): string {
  const entry = GLOSSARY[finding.severity]
  const where =
    finding.location.file !== undefined
      ? `${finding.location.file}${finding.location.line !== undefined ? `:${finding.location.line}` : ""}`
      : (finding.location.url ?? "no location reported")
  const lines = [
    `${finding.title} (${entry.plain})`,
    `What this means: ${entry.meaning} ${finding.message}`.trim(),
    `Where: ${where}`,
    `Next step: ${finding.remediation ?? entry.nextStep}`,
  ]
  if (tool !== undefined) {
    lines.push(`Found by: ${tool.name}${tool.homepage !== undefined ? ` — ${tool.homepage}` : ""}`)
  }
  if (finding.owasp !== undefined) lines.push(`OWASP Top 10:2025: ${finding.owasp}`)
  if (finding.evidence.length > 0) lines.push(`Evidence: ${finding.evidence.join(", ")}`)
  return lines.join("\n")
}

export function formatExplain(findings: Finding[], tools: Map<string, ToolCredit>): string {
  if (findings.length === 0) return "No findings to explain."
  return findings.map((finding) => explainFinding(finding, tools.get(finding.plugin))).join("\n\n")
}
