/**
 * Wapiti JSON report → web findings.
 *
 * Wapiti groups results by module under `vulnerabilities`; its `level` 0..4 maps onto the shared
 * severity scale and the module name decides the CWE.
 */
import { ParseError } from "./index.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface WapitiEntry {
  level?: number
  parameter?: string
  method?: string
  path?: string
  info?: string
  payload?: string
}

interface WapitiJson {
  vulnerabilities?: Record<string, WapitiEntry[]>
}

const LEVELS: Record<number, Severity> = {
  4: "critical",
  3: "high",
  2: "medium",
  1: "low",
  0: "info",
}

const MODULE_CWE: Record<string, string> = {
  "SQL Injection": "CWE-89",
  "Blind SQL Injection": "CWE-89",
  "Cross Site Scripting": "CWE-79",
  "Command Execution": "CWE-78",
  "Path Traversal": "CWE-22",
  "File Inclusion": "CWE-98",
  "SSRF": "CWE-918",
  "XML External Entity": "CWE-611",
  "Open Redirect": "CWE-601",
  "LDAP Injection": "CWE-90",
  "XPATH Injection": "CWE-643",
}

const MAX_INFO = 200

export function parseWapiti(text: string): RawFinding[] {
  let doc: WapitiJson
  try {
    doc = JSON.parse(text) as WapitiJson
  } catch {
    throw new ParseError("wapiti-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object") throw new ParseError("wapiti-json: expected a JSON object")
  const vulnerabilities = doc.vulnerabilities
  if (vulnerabilities === null || typeof vulnerabilities !== "object") {
    throw new ParseError("wapiti-json: no vulnerabilities{}")
  }
  const findings: RawFinding[] = []
  for (const [module, entries] of Object.entries(vulnerabilities)) {
    const cwe = Object.hasOwn(MODULE_CWE, module) ? MODULE_CWE[module] : undefined
    for (const entry of entries ?? []) {
      const info = entry.info !== undefined ? `: ${entry.info.slice(0, MAX_INFO)}` : ""
      findings.push({
        rule: module,
        title: module,
        severity: entry.level === undefined ? "medium" : (LEVELS[Number(entry.level)] ?? "info"),
        message: `${module}${entry.parameter !== undefined ? ` (parameter ${entry.parameter})` : ""}${info}`,
        ...(entry.path !== undefined ? { url: entry.path } : {}),
        ...(cwe !== undefined ? { cwe: [cwe] } : {}),
      })
    }
  }
  return findings
}
