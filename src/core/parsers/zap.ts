/**
 * ZAP traditional JSON report → raw findings.
 *
 * ZAP emits progress text around the report on stdout, so the parser extracts the JSON object
 * between the first `{` and the last `}`. `riskcode` and `cweid` are strings in real reports and
 * are coerced numerically.
 */
import type { RawFinding, Severity } from "../plugin.ts"

interface ZapInstance {
  uri?: string
  method?: string
}

interface ZapAlert {
  pluginid?: string | number
  alert?: string
  name?: string
  riskcode?: string | number
  cweid?: string | number
  instances?: ZapInstance[]
}

interface ZapSite {
  alerts?: ZapAlert[]
}

interface ZapReport {
  site?: ZapSite[]
}

const RISK: Record<number, Severity> = { 3: "high", 2: "medium", 1: "low", 0: "info" }

function extractReport(text: string): ZapReport {
  const trimmed = text.trim()
  const candidates: string[] = []
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) candidates.push(trimmed)
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start !== -1 && end > start) candidates.push(text.slice(start, end + 1))
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as ZapReport
      if (parsed !== null && typeof parsed === "object" && Array.isArray(parsed.site)) return parsed
    } catch {
      continue
    }
  }
  throw new Error("zap-json: no ZAP report object found")
}

export function parseZap(text: string): RawFinding[] {
  const report = extractReport(text)
  const findings: RawFinding[] = []
  for (const site of report.site ?? []) {
    for (const alert of site.alerts ?? []) {
      const risk = Number(alert.riskcode)
      const cweId = Number(alert.cweid)
      const base = {
        rule: String(alert.pluginid ?? alert.alert ?? "zap"),
        title: alert.alert ?? alert.name,
        severity: RISK[risk] ?? "info",
        message: alert.alert ?? alert.name ?? "ZAP alert",
        ...(Number.isInteger(cweId) && cweId > 0 ? { cwe: [`CWE-${cweId}`] } : {}),
      }
      const instances = alert.instances ?? []
      if (instances.length === 0) findings.push(base)
      for (const instance of instances) {
        findings.push({
          ...base,
          ...(instance.uri !== undefined ? { url: instance.uri } : {}),
        })
      }
    }
  }
  return findings
}
