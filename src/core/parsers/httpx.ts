/**
 * ProjectDiscovery httpx `-json` (JSONL) → inventory findings.
 *
 * One info finding per responding host: status, title, server and technology.
 * Header and cookie values are never copied.
 */
import { ParseError } from "./index.ts"
import type { RawFinding } from "../plugin.ts"

interface HttpxLine {
  input?: string
  url?: string
  status_code?: number
  title?: string
  tech?: string[]
  webserver?: string
}

const MAX_MESSAGE = 200

export function parseHttpx(text: string): RawFinding[] {
  const findings: RawFinding[] = []
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    let entry: HttpxLine
    try {
      entry = JSON.parse(line) as HttpxLine
    } catch {
      continue // banner / log lines are not JSON
    }
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue
    const location = entry.url ?? entry.input
    const tech = Array.isArray(entry.tech) ? entry.tech.join(", ") : ""
    const message = [
      entry.status_code !== undefined ? `HTTP ${entry.status_code}` : "HTTP response",
      entry.title !== undefined && entry.title !== "" ? entry.title : undefined,
      entry.webserver !== undefined ? `server ${entry.webserver}` : undefined,
      tech !== "" ? `tech ${tech}` : undefined,
    ]
      .filter((part): part is string => part !== undefined)
      .join(" · ")
    findings.push({
      rule: "httpx",
      title: "HTTP endpoint",
      severity: "info",
      message: message.slice(0, MAX_MESSAGE),
      ...(location !== undefined ? { url: location } : {}),
    })
  }
  if (findings.length === 0 && text.trim() !== "") {
    throw new ParseError("httpx-jsonl: no JSON object per line could be parsed")
  }
  return findings
}
