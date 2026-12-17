/** naabu `-json` JSONL → one informational finding per open port. Empty output means no open port. */
import type { RawFinding } from "../plugin.ts"

interface NaabuLine {
  ip?: string
  port?: number
  protocol?: string
  tls?: boolean
}

export function parseNaabuJsonl(text: string): RawFinding[] {
  const findings: RawFinding[] = []
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    let doc: NaabuLine
    try {
      doc = JSON.parse(line) as NaabuLine
    } catch {
      throw new Error("naabu-jsonl: a line is not JSON")
    }
    if (doc === null || typeof doc !== "object") continue
    const host = doc.ip ?? "host"
    const port = doc.port
    if (port === undefined) continue
    findings.push({
      rule: `open-port-${port}`,
      severity: "info",
      message: `${host}:${port}/${doc.protocol ?? "tcp"} is open${doc.tls === true ? " (TLS)" : ""}`,
    })
  }
  return findings
}
