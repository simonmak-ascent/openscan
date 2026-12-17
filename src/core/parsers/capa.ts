/**
 * capa `-j` JSON → raw findings, one per matched rule.
 *
 * `matches` holds capture bytes from the sample and `meta.argv`/`meta.sample` hold paths and
 * hashes; the parser reads only the rule name and namespace.
 */
import type { RawFinding, Severity } from "../plugin.ts"

interface CapaRuleMeta {
  name?: string
  namespace?: string
}

interface CapaRule {
  meta?: CapaRuleMeta
}

interface CapaDocument {
  meta?: { version?: string }
  rules?: Record<string, CapaRule>
}

/**
 * capa namespaces are a taxonomy, not a severity scale: the ATT&CK-aligned tops
 * (persistence, privilege-escalation, impact, exploitation, anti-analysis) rank above
 * utilities, and `executable/*` describes format plumbing, never a strength.
 */
const HIGH_NAMESPACES = ["persistence", "privilege-escalation", "impact", "exploitation", "lateral-movement"]
const MEDIUM_NAMESPACES = ["anti-analysis", "communication", "collection", "credential-access", "defense-evasion", "discovery", "execution", "exfiltration", "load-code", "runtime", "data-manipulation"]

function severityFromNamespace(namespace: string | undefined): Severity {
  if (namespace === undefined) return "low"
  const top = namespace.split("/")[0] ?? ""
  if (HIGH_NAMESPACES.includes(top)) return "high"
  if (MEDIUM_NAMESPACES.includes(top)) return "medium"
  return "low"
}

export function parseCapaJson(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("capa-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("capa-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("capa-json: expected a report object")
  }
  const report = doc as CapaDocument
  const rules = report.rules
  if (rules === undefined || rules === null || typeof rules !== "object") {
    throw new Error("capa-json: missing rules{}")
  }
  return Object.entries(rules).map(([ruleName, rule]) => {
    const meta = rule?.meta ?? {}
    const namespace = meta.namespace
    return {
      rule: ruleName,
      title: meta.name ?? ruleName,
      severity: severityFromNamespace(namespace),
      message: `binary capability matched: ${meta.name ?? ruleName}${namespace !== undefined ? ` (${namespace})` : ""}`,
    }
  })
}
