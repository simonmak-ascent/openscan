/**
 * wafw00f `-f json` → one finding: the detected WAF (info) or its absence (low).
 */
import { ParseError } from "./index.ts"
import type { RawFinding } from "../plugin.ts"

interface Wafw00fEntry {
  url?: string
  detected?: boolean
  firewall?: string
  manufacturer?: string
}

export function parseWafw00f(text: string): RawFinding[] {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new ParseError("wafw00f-json: output is not JSON")
  }
  if (!Array.isArray(doc)) throw new ParseError("wafw00f-json: expected a JSON array")
  return (doc as Wafw00fEntry[]).map((entry) => {
    const detected = entry.detected === true || (entry.firewall !== undefined && entry.firewall !== "")
    const name = entry.firewall ?? "unknown"
    const maker = entry.manufacturer !== undefined ? ` (${entry.manufacturer})` : ""
    return {
      rule: detected ? "wafw00f-detected" : "wafw00f-none",
      title: detected ? "Web application firewall detected" : "No web application firewall detected",
      severity: detected ? "info" : "low",
      message: detected
        ? `A web application firewall is in front of the target: ${name}${maker}`
        : "The target answered with no web application firewall in front of it",
      ...(entry.url !== undefined ? { url: entry.url } : {}),
    }
  })
}
