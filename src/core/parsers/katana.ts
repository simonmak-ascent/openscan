/**
 * katana `-jsonl` → one informational endpoint-inventory finding.
 *
 * The crawl is discovery, not a vulnerability: the raw JSONL stays in evidence and the single
 * finding states how many unique endpoints were reached, so it never floods a report.
 */
import type { RawFinding } from "../plugin.ts"

interface KatanaLine {
  request?: { method?: string; endpoint?: string }
}

export function parseKatanaJsonl(text: string): RawFinding[] {
  const endpoints = new Set<string>()
  let lines = 0
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    let doc: KatanaLine
    try {
      doc = JSON.parse(line) as KatanaLine
    } catch {
      throw new Error("katana-jsonl: a line is not JSON")
    }
    lines += 1
    if (doc === null || typeof doc !== "object") continue
    const endpoint = doc.request?.endpoint
    if (endpoint !== undefined) endpoints.add(endpoint)
  }
  if (lines === 0) return []
  return [
    {
      rule: "endpoint-inventory",
      severity: "info",
      message: `${endpoints.size} unique endpoint(s) discovered by the crawl; the inventory is in the raw evidence`,
    },
  ]
}
