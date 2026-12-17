/**
 * Nuclei `-jsonl` → raw findings.
 *
 * A command adapter's parser only sees stdout, so the adapter streams JSONL instead of exporting
 * a SARIF file; each line is one matched template.
 */
import { severityFromNuclei } from "../findings.ts"
import type { RawFinding } from "../plugin.ts"

interface NucleiLine {
  "template-id"?: string
  info?: { name?: string; severity?: string; description?: string; tags?: string[] }
  "matched-at"?: string
  host?: string
  "matcher-name"?: string
}

export function parseNucleiJsonl(text: string): RawFinding[] {
  const findings: RawFinding[] = []
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    let entry: NucleiLine
    try {
      entry = JSON.parse(line) as NucleiLine
      if (entry === null || typeof entry !== "object") continue
    } catch (error) {
      throw new Error(`nuclei-jsonl: a line is not JSON`)
    }
    const id = entry["template-id"] ?? "nuclei"
    findings.push({
      rule: id,
      title: entry.info?.name,
      severity: severityFromNuclei(entry.info?.severity ?? "info"),
      message: entry.info?.description ?? entry.info?.name ?? `template ${id} matched`,
      ...(entry["matched-at"] !== undefined ? { url: entry["matched-at"] } : {}),
    })
  }
  return findings
}
