/**
 * SARIF 2.1.0 → raw findings. The one parser several adapters share (semgrep, nuclei, gosec…),
 * so the level mapping and CWE extraction live here once.
 */
import type { CodeFlow, CodeFlowLocation, RawFinding, Severity } from "../plugin.ts"
import { cwesFrom, severityFromCvss } from "../findings.ts"

interface SarifRegion {
  startLine?: number
  startColumn?: number
}

interface SarifPhysicalLocation {
  artifactLocation?: { uri?: string }
  region?: SarifRegion
}

interface SarifLocation {
  physicalLocation?: SarifPhysicalLocation
}

interface SarifRule {
  id?: string
  shortDescription?: { text?: string }
  helpUri?: string
  properties?: Record<string, unknown>
}

interface SarifResult {
  ruleId?: string
  ruleIndex?: number
  level?: string
  kind?: string
  message?: { text?: string }
  locations?: SarifLocation[]
  codeFlows?: SarifCodeFlow[]
  helpUri?: string
  properties?: Record<string, unknown>
}

interface SarifCodeFlow {
  message?: { text?: string }
  threadFlows?: {
    message?: { text?: string }
    locations?: { location?: SarifLocation & { message?: { text?: string } } }[]
  }[]
}

interface SarifRun {
  tool?: {
    driver?: { name?: string; informationUri?: string; rules?: SarifRule[] }
  }
  results?: SarifResult[]
}

interface SarifLog {
  version?: string
  runs?: SarifRun[]
}

const LEVELS: Record<string, Severity> = {
  error: "high",
  warning: "medium",
  note: "low",
  none: "info",
}

function severityOf(result: SarifResult, rule: SarifRule | undefined): Severity {
  const security = rule?.properties?.["security-severity"] ?? result.properties?.["security-severity"]
  if (typeof security === "string" || typeof security === "number") {
    const score = Number(security)
    if (Number.isFinite(score)) return severityFromCvss(score)
  }
  return LEVELS[result.level ?? "warning"] ?? "info"
}

function decodeUri(uri: string): string {
  try {
    return decodeURIComponent(uri)
  } catch {
    return uri
  }
}

function codeFlowsOf(result: SarifResult): CodeFlow[] {
  const flows: CodeFlow[] = []
  for (const flow of Array.isArray(result.codeFlows) ? result.codeFlows : []) {
    if (flow === null || typeof flow !== "object") continue
    // One CodeFlow per thread: separate threads are separate paths, never one interleaving.
    for (const thread of Array.isArray(flow.threadFlows) ? flow.threadFlows : []) {
      if (thread === null || typeof thread !== "object") continue
      const locations: CodeFlowLocation[] = []
      for (const entry of Array.isArray(thread.locations) ? thread.locations : []) {
        const location = entry?.location
        const physical = location?.physicalLocation
        const uri = physical?.artifactLocation?.uri
        const line = physical?.region?.startLine
        const message = location?.message?.text
        if (uri === undefined && line === undefined && message === undefined) continue
        locations.push({
          ...(uri !== undefined ? { file: decodeUri(uri) } : {}),
          ...(line !== undefined ? { line } : {}),
          ...(message !== undefined ? { message } : {}),
        })
      }
      const message = thread.message?.text ?? flow.message?.text
      if (locations.length > 0) {
        flows.push({ ...(message !== undefined ? { message } : {}), locations })
      }
    }
  }
  return flows
}

export function parseSarif(text: string): RawFinding[] {
  let log: SarifLog
  try {
    log = JSON.parse(text) as SarifLog
  } catch (error) {
    throw new Error(`sarif: output is not JSON`)
  }
  if (log === null || typeof log !== "object") throw new Error("sarif: expected a JSON object")
  const findings: RawFinding[] = []
  for (const run of log.runs ?? []) {
    if (run === null || typeof run !== "object") throw new Error("sarif: malformed run entry")
    const rules = run.tool?.driver?.rules ?? []
    for (const result of run.results ?? []) {
      if (result === null || typeof result !== "object") throw new Error("sarif: malformed result entry")
      if (result.kind === "pass") continue
      const rule =
        result.ruleId !== undefined
          ? rules.find((r) => r !== null && typeof r === "object" && r.id === result.ruleId)
          : rules[result.ruleIndex ?? -1]
      const location = result.locations?.[0]?.physicalLocation
      const cwe = cwesFrom([rule?.properties, result.properties])
      const codeFlows = codeFlowsOf(result)
      findings.push({
        rule: result.ruleId ?? rule?.id ?? "sarif-result",
        title: rule?.shortDescription?.text,
        severity: severityOf(result, rule),
        message: result.message?.text ?? "",
        ...(location?.artifactLocation?.uri !== undefined
          ? { file: decodeUri(location.artifactLocation.uri) }
          : {}),
        ...(location?.region?.startLine !== undefined ? { line: location.region.startLine } : {}),
        ...(location?.region?.startColumn !== undefined
          ? { column: location.region.startColumn }
          : {}),
        ...(cwe.length > 0 ? { cwe } : {}),
        ...(codeFlows.length > 0 ? { codeFlows } : {}),
      })
    }
  }
  if (log.runs === undefined) throw new Error("sarif: no runs[] in output")
  return findings
}
